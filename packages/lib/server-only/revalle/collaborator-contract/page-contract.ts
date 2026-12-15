import { prisma } from '@documenso/prisma';
import { PDF } from '@libpdf/core';
import {
  EnvelopeType,
  FieldType,
  Prisma,
  ReadStatus,
  RecipientRole,
  RevalleCollaboratorContractStatus,
  SigningStatus,
} from '@prisma/client';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  effectiveCollaboratorContractStatus,
  REVALLE_COLLABORATOR_CONTRACT_MAX_ROWS,
  REVALLE_COLLABORATOR_DEFAULT_SENDER_NAME,
  REVALLE_EMAIL_NOT_SENT_AFTER_MS,
} from '../../../revalle/collaborator-contract';
import {
  clampNameRect,
  clampSignatureRect,
  type SignatureRect,
  ZSignatureRectSchema,
} from '../../../revalle/collaborator-contract-rect';
import type { ParsedRow } from '../../../revalle/collaborator-rows';
import { normalizeCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { type WordFields, wordRowData } from '../../../revalle/word-fields';
import { FIELD_SIGNATURE_META_DEFAULT_VALUES } from '../../../types/field-meta';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { logger } from '../../../utils/logger';
import { createEnvelope } from '../../envelope/create-envelope';
import { isRevalleExternalEmail } from '../assert-recipient-domains';
import { revalleErrorCode } from '../error-code';
import { assertCollaboratorContractAdmin } from './create-from-envelope';
import { isWordConversionEnabled, WORD_CONVERSION_OFF_MESSAGE } from './gotenberg';
import { sendToRepresentative } from './representative';
import { ensureCollaboratorContractTeam } from './team';
import {
  assertCanTrackCollaboratorContract,
  findContractTrackingTeams,
  findStandardTeamOptions,
  findTrackableContractIds,
  TRACKING_FORBIDDEN_MESSAGE,
} from './tracking-access';
import { validateCollaboratorRows } from './validate-rows';
import { assertNotWordModelPdf, assertWordModelFor, parseWordPlaceholders } from './word-model';

// REVALLE (v.22): contrato para colaboradores pela página própria (só administrador do sistema). O assistente grava o
// rascunho; "Enviar para o representante" confere tudo de novo no servidor, guarda a lista (só as linhas prontas) e
// manda o documento ao representante. Os documentos dos colaboradores nascem quando ele assina (`build-documents.ts`).

/** Linha da lista já conferida na prévia; aqui é conferida de novo. */
export type ContractRowInput = { name: string; email: string; cpf: string; fields?: WordFields };

export type CollaboratorContractDraftFields = {
  title?: string | null;
  senderName?: string | null;
  documentDataId?: string | null;
  representativeEmail?: string | null;
  representativeRect?: SignatureRect | null;
  collaboratorRect?: SignatureRect | null;
  /** v.36: quadro "Nome do colaborador"; null = tirado. */
  nameRect?: SignatureRect | null;
  /** v.37: o contrato em Word; null = o PDF subido vale para todos. */
  wordModelId?: string | null;
};

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

const notFound = () =>
  new AppError(AppErrorCode.NOT_FOUND, {
    message: 'Contrato não encontrado.',
    userMessage: 'Contrato não encontrado.',
    statusCode: 404,
  });

const ALREADY_SENT_MESSAGE = 'Este contrato já foi enviado.';

const jsonRect = (
  rect: SignatureRect | null | undefined,
  clampRect: (rect: SignatureRect) => SignatureRect = clampSignatureRect,
) => (rect === undefined ? undefined : rect === null ? Prisma.DbNull : clampRect(rect));

const draftData = (fields: CollaboratorContractDraftFields) => ({
  title: fields.title === undefined ? undefined : fields.title?.trim() || null,
  senderName: fields.senderName === undefined ? undefined : fields.senderName?.trim() || null,
  sourcePdfDocumentDataId: fields.documentDataId,
  representativeEmail:
    fields.representativeEmail === undefined
      ? undefined
      : fields.representativeEmail
        ? normalizeEmail(fields.representativeEmail)
        : null,
});

/** Grava o rascunho do assistente (cria na primeira vez). Contrato já enviado não volta a ser rascunho. */
export const saveCollaboratorContractDraft = async ({
  userId,
  contractId,
  fields,
}: {
  userId: number;
  contractId?: string;
  fields: CollaboratorContractDraftFields;
}): Promise<{ contractId: string }> => {
  await assertCollaboratorContractAdmin(userId);

  // v.33: a prévia do rascunho mostra este arquivo a qualquer admin: nunca o arquivo de um documento.
  if (
    fields.documentDataId &&
    (await prisma.envelopeItem.findFirst({ where: { documentDataId: fields.documentDataId }, select: { id: true } }))
  ) {
    throw invalid('Suba o PDF do contrato de novo.');
  }

  if (fields.wordModelId) {
    await assertWordModelFor({ wordModelId: fields.wordModelId, documentDataId: fields.documentDataId, contractId });
  }

  const data = {
    ...draftData(fields),
    representativeRect: jsonRect(fields.representativeRect),
    collaboratorRect: jsonRect(fields.collaboratorRect),
    // v.37: com Word, o nome vem de {{NOME}} (o quadro do nome não vale).
    nameRect: fields.wordModelId ? Prisma.DbNull : jsonRect(fields.nameRect, clampNameRect),
    wordModelId: fields.wordModelId,
  };

  if (!contractId) {
    const created = await prisma.revalleCollaboratorContract.create({
      data: { ...data, createdById: userId, status: RevalleCollaboratorContractStatus.DRAFT },
      select: { id: true },
    });

    return { contractId: created.id };
  }

  const updated = await prisma.revalleCollaboratorContract.updateMany({
    where: { id: contractId, status: RevalleCollaboratorContractStatus.DRAFT },
    data,
  });

  if (updated.count === 0) {
    const exists = await prisma.revalleCollaboratorContract.findUnique({
      where: { id: contractId },
      select: { id: true },
    });

    throw exists ? invalid(ALREADY_SENT_MESSAGE, 409) : notFound();
  }

  return { contractId };
};

/** O PDF subido pelo assistente: existe, ainda não é de nenhum documento, e tem as páginas dos quadros. */
const assertContractPdf = async (documentDataId: string, rects: SignatureRect[]) => {
  const [documentData, usedBy] = await Promise.all([
    prisma.documentData.findUnique({ where: { id: documentDataId }, select: { type: true, data: true } }),
    prisma.envelopeItem.findFirst({ where: { documentDataId }, select: { id: true } }),
  ]);

  if (!documentData || usedBy) {
    throw invalid('Suba o PDF do contrato de novo.');
  }

  let pageCount: number;

  try {
    pageCount = (await PDF.load(await getFileServerSide(documentData))).getPageCount();
  } catch {
    throw invalid('Não foi possível ler o PDF do contrato.');
  }

  if (rects.some((rect) => rect.page > pageCount)) {
    throw invalid('Um quadro está numa página que o PDF não tem.');
  }
};

/**
 * "Enviar para o representante". Confere de novo no servidor: e-mail do representante da empresa, PDF e quadros, e a
 * lista contra a base do RH (só as linhas sem nenhum problema entram, com o nome do RH quando a base tem). Grava a lista
 * no banco (fora do payload de job, que vai para o log), cria o documento do representante no time "Contratos para
 * colaboradores" com a assinatura no quadro azul e envia. Com `contractId`, é o rascunho do assistente que é enviado (uma
 * vez só: o segundo clique recebe 409).
 */
export const createCollaboratorContract = async ({
  userId,
  contractId,
  title,
  senderName,
  documentDataId,
  representativeEmail,
  representativeRect,
  collaboratorRect,
  nameRect,
  wordModelId,
  rows,
  requestMetadata,
}: {
  userId: number;
  contractId?: string;
  title: string;
  senderName?: string | null;
  documentDataId: string;
  representativeEmail: string;
  representativeRect: SignatureRect;
  collaboratorRect: SignatureRect;
  /** v.36: quadro "Nome do colaborador" (opcional). */
  nameRect?: SignatureRect | null;
  /** v.37: o contrato em Word (cada pessoa recebe o documento com os dados dela). */
  wordModelId?: string | null;
  rows: ContractRowInput[];
  requestMetadata: ApiRequestMetadata;
}): Promise<{ contractId: string; warning?: 'REPRESENTATIVE_NOT_SENT' }> => {
  await assertCollaboratorContractAdmin(userId);

  // O segundo clique responde 409 antes de conferir de novo (o PDF já é do documento do representante).
  if (contractId) {
    const existing = await prisma.revalleCollaboratorContract.findUnique({
      where: { id: contractId },
      select: { status: true },
    });

    if (!existing) {
      throw notFound();
    }

    if (existing.status !== RevalleCollaboratorContractStatus.DRAFT) {
      throw invalid(ALREADY_SENT_MESSAGE, 409);
    }
  }

  const cleanTitle = title.trim();
  const repEmail = normalizeEmail(representativeEmail);
  const repRect = clampSignatureRect(ZSignatureRectSchema.parse(representativeRect));
  const colabRect = clampSignatureRect(ZSignatureRectSchema.parse(collaboratorRect));
  const colabNameRect = nameRect && !wordModelId ? clampNameRect(ZSignatureRectSchema.parse(nameRect)) : null;

  if (!cleanTitle) {
    throw invalid('Dê um título ao contrato.');
  }

  if (!repEmail || isRevalleExternalEmail(repEmail)) {
    throw invalid('O e-mail do representante tem de ser da empresa.');
  }

  if (rows.length === 0 || rows.length > REVALLE_COLLABORATOR_CONTRACT_MAX_ROWS) {
    throw invalid('A lista precisa ter de 1 a 3.000 colaboradores.');
  }

  await assertContractPdf(documentDataId, colabNameRect ? [repRect, colabRect, colabNameRect] : [repRect, colabRect]);

  const wordModel = wordModelId ? await assertWordModelFor({ wordModelId, documentDataId, contractId }) : null;

  if (!wordModel) {
    await assertNotWordModelPdf(documentDataId);
  }

  if (wordModel && !isWordConversionEnabled()) {
    throw invalid(WORD_CONVERSION_OFF_MESSAGE);
  }

  const fieldsByLine = new Map(rows.map((row, index) => [index + 1, row.fields]));

  const parsed: ParsedRow[] = rows.map((row, index) => ({
    line: index + 1,
    name: row.name.trim(),
    email: normalizeEmail(row.email),
    cpf: normalizeCpf(row.cpf),
  }));

  const preview = await validateCollaboratorRows(parsed, { withUnits: !!wordModel });
  const ready = preview.rows
    // v.37: com Word, a linha sem os dados de um campo obrigatório fica de fora (como na conferência).
    // v.42: os dados da empresa saem aqui da unidade do RH e ficam gravados com os campos da linha: o documento (e cada
    // nova tentativa de criá-lo) usa o que a conferência mostrou, sem consultar o RH de novo.
    .map((row) => ({
      row,
      word: wordModel ? wordRowData(wordModel.placeholders, fieldsByLine.get(row.line), row.hr) : null,
    }))
    .filter(({ row, word }) => row.issues.length === 0 && (!word || word.issues.length === 0))
    .map(({ row, word }) => ({
      // O nome do RH; vazio ou só espaços, o da planilha (v.36: é ele que vai no PDF com o quadro do nome).
      name: row.hrName?.trim() || row.name.trim(),
      email: normalizeEmail(row.email),
      cpf: row.cpf,
      ...(word ? { fields: word.fields } : {}),
    }));

  if (ready.length === 0) {
    throw invalid('Nenhum colaborador da lista está pronto para receber o contrato.');
  }

  const teamId = await ensureCollaboratorContractTeam(userId);

  const contractData = {
    title: cleanTitle,
    senderName: senderName?.trim() || REVALLE_COLLABORATOR_DEFAULT_SENDER_NAME,
    teamId,
    representativeEmail: repEmail,
    representativeRect: repRect,
    collaboratorRect: colabRect,
    nameRect: colabNameRect ?? Prisma.DbNull,
    sourcePdfDocumentDataId: documentDataId,
    wordModelId: wordModel?.id ?? null,
    status: RevalleCollaboratorContractStatus.AWAITING_REPRESENTATIVE,
    // Quem envia vira o dono (o time, o modelo e a resposta ao convite são dele), mesmo num rascunho de outro admin.
    createdById: userId,
  };

  // O rascunho vira "Aguardando representante" de uma vez (o segundo clique não acha mais o rascunho).
  const id = await prisma.$transaction(async (tx) => {
    let id: string;

    if (contractId) {
      const claimed = await tx.revalleCollaboratorContract.updateMany({
        where: { id: contractId, status: RevalleCollaboratorContractStatus.DRAFT },
        data: contractData,
      });

      if (claimed.count === 0) {
        throw invalid(ALREADY_SENT_MESSAGE, 409);
      }

      id = contractId;
    } else {
      id = (
        await tx.revalleCollaboratorContract.create({
          data: contractData,
          select: { id: true },
        })
      ).id;
    }

    await tx.revalleBulkSendUpload.create({
      data: { contractId: id, createdById: userId, rows: ready, totalRows: ready.length, duplicateRows: 0 },
    });

    return id;
  });

  let representativeEnvelopeId: string;

  try {
    const account = await prisma.user.findFirst({
      where: { email: insensitiveEquals(repEmail) },
      select: { name: true },
    });

    const envelope = await createEnvelope({
      userId,
      teamId,
      internalVersion: 2,
      normalizePdf: false,
      bypassDefaultRecipients: true,
      data: {
        type: EnvelopeType.DOCUMENT,
        title: cleanTitle,
        envelopeItems: [{ title: cleanTitle, documentDataId, order: 1 }],
        recipients: [
          {
            email: repEmail,
            name: account?.name?.trim() ?? '',
            role: RecipientRole.SIGNER,
            signingOrder: 1,
            fields: [
              { type: FieldType.SIGNATURE, fieldMeta: FIELD_SIGNATURE_META_DEFAULT_VALUES, documentDataId, ...repRect },
            ],
          },
        ],
      },
      requestMetadata,
    });

    representativeEnvelopeId = envelope.id;

    await prisma.revalleCollaboratorContract.update({ where: { id }, data: { representativeEnvelopeId } });
  } catch (error) {
    // Nada foi enviado: volta a ser rascunho e a lista sai do banco (o assistente envia de novo).
    await prisma.$transaction([
      prisma.revalleBulkSendUpload.deleteMany({ where: { contractId: id, completedAt: null } }),
      prisma.revalleCollaboratorContract.update({
        where: { id },
        data: { status: RevalleCollaboratorContractStatus.DRAFT },
      }),
    ]);

    throw error;
  }

  try {
    await sendToRepresentative({ representativeEnvelopeId, requestMetadata });
  } catch (error) {
    // O contrato existe e o documento fica como rascunho: a tela mostra o aviso e "Reenviar para o representante" (a
    // varredura também tenta de novo).
    logger.warn({
      msg: '[RevSign] contrato para colaboradores: envio ao representante falhou',
      contractId: id,
      code: revalleErrorCode(error),
    });

    return { contractId: id, warning: 'REPRESENTATIVE_NOT_SENT' };
  }

  return { contractId: id };
};

type CountsRow = {
  queued: number;
  sent: number;
  viewed: number;
  signed: number;
  rejected: number;
  failed: number;
  ended: number;
  emailNotSent: number;
};

const emptyCounts = (): CountsRow => ({
  queued: 0,
  sent: 0,
  viewed: 0,
  signed: 0,
  rejected: 0,
  failed: 0,
  ended: 0,
  emailNotSent: 0,
});

/**
 * Situação de cada documento do contrato, em grupos que não se repetem: na fila, enviado (sem abrir), visualizado,
 * assinado, recusado, falhou, (v.46) encerrado e (v.47) e-mail não saiu. Contagem no banco (um contrato pode ter 3.000
 * documentos). A mesma ordem de `collaboratorDocStatus`: quem assinou no instante do encerramento conta como assinado.
 */
const countsOf = async (contractId: string): Promise<CountsRow> => {
  const notSentBefore = new Date(Date.now() - REVALLE_EMAIL_NOT_SENT_AFTER_MS);
  const rows = await prisma.$queryRaw<Array<{ bucket: string; total: bigint }>>`
    SELECT CASE
             WHEN q.status = 'QUEUED' THEN 'queued'
             WHEN q.status = 'FAILED' THEN 'failed'
             WHEN r."signingStatus" = 'SIGNED' THEN 'signed'
             WHEN q.status = 'ENDED' THEN 'ended'
             WHEN r."signingStatus" = 'REJECTED' THEN 'rejected'
             WHEN r."readStatus" = 'OPENED' THEN 'viewed'
             WHEN r."sendStatus" = 'NOT_SENT' AND q."sentAt" < ${notSentBefore} THEN 'emailNotSent'
             ELSE 'sent'
           END AS bucket,
           count(*) AS total
    FROM "RevalleBulkSendQueue" q
    LEFT JOIN "Recipient" r ON r.id = q."recipientId"
    WHERE q."contractId" = ${contractId}
    GROUP BY 1`;

  const counts = emptyCounts();

  for (const row of rows) {
    if (row.bucket in counts) {
      counts[row.bucket as keyof CountsRow] = Number(row.total);
    }
  }

  return counts;
};

const summaryOf = async (contract: { id: string; status: RevalleCollaboratorContractStatus; paused: boolean }) => {
  const [counts, uploads] = await Promise.all([
    countsOf(contract.id),
    prisma.revalleBulkSendUpload.aggregate({
      where: { contractId: contract.id },
      _sum: { totalRows: true, duplicateRows: true, skippedCount: true, failedCount: true },
      _count: { completedAt: true, _all: true },
    }),
  ]);

  // Linhas da lista que não viraram documento (o motivo, só o código, vai para o log): contam como terminadas.
  const notCreated = uploads._sum.failedCount ?? 0;
  const queueTotal = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const expected = (uploads._sum.totalRows ?? 0) - (uploads._sum.duplicateRows ?? 0) - (uploads._sum.skippedCount ?? 0);
  const isBuilding = uploads._count._all > uploads._count.completedAt;
  // Recusado pelo representante: a lista nunca virou documento. v.46: encerrado, o que não virou documento não vira mais.
  const total =
    contract.status === RevalleCollaboratorContractStatus.REJECTED_BY_REPRESENTATIVE ||
    contract.status === RevalleCollaboratorContractStatus.ENDED
      ? queueTotal
      : Math.max(queueTotal, expected);

  return {
    counts: { ...counts, notCreated },
    total,
    isBuilding,
    status: effectiveCollaboratorContractStatus({
      status: contract.status,
      paused: contract.paused,
      total,
      finished: counts.signed + counts.rejected + counts.failed + notCreated,
      isBuilding,
    }),
  };
};

/** Lista "Contratos para colaboradores": os da página própria e os da v.21 (só leitura da situação). */
export const listCollaboratorContracts = async ({ userId }: { userId: number }) => {
  // v.40: o admin vê todos; quem está num time que acompanha, só os liberados ao time (nunca rascunho). Sem nenhum, 403.
  const scope = await findTrackableContractIds(userId);

  if (scope !== 'ALL' && scope.length === 0) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: TRACKING_FORBIDDEN_MESSAGE,
      userMessage: TRACKING_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
  }

  const contracts = await prisma.revalleCollaboratorContract.findMany({
    where: scope === 'ALL' ? {} : { id: { in: scope } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      title: true,
      status: true,
      paused: true,
      createdAt: true,
      representativeEnvelopeId: true,
      templateEnvelope: { select: { title: true } },
    },
  });

  return {
    isAdmin: scope === 'ALL',
    contracts: await Promise.all(
      contracts.map(async (contract) => {
        const summary = await summaryOf(contract);

        return {
          id: contract.id,
          title: contract.title ?? contract.templateEnvelope?.title ?? '',
          status: summary.status,
          total: summary.total,
          signed: summary.counts.signed,
          createdAt: contract.createdAt,
          /** Contrato da v.21 (modelo + planilha): só a situação. */
          isLegacy: contract.representativeEnvelopeId === null && contract.status !== 'DRAFT',
        };
      }),
    ),
  };
};

const representativeOf = async (representativeEnvelopeId: string | null) => {
  if (!representativeEnvelopeId) {
    return null;
  }

  const envelope = await prisma.envelope.findUnique({
    where: { id: representativeEnvelopeId },
    select: {
      status: true,
      team: { select: { url: true } },
      recipients: {
        where: { role: RecipientRole.SIGNER },
        orderBy: { id: 'asc' },
        take: 1,
        select: { name: true, email: true, signingStatus: true, readStatus: true, sendStatus: true, signedAt: true },
      },
    },
  });

  const [signer] = envelope?.recipients ?? [];

  if (!envelope || !signer) {
    return null;
  }

  const status =
    signer.signingStatus === SigningStatus.SIGNED
      ? 'SIGNED'
      : signer.signingStatus === SigningStatus.REJECTED
        ? 'REJECTED'
        : envelope.status === 'DRAFT'
          ? 'NOT_SENT'
          : signer.readStatus === ReadStatus.OPENED
            ? 'OPENED'
            : 'SENT';

  return {
    status: status as 'NOT_SENT' | 'SENT' | 'OPENED' | 'SIGNED' | 'REJECTED',
    signedAt: signer.signingStatus === SigningStatus.NOT_SIGNED ? null : signer.signedAt,
    name: signer.name,
    email: signer.email,
    envelopeId: representativeEnvelopeId,
    teamUrl: envelope.team.url,
  };
};

/**
 * Página do contrato: os dados do contrato (também os do rascunho, para o assistente continuar), as contagens por
 * situação e o representante. Sem a lista de colaboradores (ver `rows`) e nunca com CPF.
 */
export const getCollaboratorContract = async ({ userId, contractId }: { userId: number; contractId: string }) => {
  // v.40: também quem está num time que acompanha (só contrato enviado).
  const access = await assertCanTrackCollaboratorContract({ userId, contractId });

  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    include: {
      templateEnvelope: { select: { title: true } },
      wordModel: { select: { id: true, fileName: true, placeholders: true } },
    },
  });

  if (!contract) {
    throw notFound();
  }

  const [summary, representative, trackingTeams, standardTeams, endedBy] = await Promise.all([
    summaryOf(contract),
    representativeOf(contract.representativeEnvelopeId ?? contract.sourceEnvelopeId),
    findContractTrackingTeams(contract.id),
    // A lista para escolher os times só vai para o admin.
    access.isAdmin ? findStandardTeamOptions() : Promise.resolve([]),
    // v.46: quem encerrou (o nome; sem nome, o e-mail).
    contract.endedById === null
      ? Promise.resolve(null)
      : prisma.user.findUnique({ where: { id: contract.endedById }, select: { name: true, email: true } }),
  ]);

  const parseRect = (value: unknown) => {
    const parsed = ZSignatureRectSchema.safeParse(value);

    return parsed.success ? parsed.data : null;
  };

  return {
    contract: {
      id: contract.id,
      title: contract.title ?? contract.templateEnvelope?.title ?? '',
      status: summary.status,
      paused: contract.paused,
      senderName: contract.senderName,
      representativeEmail: contract.representativeEmail,
      // v.40: o que só serve ao assistente (PDF, quadros, Word) vai só para o admin.
      documentDataId: access.isAdmin ? contract.sourcePdfDocumentDataId : null,
      representativeRect: access.isAdmin ? parseRect(contract.representativeRect) : null,
      collaboratorRect: access.isAdmin ? parseRect(contract.collaboratorRect) : null,
      nameRect: access.isAdmin ? parseRect(contract.nameRect) : null,
      wordModel:
        access.isAdmin && contract.wordModel
          ? {
              id: contract.wordModel.id,
              fileName: contract.wordModel.fileName,
              placeholders: parseWordPlaceholders(contract.wordModel.placeholders),
            }
          : null,
      total: summary.total,
      isBuilding: summary.isBuilding,
      isLegacy: contract.representativeEnvelopeId === null && contract.status !== 'DRAFT',
      createdAt: contract.createdAt,
    },
    counts: summary.counts,
    /**
     * v.46: o encerramento (admin e times que acompanham veem): quando, quem, o motivo, se quem não assinou vê o aviso de
     * termo novo e quantos documentos foram encerrados. Null enquanto não foi encerrado.
     */
    ended:
      contract.status === RevalleCollaboratorContractStatus.ENDED && contract.endedAt
        ? {
            at: contract.endedAt,
            byName: endedBy?.name?.trim() || endedBy?.email || '—',
            reason: contract.endReason ?? '',
            newTermNotice: contract.endNewTermNotice,
            count: contract.endedCount ?? summary.counts.ended,
          }
        : null,
    /** v.40: quem pode escolher os times que acompanham (o admin). */
    canManage: access.isAdmin,
    trackingTeams,
    standardTeams,
    representative: representative
      ? {
          ...representative,
          // O nome que vale no certificado (o do RH), quando ele já assinou.
          name: contract.representativeName ?? representative.name,
        }
      : null,
  };
};
