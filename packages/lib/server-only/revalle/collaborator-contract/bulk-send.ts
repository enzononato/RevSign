import { prisma } from '@documenso/prisma';
import { DocumentStatus, EnvelopeType, FieldType, Prisma, RevalleCollaboratorContractStatus } from '@prisma/client';
import { z } from 'zod';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { jobs } from '../../../jobs/client';
import {
  dedupeCollaboratorRows,
  REVALLE_COLLABORATOR_CONTRACT_MAX_ROWS,
  type RevalleCollaboratorRow,
} from '../../../revalle/collaborator-contract';
import { type SignatureRect, ZSignatureRectSchema } from '../../../revalle/collaborator-contract-rect';
import { normalizeEmail } from '../../../revalle/email-domain';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { wordValuesOf } from '../../../revalle/word-template';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { putPdfFileServerSide } from '../../../universal/upload/put-file.server';
import { mapSecondaryIdToTemplateId } from '../../../utils/envelope';
import { logger } from '../../../utils/logger';
import { createDocumentFromTemplate } from '../../template/create-document-from-template';
import { type TBulkSendCsvError, validateBulkSendCsv } from '../../template/validate-bulk-send-csv';
import { revalleErrorCode } from '../error-code';
import { assertCollaboratorContractAdmin } from './create-from-envelope';
import { convertWordToPdf, isWordConversionEnabled } from './gotenberg';
import { assertCollaboratorNameStampWorks, stampCollaboratorName } from './name-stamp';
import { buildPersonalWordPdf, compareWordLayout, type WordBoxes } from './word-document';

// v.22: a linha da página própria traz também o CPF da lista (11 números), que vai para a fila.
// v.37: com Word, também os campos da pessoa (das planilhas de dados).
const ZRows = z.array(
  z.object({
    name: z.string(),
    email: z.string(),
    cpf: z.string().nullish(),
    fields: z.record(z.string(), z.string()).nullish(),
  }),
);

/** Quanto vale a vez de quem cria os documentos; renovada a cada linha (uma linha leva bem menos que isso). */
const LEASE_MS = 5 * 60 * 1000;

// v.37: o retry do job e a varredura de 15 em 15 minutos tentam de novo; com 10 falhas seguidas (umas 2 horas), o
// conversor não vai voltar sozinho e a planilha termina, para a lista não ficar guardada nem o contrato travado.
const WORD_MAX_FAILURES = 10;

const WORD_RETRY_CODES = new Set(['WORD_CONVERSION_FAILED', 'WORD_CONVERSION_OFF', 'WORD_MODEL_CHANGED']);

const wordError = (code: string) => Object.assign(new Error(code), { code });

/** Mais uma falha do conversor nesta planilha; `true` quando chegou ao limite (e o contador volta a 0). */
const reachedWordFailureLimit = async (uploadId: string, error: unknown) => {
  const { wordFailures } = await prisma.revalleBulkSendUpload.update({
    where: { id: uploadId },
    data: { wordFailures: { increment: 1 } },
    select: { wordFailures: true },
  });

  logger.warn({
    msg: '[RevSign] contrato para colaboradores: conversor do Word falhou',
    uploadId,
    code: revalleErrorCode(error),
    attempt: wordFailures,
  });

  if (wordFailures < WORD_MAX_FAILURES) {
    return false;
  }

  await prisma.revalleBulkSendUpload.update({ where: { id: uploadId }, data: { wordFailures: 0 } });

  return true;
};

export const COLLABORATOR_UPLOAD_IN_PROGRESS_MESSAGE =
  'Os documentos da planilha anterior ainda estão sendo criados. Espere terminar para enviar outra planilha.';

export const COLLABORATOR_SIGNATURE_REQUIRED_MESSAGE =
  'Posicione a assinatura do colaborador em todos os arquivos do modelo antes de enviar a planilha.';

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

export type CollaboratorBulkSendResult =
  | { success: false; error: TBulkSendCsvError }
  | {
      success: true;
      /** Resumo da planilha: linhas lidas, colaboradores (sem repetidos) e linhas repetidas puladas. */
      revalleCollaboratorContract: { totalRows: number; uniqueRows: number; duplicateRows: number };
    };

/** O modelo tem um só signatário (o colaborador) com assinatura em cada arquivo. */
const assertTemplateReady = async (templateEnvelopeId: string) => {
  const template = await prisma.envelope.findUniqueOrThrow({
    where: { id: templateEnvelopeId },
    select: {
      envelopeItems: { select: { id: true } },
      recipients: { select: { id: true, fields: { select: { type: true, envelopeItemId: true } } } },
    },
  });

  if (template.recipients.length !== 1) {
    throw invalid('O contrato para colaboradores precisa de um só signatário (o colaborador).');
  }

  const signedItems = new Set(
    template.recipients[0].fields
      .filter((field) => field.type === FieldType.SIGNATURE)
      .map((field) => field.envelopeItemId),
  );

  if (template.envelopeItems.some((item) => !signedItems.has(item.id))) {
    throw invalid(COLLABORATOR_SIGNATURE_REQUIRED_MESSAGE);
  }
};

/**
 * Envio em massa de um modelo marcado como contrato para colaboradores (só o admin, 403 para os outros): até 3.000
 * linhas, e-mail obrigatório e válido em cada linha, linhas repetidas pelo mesmo e-mail puladas e contadas. As linhas
 * ficam gravadas no banco (não no payload do job, que vai para o log) e o job cria os documentos na fila de envio. Uma
 * planilha por vez em cada contrato: outra só entra quando a anterior termina.
 */
export const uploadCollaboratorBulkSend = async ({
  contractId,
  templateEnvelopeId,
  csv,
  userId,
}: {
  contractId: string;
  templateEnvelopeId: string;
  csv: string;
  userId: number;
}): Promise<CollaboratorBulkSendResult> => {
  await assertCollaboratorContractAdmin(userId);

  // v.22: o contrato da página própria tem a lista conferida no RH e amarrada ao CPF; planilha pelo modelo dele criaria
  // documentos sem o CPF da lista.
  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { representativeEnvelopeId: true },
  });

  if (contract?.representativeEnvelopeId) {
    const message = 'Este contrato sai só pela página "Contratos para colaboradores".';

    throw new AppError(AppErrorCode.FORBIDDEN, { message, userMessage: message, statusCode: 403 });
  }

  await assertTemplateReady(templateEnvelopeId);

  const validation = validateBulkSendCsv({
    csvContent: csv,
    recipientCount: 1,
    maxRows: REVALLE_COLLABORATOR_CONTRACT_MAX_ROWS,
  });

  if (!validation.success) {
    return { success: false, error: validation.error };
  }

  // Aqui o e-mail é obrigatório: o modelo não tem e-mail de verdade para usar no lugar.
  const rowErrors = validation.data.flatMap((row, index) =>
    (row.recipient_1_email ?? '').trim() === ''
      ? [{ row: index + 1, column: 'recipient_1_email', message: 'Value must be a valid email' }]
      : [],
  );

  if (rowErrors.length > 0) {
    return { success: false, error: { type: 'INVALID_RECIPIENTS', rowErrors } };
  }

  const { rows, duplicates } = dedupeCollaboratorRows(
    validation.data.map((row) => ({ name: row.recipient_1_name, email: row.recipient_1_email })),
  );

  // A trava do contrato faz duas planilhas enviadas ao mesmo tempo virarem uma aceita e uma recusada.
  const upload = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`revalle-collaborator:${contractId}`}))`;

    const open = await tx.revalleBulkSendUpload.count({ where: { contractId, completedAt: null } });

    if (open > 0) {
      throw invalid(COLLABORATOR_UPLOAD_IN_PROGRESS_MESSAGE, 409);
    }

    return await tx.revalleBulkSendUpload.create({
      data: {
        contractId,
        createdById: userId,
        rows,
        totalRows: validation.data.length,
        duplicateRows: duplicates,
      },
      select: { id: true },
    });
  });

  await jobs.triggerJob({ name: 'internal.revalle-collaborator-bulk-send', payload: { uploadId: upload.id } });

  return {
    success: true,
    revalleCollaboratorContract: {
      totalRows: validation.data.length,
      uniqueRows: rows.length,
      duplicateRows: duplicates,
    },
  };
};

const sameEmail = (email: string) => ({ email: insensitiveEquals(email) });

/** v.36: o PDF do modelo e o quadro "Nome do colaborador": cada documento sai com o nome da pessoa. */
type NameStamp = { rect: SignatureRect; templatePdf: Uint8Array; title: string; envelopeItemId: string };

/**
 * O que o quadro do nome precisa, lido uma vez por planilha: o quadro do contrato e o PDF do modelo (um arquivo só, o
 * do assistente). Antes da primeira linha, um nome de teste no modelo: se a fonte não vem ou o PDF não sai, a planilha
 * para aqui e o job tenta de novo, em vez de cada linha falhar (e a lista ser apagada no fim). Sem o quadro (ou
 * contrato da v.21): null, e os documentos saem como antes.
 */
const prepareNameStamp = async (nameRect: unknown, templateEnvelopeId: string): Promise<NameStamp | null> => {
  const parsed = ZSignatureRectSchema.safeParse(nameRect);

  if (!parsed.success) {
    return null;
  }

  const item = await prisma.envelopeItem.findFirstOrThrow({
    where: { envelopeId: templateEnvelopeId },
    orderBy: { order: 'asc' },
    select: { id: true, title: true, documentData: { select: { type: true, data: true } } },
  });

  const templatePdf = await getFileServerSide(item.documentData);

  await assertCollaboratorNameStampWorks({ pdf: templatePdf, rect: parsed.data });

  return { rect: parsed.data, templatePdf, title: item.title, envelopeItemId: item.id };
};

/** v.37: o Word, o modelo sem assinatura (para conferir o layout), o modelo assinado (o recorte do representante). */
type WordStamp = {
  docx: Uint8Array;
  model: Uint8Array;
  signedModel: Uint8Array;
  boxes: WordBoxes;
  title: string;
  envelopeItemId: string;
};

/** Como sai o PDF de cada pessoa: o modelo com o nome (v.36) ou o Word preenchido (v.37). */
type PersonalPdf = { kind: 'name'; stamp: NameStamp } | { kind: 'word'; stamp: WordStamp };

/**
 * O que o Word precisa, lido uma vez por planilha. Antes da primeira linha, uma conversão de teste: Gotenberg fora do ar
 * para a planilha aqui e o job tenta de novo, sem gastar nenhuma linha.
 */
const prepareWordStamp = async (
  contract: {
    wordModelId: string | null;
    representativeRect: unknown;
    collaboratorRect: unknown;
    sourcePdfDocumentDataId: string | null;
  },
  templateEnvelopeId: string,
): Promise<WordStamp | null> => {
  if (!contract.wordModelId) {
    return null;
  }

  const [wordModel, modelData, item] = await Promise.all([
    prisma.revalleWordModel.findUniqueOrThrow({ where: { id: contract.wordModelId }, select: { data: true } }),
    prisma.documentData.findUniqueOrThrow({
      where: { id: contract.sourcePdfDocumentDataId ?? '' },
      select: { type: true, initialData: true },
    }),
    prisma.envelopeItem.findFirstOrThrow({
      where: { envelopeId: templateEnvelopeId },
      orderBy: { order: 'asc' },
      select: { id: true, title: true, documentData: { select: { type: true, data: true } } },
    }),
  ]);

  if (!isWordConversionEnabled()) {
    throw wordError('WORD_CONVERSION_OFF');
  }

  const docx = new Uint8Array(wordModel.data);
  // O PDF que o representante recebeu (antes da assinatura): é contra ele que o layout de cada pessoa é conferido.
  const model = await getFileServerSide({ type: modelData.type, data: modelData.initialData });
  const boxes = {
    representative: ZSignatureRectSchema.parse(contract.representativeRect),
    collaborator: ZSignatureRectSchema.parse(contract.collaboratorRect),
  };

  // O mesmo Word convertido de novo tem de sair igual ao modelo. Se não sai (outra versão do conversor ou das fontes,
  // um campo de data do Word), toda linha falharia: para antes da primeira, sem gastar nenhuma.
  const sample = await convertWordToPdf(docx);

  if ((await compareWordLayout({ model, personal: sample, boxes })).length > 0) {
    throw wordError('WORD_MODEL_CHANGED');
  }

  return {
    docx,
    model,
    signedModel: await getFileServerSide(item.documentData),
    boxes,
    title: item.title,
    envelopeItemId: item.id,
  };
};

/** O PDF desta pessoa (o modelo com o nome dela, ou o Word com os dados dela), guardado à parte só até o documento copiá-lo. */
const personalPdfOf = async (
  personal: PersonalPdf,
  row: { name: string; email: string; cpf: string | null; fields?: Record<string, string> | null },
): Promise<{ documentDataId: string; envelopeItemId: string }> => {
  const bytes =
    personal.kind === 'name'
      ? await stampCollaboratorName({ pdf: personal.stamp.templatePdf, rect: personal.stamp.rect, name: row.name })
      : await buildPersonalWordPdf({
          docx: personal.stamp.docx,
          values: wordValuesOf({ name: row.name, cpf: row.cpf ?? '', email: row.email, fields: row.fields }),
          model: personal.stamp.model,
          signedModel: personal.stamp.signedModel,
          boxes: personal.stamp.boxes,
        });
  const { documentData } = await putPdfFileServerSide({
    name: personal.stamp.title,
    type: 'application/pdf',
    arrayBuffer: async () => Promise.resolve(bytes.slice().buffer),
  });

  return { documentDataId: documentData.id, envelopeItemId: personal.stamp.envelopeItemId };
};

const preparePersonalPdf = async (
  contract: {
    nameRect: unknown;
    wordModelId: string | null;
    representativeRect: unknown;
    collaboratorRect: unknown;
    sourcePdfDocumentDataId: string | null;
  },
  templateEnvelopeId: string,
): Promise<PersonalPdf | null> => {
  const word = await prepareWordStamp(contract, templateEnvelopeId);

  if (word) {
    return { kind: 'word', stamp: word };
  }

  const name = await prepareNameStamp(contract.nameRect, templateEnvelopeId);

  return name ? { kind: 'name', stamp: name } : null;
};

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

type RowOutcome = 'CREATED' | 'SKIPPED' | 'FAILED';

/**
 * Cria os documentos de uma planilha (job em segundo plano), a partir de `processedRows`: cada linha grava o resultado
 * e avança o ponto de parada, então um novo disparo continua de onde parou. Só um disparo trabalha por vez (a vez em
 * `leaseUntil`); a chave única (contrato, e-mail) da fila garante um documento por e-mail mesmo numa corrida, e o
 * rascunho a mais é apagado. E-mail que já tem documento neste contrato é pulado. Um rascunho deste modelo para o mesmo
 * e-mail sem linha na fila (o job caiu entre criar o documento e gravar a linha) é aproveitado. Devolve o resumo só na
 * primeira vez que a planilha termina.
 */
export const processCollaboratorBulkSendUpload = async ({
  uploadId,
}: {
  uploadId: string;
}): Promise<null | {
  createdById: number;
  templateTitle: string;
  totalRows: number;
  duplicateRows: number;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
}> => {
  const leaseFrom = () => new Date(Date.now() + LEASE_MS);

  const claimed = await prisma.revalleBulkSendUpload.updateMany({
    where: { id: uploadId, completedAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
    data: { leaseUntil: leaseFrom() },
  });

  if (claimed.count === 0) {
    return null;
  }

  const upload = await prisma.revalleBulkSendUpload.findUniqueOrThrow({
    where: { id: uploadId },
    include: {
      contract: {
        select: {
          id: true,
          nameRect: true,
          wordModelId: true,
          representativeRect: true,
          collaboratorRect: true,
          sourcePdfDocumentDataId: true,
          templateEnvelope: { select: { id: true, secondaryId: true, title: true, teamId: true } },
        },
      },
    },
  });

  const contractId = upload.contract.id;
  const template = upload.contract.templateEnvelope;
  const rows: Array<RevalleCollaboratorRow & { cpf?: string | null; fields?: Record<string, string> | null }> =
    ZRows.parse(upload.rows);

  try {
    if (template) {
      const templateId = mapSecondaryIdToTemplateId(template.secondaryId);
      const [templateRecipient] = await prisma.recipient.findMany({
        where: { envelopeId: template.id },
        orderBy: [{ signingOrder: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: 1,
        select: { id: true },
      });

      const requestMetadata: ApiRequestMetadata = { source: 'app', auth: 'session', requestMetadata: {} };
      let personalPdf: PersonalPdf | null = null;
      let firstRow = upload.processedRows;

      if (firstRow < rows.length) {
        try {
          personalPdf = await preparePersonalPdf(upload.contract, template.id);
        } catch (error) {
          if (!WORD_RETRY_CODES.has(revalleErrorCode(error)) || !(await reachedWordFailureLimit(uploadId, error))) {
            throw error;
          }

          // Desistiu: as linhas restantes contam como falha e a planilha termina.
          await prisma.revalleBulkSendUpload.update({
            where: { id: uploadId },
            data: { processedRows: rows.length, failedCount: { increment: rows.length - firstRow } },
          });
          firstRow = rows.length;
        }
      }

      for (let index = firstRow; index < rows.length; index += 1) {
        // REVALLE (v.46): o admin encerrou o contrato no meio da criação: nenhum documento novo (a lista já saiu do
        // banco no encerramento; a linha que escapar é encerrada pela varredura).
        if (await isContractEnded(contractId)) {
          break;
        }

        const email = normalizeEmail(rows[index].email);
        let outcome: RowOutcome;

        try {
          outcome = await processRow({
            contractId,
            templateId,
            templateRecipientId: templateRecipient?.id,
            teamId: template.teamId,
            createdById: upload.createdById,
            email,
            name: rows[index].name,
            cpf: rows[index].cpf ?? null,
            fields: rows[index].fields ?? null,
            personalPdf,
            requestMetadata,
          });
        } catch (error) {
          // v.37: o Gotenberg caiu no meio: a planilha para nesta linha (sem marcar falha) e o job tenta de novo, até o
          // limite; aí só esta linha falha e a próxima segue.
          if (
            revalleErrorCode(error) === 'WORD_CONVERSION_FAILED' &&
            !(await reachedWordFailureLimit(uploadId, error))
          ) {
            throw error;
          }

          outcome = 'FAILED';

          // Só a linha e o código: nunca nome nem e-mail.
          logger.warn({
            msg: '[RevSign] contrato para colaboradores: linha da planilha falhou',
            uploadId,
            row: index + 1,
            code: revalleErrorCode(error),
          });
        }

        await prisma.revalleBulkSendUpload.update({
          where: { id: uploadId },
          data: {
            processedRows: index + 1,
            leaseUntil: leaseFrom(),
            wordFailures: 0,
            createdCount: { increment: outcome === 'CREATED' ? 1 : 0 },
            skippedCount: { increment: outcome === 'SKIPPED' ? 1 : 0 },
            failedCount: { increment: outcome === 'FAILED' ? 1 : 0 },
          },
        });
      }
    } else {
      // Modelo apagado: nada é criado; as linhas restantes contam como falha.
      await prisma.revalleBulkSendUpload.update({
        where: { id: uploadId },
        data: { processedRows: rows.length, failedCount: { increment: rows.length - upload.processedRows } },
      });
    }
  } finally {
    // Caiu no meio: devolve a vez para o próximo disparo (o retry do job ou a varredura).
    await prisma.revalleBulkSendUpload.updateMany({
      where: { id: uploadId, completedAt: null, processedRows: { lt: rows.length } },
      data: { leaseUntil: null },
    });
  }

  // Terminou: as linhas (nomes e e-mails) saem do banco; os documentos e a fila ficam.
  const finished = await prisma.revalleBulkSendUpload.updateMany({
    where: { id: uploadId, completedAt: null },
    data: { completedAt: new Date(), leaseUntil: null, rows: [] },
  });

  if (finished.count === 0) {
    return null;
  }

  const done = await prisma.revalleBulkSendUpload.findUniqueOrThrow({ where: { id: uploadId } });

  return {
    createdById: done.createdById,
    templateTitle: template?.title ?? '',
    totalRows: done.totalRows,
    duplicateRows: done.duplicateRows,
    createdCount: done.createdCount,
    skippedCount: done.skippedCount,
    failedCount: done.failedCount,
  };
};

const isContractEnded = async (contractId: string) =>
  (
    await prisma.revalleCollaboratorContract.findUnique({
      where: { id: contractId },
      select: { status: true },
    })
  )?.status === RevalleCollaboratorContractStatus.ENDED;

const processRow = async ({
  contractId,
  templateId,
  templateRecipientId,
  teamId,
  createdById,
  email,
  name,
  cpf,
  fields,
  personalPdf,
  requestMetadata,
}: {
  contractId: string;
  templateId: number;
  templateRecipientId: number | undefined;
  teamId: number;
  createdById: number;
  email: string;
  name: string;
  cpf: string | null;
  fields: Record<string, string> | null;
  personalPdf: PersonalPdf | null;
  requestMetadata: ApiRequestMetadata;
}): Promise<RowOutcome> => {
  const existing = await prisma.revalleBulkSendQueue.findUnique({
    where: { contractId_email: { contractId, email } },
    select: { id: true },
  });

  if (existing) {
    return 'SKIPPED';
  }

  if (templateRecipientId === undefined) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'TEMPLATE_WITHOUT_RECIPIENT' });
  }

  const orphan = await prisma.envelope.findFirst({
    where: {
      type: EnvelopeType.DOCUMENT,
      templateId,
      status: DocumentStatus.DRAFT,
      userId: createdById,
      revalleBulkSendQueue: null,
      recipients: { some: sameEmail(email) },
    },
    select: { id: true },
  });

  let envelopeId = orphan?.id;

  if (!envelopeId) {
    // v.36: com o quadro do nome (v.37: ou com Word), o documento nasce do PDF desta pessoa (o arquivo à parte sai
    // depois da cópia). Só o arquivo do modelo troca de PDF (com `envelopeItemId`, nunca todos os arquivos).
    const personal = personalPdf ? await personalPdfOf(personalPdf, { name, email, cpf, fields }) : null;

    try {
      envelopeId = (
        await createDocumentFromTemplate({
          id: { type: 'templateId', id: templateId },
          userId: createdById,
          teamId,
          recipients: [{ id: templateRecipientId, email, name }],
          customDocumentData: personal ? [personal] : undefined,
          requestMetadata,
        })
      ).id;
    } finally {
      if (personal) {
        await prisma.documentData
          .deleteMany({ where: { id: personal.documentDataId, envelopeItem: null } })
          .catch(() => undefined);
      }
    }
  }

  const recipient = await prisma.recipient.findFirstOrThrow({
    where: { envelopeId, ...sameEmail(email) },
    select: { id: true },
  });

  try {
    await prisma.revalleBulkSendQueue.create({
      data: { envelopeId, contractId, recipientId: recipient.id, email, cpf, name: name.trim() || null },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }

    // Outro disparo já pôs este e-mail na fila: o rascunho que sobrou (sem linha na fila) sai.
    await prisma.envelope.deleteMany({ where: { id: envelopeId, revalleBulkSendQueue: null } });

    return 'SKIPPED';
  }

  return 'CREATED';
};
