import { prisma } from '@documenso/prisma';
import type { Prisma, RevalleContentAccessKind } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';

type ContentEventInput = {
  /** A transação da mudança registrada (as duas gravam juntas ou nenhuma grava). */
  tx?: Prisma.TransactionClient;
  kind: RevalleContentAccessKind;
  actorId: number;
  requestMetadata: RequestMetadata | undefined;
  envelopeId?: string;
  envelopeItemId?: string;
  targetUserId?: number;
  /** Os dados da conta, quando ela já não existe (excluída na mesma ação). */
  targetAccount?: { name: string | null; email: string };
  detail?: string;
};

/**
 * REVALLE (v.33): grava uma linha em "Acessos ao conteúdo", com os nomes do momento. Lança se não gravar: quem chama
 * registra ANTES de ler o arquivo, então sem registro o arquivo não abre. O erro do banco é trocado por um sem dados: nada
 * de nome, e-mail ou título vai para o log do servidor.
 */
export const recordContentEvent = async (input: ContentEventInput): Promise<void> => {
  try {
    await insertContentEvent(input);
  } catch (error) {
    console.error('REVALLE_CONTENT_LOG_FAILED', error instanceof Error ? error.name : 'unknown');

    throw new AppError('REVALLE_CONTENT_LOG_FAILED', {
      message: 'Não foi possível registrar o acesso. Tente de novo.',
      userMessage: 'Não foi possível registrar o acesso. Tente de novo.',
      statusCode: 500,
    });
  }
};

const insertContentEvent = async ({
  tx = prisma,
  kind,
  actorId,
  requestMetadata,
  envelopeId,
  envelopeItemId,
  targetUserId,
  targetAccount,
  detail,
}: ContentEventInput): Promise<void> => {
  const [actor, envelope, item, target] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true, email: true } }),
    envelopeId ? tx.envelope.findUnique({ where: { id: envelopeId }, select: { title: true } }) : null,
    envelopeItemId ? tx.envelopeItem.findUnique({ where: { id: envelopeItemId }, select: { title: true } }) : null,
    targetUserId && !targetAccount
      ? tx.user.findUnique({ where: { id: targetUserId }, select: { name: true, email: true } })
      : Promise.resolve(null),
  ]);

  await tx.revalleContentAccessLog.create({
    data: {
      kind,
      actorId,
      actorName: actor.name,
      actorEmail: actor.email,
      ipAddress: requestMetadata?.ipAddress ?? null,
      envelopeId: envelopeId ?? null,
      envelopeTitle: envelope?.title ?? null,
      envelopeItemId: envelopeItemId ?? null,
      itemTitle: item?.title ?? null,
      targetUserId: targetUserId ?? null,
      targetName: (targetAccount ?? target)?.name ?? null,
      targetEmail: (targetAccount ?? target)?.email ?? null,
      detail: detail ?? null,
    },
  });
};

export const CONTENT_ACCESSES_PER_PAGE = 50;

/** A página "Acessos ao conteúdo": do mais recente para o mais antigo, com filtro por pessoa (quem fez ou quem recebeu). */
export const findContentAccesses = async ({ personId, page }: { personId?: number; page: number }) => {
  const where: Prisma.RevalleContentAccessLogWhereInput = personId
    ? { OR: [{ actorId: personId }, { targetUserId: personId }] }
    : {};

  const [rows, count, people] = await Promise.all([
    prisma.revalleContentAccessLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * CONTENT_ACCESSES_PER_PAGE,
      take: CONTENT_ACCESSES_PER_PAGE,
    }),
    prisma.revalleContentAccessLog.count({ where }),
    listAccessPeople(),
  ]);

  return { rows, count, page, pageCount: Math.max(1, Math.ceil(count / CONTENT_ACCESSES_PER_PAGE)), people };
};

/** As pessoas do filtro: quem aparece no registro, com o nome mais recente dele (a conta pode já não existir). */
const listAccessPeople = async (): Promise<{ userId: number; name: string }[]> => {
  const rows = await prisma.$queryRaw<{ userId: number; name: string }[]>`
    SELECT DISTINCT ON (p."userId") p."userId", COALESCE(NULLIF(trim(p.name), ''), p.email) AS name
    FROM (
      SELECT "actorId" AS "userId", "actorName" AS name, "actorEmail" AS email, "createdAt" FROM "RevalleContentAccessLog"
      UNION ALL
      SELECT "targetUserId", "targetName", "targetEmail", "createdAt" FROM "RevalleContentAccessLog"
      WHERE "targetUserId" IS NOT NULL AND "targetEmail" IS NOT NULL
    ) p
    ORDER BY p."userId", p."createdAt" DESC
  `;

  return rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
};
