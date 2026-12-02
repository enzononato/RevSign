import type { prisma } from '@documenso/prisma';
import { Prisma, RevalleFinanceStatus } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { FINANCE_CHANGE_LEASE_MS } from '../finance/successor';
import { type InvoiceChainRow, nextChainFrontier } from './move-invoice-unit-plan';

/**
 * REVALLE (v.32): as travas de tudo que muda documento de lugar, num lugar só (Organizar, "acompanha a pessoa", "Levar",
 * "Juntar em…", "Mudar de unidade" e o reparo). Ordem, sempre a mesma: a pessoa (`lockPersonTeams`), a classificação das
 * notas (a primeira trava da selagem e da nova versão) e os envelopes.
 */

/** O cliente de fora ou o da transação (a cadeia é lida de novo com as linhas travadas). */
type Client = Prisma.TransactionClient | typeof prisma;

/** Quem estiver usando o documento (assinando, editando) pode segurar a linha por um instante. */
export const MOVE_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

/** A cadeia mudou desde o plano: nada sai do lugar (rodar de novo refaz o plano). */
export const MOVE_RACE_CODE = 'REVALLE_MOVE_RACE';
/** "Corrigir conta" ou "Corrigir centro de custo" criando a nova versão agora: mover separaria as versões. */
export const MOVE_VERSION_IN_PROGRESS_CODE = 'REVALLE_MOVE_VERSION_IN_PROGRESS';

/** Uma troca de time (ou um documento levado) de cada pessoa por vez: vale até o fim da transação. */
export const lockPersonTeams = async (tx: Prisma.TransactionClient, userId: number) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('revalle:person-team'), ${userId}::int)`;
};

/** A pessoa alcança o time (posta nele, ou administra a unidade)? */
export const isInTeam = async (tx: Prisma.TransactionClient, userId: number, teamId: number): Promise<boolean> =>
  (await tx.organisationGroupMember.count({
    where: { organisationMember: { userId }, group: { teamGroups: { some: { teamId } } } },
  })) > 0;

/** Proteção contra uma cadeia ligada em círculo por dado errado (uma cadeia real tem poucas versões). */
const MAX_CHAIN_ROUNDS = 50;

const chainRowSelect = {
  id: true,
  userId: true,
  createdAt: true,
  teamId: true,
  deletedAt: true,
  revalleInvoice: { select: { previousEnvelopeId: true, supersededByEnvelopeId: true } },
} satisfies Prisma.EnvelopeSelect;

/**
 * Todas as versões ligadas às notas dadas (anterior e seguinte, nos dois sentidos), estejam no time que estiverem e
 * também as excluídas (a versão substituída fica escondida): levar só parte de uma cadeia separaria as versões.
 */
export const loadInvoiceChainRows = async (client: Client, seedIds: string[]): Promise<InvoiceChainRow[]> => {
  const rows = new Map<string, InvoiceChainRow>();
  const seen = new Set(seedIds);
  let frontier = [...seen];

  for (let round = 0; frontier.length > 0 && round < MAX_CHAIN_ROUNDS; round++) {
    const found = await client.envelope.findMany({
      where: {
        OR: [
          { id: { in: frontier } },
          { revalleInvoice: { is: { previousEnvelopeId: { in: frontier } } } },
          { revalleInvoice: { is: { supersededByEnvelopeId: { in: frontier } } } },
        ],
      },
      select: chainRowSelect,
    });

    const fresh = found
      .filter((envelope) => !rows.has(envelope.id))
      .map((envelope) => ({
        id: envelope.id,
        userId: envelope.userId,
        createdAt: envelope.createdAt,
        teamId: envelope.teamId,
        deletedAt: envelope.deletedAt,
        previousEnvelopeId: envelope.revalleInvoice?.previousEnvelopeId ?? null,
        supersededByEnvelopeId: envelope.revalleInvoice?.supersededByEnvelopeId ?? null,
      }));

    for (const row of fresh) {
      rows.set(row.id, row);
      seen.add(row.id);
    }

    frontier = nextChainFrontier(fresh, seen);

    for (const id of frontier) {
      seen.add(id);
    }
  }

  return [...rows.values()];
};

const sameIds = (a: string[], b: string[]) => {
  const set = new Set(a);

  return a.length === b.length && b.every((id) => set.has(id));
};

/**
 * A cópia que "Corrigir conta" acabou de criar ainda não está ligada à versão atual: parece um rascunho avulso. É rascunho do
 * mesmo dono, sem classificação, criado depois de uma marca em andamento numa nota dele.
 */
const hasUnlinkedCopy = async (tx: Prisma.TransactionClient, ids: string[]): Promise<boolean> => {
  const since = new Date(Date.now() - FINANCE_CHANGE_LEASE_MS);
  const [row] = await tx.$queryRaw<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "Envelope" e
      JOIN "Envelope" marked ON marked."userId" = e."userId"
      JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = marked.id
      WHERE e.id IN (${Prisma.join(ids)})
        AND e.status = 'DRAFT' AND e.type = 'DOCUMENT'
        AND NOT EXISTS (SELECT 1 FROM "RevalleInvoiceClassification" own WHERE own."envelopeId" = e.id)
        AND c."financeStatus" = 'SUPERSEDED' AND c."supersededByEnvelopeId" IS NULL AND c."supersededAt" > ${since}
        AND e."createdAt" >= c."supersededAt" - interval '5 seconds'
    ) AS found`;

  return row?.found ?? false;
};

/**
 * Trava a cadeia inteira das notas `seedIds` (classificações e depois envelopes) e a devolve como ficou. Uma nova versão em
 * andamento recusa: ela marca a versão atual `SUPERSEDED` sem sucessora antes de copiar, e só liga a cópia no fim. Com as
 * classificações travadas, nenhuma nova versão começa nem é ligada até o fim desta transação. A marca que morreu no meio
 * (passou do prazo dela) não segura. `expectedIds`: a cadeia que o plano viu; diferente, recusa.
 */
export const lockChain = async (
  tx: Prisma.TransactionClient,
  seedIds: string[],
  { expectedIds }: { expectedIds?: string[] } = {},
): Promise<InvoiceChainRow[]> => {
  const ids = (await loadInvoiceChainRows(tx, seedIds)).map((row) => row.id).sort();

  if (ids.length === 0) {
    return [];
  }

  const marks = await tx.$queryRaw<{ status: string | null; supersededAt: Date | null; successor: string | null }[]>`
    SELECT "financeStatus"::text AS status, "supersededAt", "supersededByEnvelopeId" AS successor
    FROM "RevalleInvoiceClassification"
    WHERE "envelopeId" IN (${Prisma.join(ids)})
    ORDER BY "envelopeId"
    FOR UPDATE`;

  await tx.$queryRaw`SELECT id FROM "Envelope" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;

  const rows = await loadInvoiceChainRows(tx, seedIds);
  const lockedIds = rows.map((row) => row.id);

  if (!sameIds(ids, lockedIds) || (expectedIds && !sameIds(expectedIds, lockedIds))) {
    throw new AppError(MOVE_RACE_CODE);
  }

  const isInProgress = marks.some(
    (mark) =>
      mark.status === RevalleFinanceStatus.SUPERSEDED &&
      mark.successor === null &&
      (mark.supersededAt === null || Date.now() - mark.supersededAt.getTime() < FINANCE_CHANGE_LEASE_MS),
  );

  if (isInProgress || (await hasUnlinkedCopy(tx, ids))) {
    throw new AppError(MOVE_VERSION_IN_PROGRESS_CODE);
  }

  return rows;
};
