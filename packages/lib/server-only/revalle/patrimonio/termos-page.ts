import { prisma } from '@documenso/prisma';
import { Prisma, RecipientRole } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { escapeLike } from '../../../revalle/insensitive-equals';
import {
  type PatrimonioTermoKindFilter,
  type PatrimonioTermoRow,
  type PatrimonioTermoStatusFilter,
  patrimonioKindLabel,
  patrimonioStatusWhere,
  patrimonioTermosCsv,
} from '../../../revalle/patrimonio/termos-page';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { sanitizeFileSegment, slugifyForFileName } from '../collaborator-contract/signed-files';
import { recordContentEvent } from '../content/log';
import { assertCanViewPatrimonioTermos } from './viewer-access';
import { computeTermoStatus } from './webhook';

// REVALLE (v.51): página "Termos de equipamento". Lista, "Baixar situação" e "Ver assinado" dos termos do Patrimônio,
// para o admin e os times liberados (`viewer-access.ts`). Nenhuma ação sobre o termo; nunca CPF.

export const PATRIMONIO_TERMOS_PER_PAGE = 20;

const MAX_PER_PAGE = 100;

const CSV_MAX_ROWS = 5000;

const QUERY_MAX_LENGTH = 120;

export type PatrimonioTermosFilter = {
  kind: PatrimonioTermoKindFilter;
  status: PatrimonioTermoStatusFilter;
  query?: string | null;
};

const rowSelect = {
  envelopeId: true,
  kind: true,
  createdAt: true,
  cancelReason: true,
  envelope: {
    select: {
      title: true,
      status: true,
      deletedAt: true,
      recipients: {
        where: { role: RecipientRole.SIGNER },
        orderBy: { id: 'asc' },
        take: 1,
        select: {
          name: true,
          email: true,
          signingStatus: true,
          signedAt: true,
          expiresAt: true,
          rejectionReason: true,
          sentAt: true,
        },
      },
    },
  },
} satisfies Prisma.RevallePatrimonioTermoSelect;

type SelectedTermo = Prisma.RevallePatrimonioTermoGetPayload<{ select: typeof rowSelect }>;

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);

const toRow = (termo: SelectedTermo, now: Date): PatrimonioTermoRow => {
  const [signer] = termo.envelope.recipients;
  const status = computeTermoStatus(
    {
      envelopeStatus: termo.envelope.status,
      deletedAt: termo.envelope.deletedAt,
      signer: signer ? { signingStatus: signer.signingStatus, expiresAt: signer.expiresAt } : null,
    },
    now,
  );

  return {
    termoId: termo.envelopeId,
    kind: termo.kind,
    title: termo.envelope.title,
    signerName: signer?.name ?? '',
    signerEmail: signer?.email ?? '',
    createdAt: termo.createdAt.toISOString(),
    sentAt: iso(signer?.sentAt),
    status,
    signedAt: status === 'SIGNED' ? iso(signer?.signedAt) : null,
    reason:
      status === 'REJECTED'
        ? (signer?.rejectionReason ?? null)
        : status === 'CANCELLED'
          ? (termo.cancelReason ?? null)
          : null,
  };
};

// Maiúsculas acentuadas também: tirar o acento antes do `lower` não depende do LC_CTYPE do banco (como na busca das notas).
const FOLD_FROM = 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ';
const FOLD_TO = 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN';

/**
 * Os termos cujo título, nome ou e-mail de quem assina contém o texto. Sem acento e sem diferença de maiúscula; `%`, `_`
 * e `\` do texto valem como letras.
 */
const findSearchTermoIds = async (query: string): Promise<string[]> => {
  const fold = (value: Prisma.Sql) => Prisma.sql`lower(translate(${value}, ${FOLD_FROM}, ${FOLD_TO}))`;
  const pattern = Prisma.sql`'%' || ${fold(Prisma.sql`${escapeLike(query)}::text`)} || '%'`;
  const like = (column: Prisma.Sql) => Prisma.sql`${fold(column)} LIKE ${pattern} ESCAPE '\\'`;

  const rows = await prisma.$queryRaw<{ envelopeId: string }[]>`
    SELECT t."envelopeId"
    FROM "RevallePatrimonioTermo" t
    JOIN "Envelope" e ON e.id = t."envelopeId"
    WHERE ${like(Prisma.sql`e.title`)}
       OR EXISTS (
         SELECT 1 FROM "Recipient" r
         WHERE r."envelopeId" = e.id AND r.role = 'SIGNER'
           AND (${like(Prisma.sql`r.name`)} OR ${like(Prisma.sql`r.email`)})
       )
  `;

  return rows.map((row) => row.envelopeId);
};

const buildWhere = async (
  filter: PatrimonioTermosFilter,
  now: Date,
): Promise<Prisma.RevallePatrimonioTermoWhereInput> => {
  // Rascunho = envio interrompido no meio: nunca aparece.
  const and: Prisma.RevallePatrimonioTermoWhereInput[] = [{ envelope: { status: { not: 'DRAFT' } } }];

  if (filter.kind !== 'ALL') {
    and.push({ kind: filter.kind });
  }

  if (filter.status !== 'ALL') {
    and.push(patrimonioStatusWhere(filter.status, now));
  }

  const query = filter.query?.trim().slice(0, QUERY_MAX_LENGTH);

  if (query) {
    and.push({ envelopeId: { in: await findSearchTermoIds(query) } });
  }

  return { AND: and };
};

/** A lista da página, mais novos primeiro. 403 para quem não vê a página. */
export const findPatrimonioTermosPage = async ({
  userId,
  page,
  perPage = PATRIMONIO_TERMOS_PER_PAGE,
  ...filter
}: PatrimonioTermosFilter & { userId: number; page: number; perPage?: number }) => {
  await assertCanViewPatrimonioTermos(userId);

  const now = new Date();
  const take = Math.min(Math.max(Math.trunc(perPage) || PATRIMONIO_TERMOS_PER_PAGE, 1), MAX_PER_PAGE);
  const where = await buildWhere(filter, now);

  const total = await prisma.revallePatrimonioTermo.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / take));
  const current = Math.min(Math.max(Math.trunc(page) || 1, 1), totalPages);

  const termos = await prisma.revallePatrimonioTermo.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { envelopeId: 'desc' }],
    skip: (current - 1) * take,
    take,
    select: rowSelect,
  });

  return { rows: termos.map((termo) => toRow(termo, now)), total, totalPages, page: current, perPage: take };
};

/** "Baixar situação": a planilha com os filtros da tela (até 5.000 linhas). 403 para quem não vê a página. */
export const exportPatrimonioTermosCsv = async ({
  userId,
  ...filter
}: PatrimonioTermosFilter & { userId: number }): Promise<{ csv: string; fileName: string }> => {
  await assertCanViewPatrimonioTermos(userId);

  const now = new Date();
  const termos = await prisma.revallePatrimonioTermo.findMany({
    where: await buildWhere(filter, now),
    orderBy: [{ createdAt: 'desc' }, { envelopeId: 'desc' }],
    take: CSV_MAX_ROWS,
    select: rowSelect,
  });

  const date = now.toISOString().slice(0, 10);

  return {
    csv: patrimonioTermosCsv(termos.map((termo) => toRow(termo, now))),
    fileName: `termos-de-equipamento-${date}.csv`,
  };
};

const notFound = (message: string) =>
  new AppError(AppErrorCode.NOT_FOUND, { message, userMessage: message, statusCode: 404 });

/**
 * "Ver assinado": o PDF selado do termo. 403 para quem não vê a página; 404 se o termo não existe ou não está assinado.
 * Registra a abertura em "Acessos ao conteúdo" ANTES de ler o arquivo.
 */
export const openPatrimonioSignedTermo = async ({
  userId,
  termoId,
  requestMetadata,
}: {
  userId: number;
  termoId: string;
  requestMetadata: RequestMetadata;
}): Promise<{ fileName: string; bytes: Uint8Array }> => {
  await assertCanViewPatrimonioTermos(userId);

  const termo =
    termoId.length <= 100
      ? await prisma.revallePatrimonioTermo.findUnique({
          where: { envelopeId: termoId },
          select: {
            ...rowSelect,
            envelope: {
              select: {
                ...rowSelect.envelope.select,
                envelopeItems: {
                  orderBy: { order: 'asc' },
                  take: 1,
                  select: { id: true, documentDataId: true },
                },
              },
            },
          },
        })
      : null;

  if (!termo || termo.envelope.status !== 'COMPLETED') {
    throw notFound('Termo assinado não encontrado.');
  }

  const item = termo.envelope.envelopeItems[0];

  if (!item) {
    throw notFound('Termo assinado não encontrado.');
  }

  const kindLabel = patrimonioKindLabel(termo.kind);
  const signerName = termo.envelope.recipients[0]?.name ?? '';

  await recordContentEvent({
    kind: 'VIEW',
    actorId: userId,
    envelopeId: termo.envelopeId,
    envelopeItemId: item.id,
    requestMetadata,
    detail: `Termo de equipamento (${kindLabel}) "${termo.envelope.title}": Ver assinado`,
  });

  const documentData = await prisma.documentData.findUnique({
    where: { id: item.documentDataId },
    select: { type: true, data: true },
  });

  if (!documentData) {
    throw notFound('Termo assinado não encontrado.');
  }

  const fileName = `termo-${slugifyForFileName(kindLabel, 'termo')}-${sanitizeFileSegment(signerName, 'Colaborador')}.pdf`;

  return { fileName, bytes: await getFileServerSide(documentData) };
};
