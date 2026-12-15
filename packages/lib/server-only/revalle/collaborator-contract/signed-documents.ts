import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  RecipientRole,
  RevalleBulkSendStatus,
  RevalleCollaboratorContractStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isValidCpf } from '../../../revalle/cpf';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { recordContentEvent } from '../content/log';
import {
  buildSignedZipPaths,
  createSignedZipStream,
  NO_UNIT_LABEL,
  pickHrUnidade,
  resolveSignedUnitName,
  signedPdfFileName,
  signedUnitKey,
  signedZipFileName,
  summarizeSignedUnits,
} from './signed-files';
import { assertCanTrackCollaboratorContract } from './tracking-access';

// REVALLE (v.45): "Ver assinado" (o PDF selado de uma pessoa) e "Baixar assinados (.zip)" (os PDFs selados do contrato,
// uma pasta por unidade) na página do contrato para colaboradores. Mesmo acesso da página: o admin ou quem está num time
// que acompanha o contrato (`tracking-access.ts`); os outros, 403. Só documentos concluídos (todos assinaram e o PDF foi
// selado): na fila, enviado, recusado e falhou nunca. Cada abertura e cada .zip ficam em "Acessos ao conteúdo" (v.33)
// ANTES de o arquivo ser lido: sem registro, nada sai. O PDF traz os dados completos da pessoa (a tabela mascara o CPF):
// escolha do dono do produto.

const HR_CHUNK_SIZE = 500;

const notFound = (message = 'Não encontrado.') =>
  new AppError(AppErrorCode.NOT_FOUND, { message, userMessage: message, statusCode: 404 });

const findSentContractOrThrow = async (contractId: string) => {
  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { id: true, title: true, status: true },
  });

  // Rascunho não tem documentos: nada para ver nem baixar.
  if (!contract || contract.status === RevalleCollaboratorContractStatus.DRAFT) {
    throw notFound('Contrato não encontrado.');
  }

  return contract;
};

/**
 * As linhas da fila com o documento concluído (o PDF selado). v.46: também a linha encerrada cujo documento concluiu
 * (a pessoa assinou no mesmo instante do encerramento): assinado continua assinado.
 */
const signedQueueWhere = (contractId: string) => ({
  contractId,
  status: { in: [RevalleBulkSendStatus.SENT, RevalleBulkSendStatus.ENDED] },
  envelope: { status: DocumentStatus.COMPLETED },
});

const signedRowSelect = {
  id: true,
  name: true,
  cpf: true,
  recipientId: true,
  envelopeId: true,
  envelope: {
    select: {
      completedAt: true,
      envelopeItems: { orderBy: { order: 'asc' as const }, take: 1, select: { id: true, documentDataId: true } },
      recipients: { select: { id: true, name: true, role: true } },
    },
  },
};

type SignedRow = {
  id: string;
  name: string | null;
  cpf: string | null;
  recipientId: number;
  envelopeId: string;
  envelope: {
    completedAt: Date | null;
    envelopeItems: { id: string; documentDataId: string }[];
    recipients: { id: number; name: string; role: RecipientRole }[];
  };
};

const personNameOf = (row: SignedRow): string => {
  const signer =
    row.envelope.recipients.find((recipient) => recipient.id === row.recipientId) ??
    row.envelope.recipients.find((recipient) => recipient.role === RecipientRole.SIGNER);

  return (row.name ?? signer?.name ?? '').trim();
};

/**
 * A unidade do RH de cada CPF, em blocos de 500 (nunca uma consulta por pessoa). Sem a base do RH configurada (só em
 * desenvolvimento), ninguém tem unidade. Os resultados não vão para log.
 */
const findHrUnidades = async (cpfs: string[]): Promise<Map<string, string | null>> => {
  const unidades = new Map<string, string | null>();
  const repository = getColaboradoresRepository();
  const unique = [...new Set(cpfs.filter((cpf) => isValidCpf(cpf)))];

  if (!repository || unique.length === 0) {
    return unidades;
  }

  const byCpf = new Map<string, { unidade: string | null; situacao: string | null }[]>();

  for (let index = 0; index < unique.length; index += HR_CHUNK_SIZE) {
    for (const colaborador of await repository.findManyByCpf(unique.slice(index, index + HR_CHUNK_SIZE))) {
      const records = byCpf.get(colaborador.cpf) ?? [];

      records.push({ unidade: colaborador.unidade, situacao: colaborador.situacao });
      byCpf.set(colaborador.cpf, records);
    }
  }

  for (const [cpf, records] of byCpf) {
    unidades.set(cpf, pickHrUnidade(records));
  }

  return unidades;
};

export type SignedDocument = {
  queueId: string;
  envelopeId: string;
  envelopeItemId: string;
  documentDataId: string;
  completedAt: Date | null;
  personName: string;
  unit: string;
};

/**
 * Os documentos concluídos do contrato, com a unidade de cada pessoa (pela base do RH, ver `resolveSignedUnitName`), na
 * ordem do .zip: pela unidade e depois pelo nome. A contagem da tela e o .zip usam esta mesma lista.
 */
export const findSignedDocuments = async (contractId: string): Promise<SignedDocument[]> => {
  const rows: SignedRow[] = await prisma.revalleBulkSendQueue.findMany({
    where: signedQueueWhere(contractId),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: signedRowSelect,
  });

  const [hrUnidades, units] = await Promise.all([
    findHrUnidades(rows.flatMap((row) => (row.cpf ? [row.cpf] : []))),
    prisma.revalleUnit.findMany({ select: { hrUnitName: true, organisation: { select: { name: true } } } }),
  ]);

  const unitList = units.map((unit) => ({ hrUnitName: unit.hrUnitName, name: unit.organisation.name }));

  const documents = rows.flatMap((row): SignedDocument[] => {
    const item = row.envelope.envelopeItems[0];

    if (!item) {
      return [];
    }

    return [
      {
        queueId: row.id,
        envelopeId: row.envelopeId,
        envelopeItemId: item.id,
        documentDataId: item.documentDataId,
        completedAt: row.envelope.completedAt,
        personName: personNameOf(row),
        unit: row.cpf ? resolveSignedUnitName(hrUnidades.get(row.cpf) ?? null, unitList) : NO_UNIT_LABEL,
      },
    ];
  });

  const order = new Map(
    summarizeSignedUnits(documents.map((doc) => doc.unit)).map((s, i) => [signedUnitKey(s.unit), i]),
  );

  return documents.sort(
    (a, b) =>
      (order.get(signedUnitKey(a.unit)) ?? 0) - (order.get(signedUnitKey(b.unit)) ?? 0) ||
      a.personName.localeCompare(b.personName, 'pt-BR'),
  );
};

/** As unidades com assinados e quantos em cada uma, para o diálogo "Baixar contratos assinados". */
export const getCollaboratorContractSignedUnits = async ({
  userId,
  contractId,
}: {
  userId: number;
  contractId: string;
}) => {
  await assertCanTrackCollaboratorContract({ userId, contractId });
  await findSentContractOrThrow(contractId);

  const documents = await findSignedDocuments(contractId);

  return { total: documents.length, units: summarizeSignedUnits(documents.map((doc) => doc.unit)) };
};

/**
 * "Ver assinado": o PDF selado de uma pessoa do contrato. 403 para quem não acompanha o contrato; 404 se a pessoa não é
 * deste contrato ou o documento dela não está concluído. Registra a abertura antes de ler o arquivo.
 */
export const openCollaboratorSignedDocument = async ({
  userId,
  contractId,
  queueId,
  requestMetadata,
}: {
  userId: number;
  contractId: string;
  queueId: string;
  requestMetadata: RequestMetadata;
}): Promise<{ fileName: string; bytes: Uint8Array }> => {
  await assertCanTrackCollaboratorContract({ userId, contractId });

  const contract = await findSentContractOrThrow(contractId);

  const row: SignedRow | null = await prisma.revalleBulkSendQueue.findFirst({
    where: { id: queueId, ...signedQueueWhere(contractId) },
    select: signedRowSelect,
  });

  const item = row?.envelope.envelopeItems[0];

  if (!row || !item) {
    throw notFound('Documento assinado não encontrado neste contrato.');
  }

  await recordContentEvent({
    kind: 'VIEW',
    actorId: userId,
    envelopeId: row.envelopeId,
    envelopeItemId: item.id,
    requestMetadata,
    detail: `Contrato para colaboradores "${contract.title ?? ''}" (${contract.id}): Ver assinado`,
  });

  const documentData = await prisma.documentData.findUnique({
    where: { id: item.documentDataId },
    select: { type: true, data: true },
  });

  if (!documentData) {
    throw notFound('Documento assinado não encontrado neste contrato.');
  }

  return { fileName: signedPdfFileName(personNameOf(row)), bytes: await getFileServerSide(documentData) };
};

/**
 * "Baixar assinados (.zip)": os PDFs selados do contrato, `<Unidade>/<Nome>.pdf`, de uma unidade (`unit`, sem diferença
 * de acento e maiúsculas) ou de todas (`null`). 403 para quem não acompanha; 404 sem nenhum assinado no filtro. Registra
 * o download (quem, contrato, filtro e quantos arquivos) antes de ler qualquer arquivo.
 */
export const downloadCollaboratorSignedZip = async ({
  userId,
  contractId,
  unit,
  requestMetadata,
  now = new Date(),
}: {
  userId: number;
  contractId: string;
  unit: string | null;
  requestMetadata: RequestMetadata;
  now?: Date;
}): Promise<{ fileName: string; fileCount: number; stream: ReadableStream<Uint8Array> }> => {
  await assertCanTrackCollaboratorContract({ userId, contractId });

  const contract = await findSentContractOrThrow(contractId);
  const all = await findSignedDocuments(contractId);
  const documents = unit === null ? all : all.filter((doc) => signedUnitKey(doc.unit) === signedUnitKey(unit));

  if (documents.length === 0) {
    throw notFound('Nenhum contrato assinado para baixar.');
  }

  // A grafia da unidade como a tela mostra (a do primeiro documento dela).
  const unitLabel = unit === null ? null : documents[0].unit;

  await recordContentEvent({
    kind: 'DOWNLOAD',
    actorId: userId,
    requestMetadata,
    detail: `Contratos assinados (.zip) de "${contract.title ?? ''}" (${contract.id}): ${
      unitLabel ?? 'todas as unidades'
    }, ${documents.length} ${documents.length === 1 ? 'arquivo' : 'arquivos'}`,
  });

  const paths = buildSignedZipPaths(documents.map((doc) => ({ unit: doc.unit, personName: doc.personName })));

  const stream = createSignedZipStream(
    documents.map((doc, index) => ({
      path: paths[index],
      mtime: doc.completedAt,
      load: async () => {
        const documentData = await prisma.documentData.findUnique({
          where: { id: doc.documentDataId },
          select: { type: true, data: true },
        });

        if (!documentData) {
          throw new Error('REVALLE_SIGNED_ZIP_MISSING_FILE');
        }

        return await getFileServerSide(documentData);
      },
    })),
  );

  return {
    fileName: signedZipFileName({ title: contract.title ?? '', unit: unitLabel, now }),
    fileCount: documents.length,
    stream,
  };
};
