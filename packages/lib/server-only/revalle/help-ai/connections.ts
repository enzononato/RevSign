import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { logger } from '../../../utils/logger';

/** Por que a ligação acabou (`RevalleMcpConnection.revokedReason`). */
export const HELP_AI_REVOKE_REASON = {
  USER: 'USER',
  CLIENT: 'CLIENT',
  REPLACED: 'REPLACED',
  ACCESS: 'ACCESS',
  CODE_REUSE: 'CODE_REUSE',
  TOKEN_REUSE: 'TOKEN_REUSE',
  EXPIRED: 'EXPIRED',
} as const;

export type HelpAiRevokeReason = keyof typeof HELP_AI_REVOKE_REASON;

type Db = Pick<Prisma.TransactionClient, 'revalleMcpConnection' | 'revalleMcpAuthCode'>;

export const revokeHelpAiConnection = async (db: Db, id: string, reason: HelpAiRevokeReason): Promise<void> => {
  const { count } = await db.revalleMcpConnection.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });

  if (count > 0) {
    logger.info({ msg: 'Revalle help AI connection revoked', connectionId: id, reason });
  }
};

/**
 * Corta todas as ligações da pessoa (perfil tirado, conta desativada, e-mail que mudou de dono), e os códigos ainda não
 * trocados. Os tokens deixam de valer junto: toda chamada confere a ligação.
 */
export const revokeUserHelpAiConnections = async (
  db: Db,
  userId: number,
  reason: HelpAiRevokeReason,
): Promise<void> => {
  await db.revalleMcpAuthCode.deleteMany({ where: { userId, usedAt: null } });
  await db.revalleMcpConnection.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
};

const activeWhere = (userId: number): Prisma.RevalleMcpConnectionWhereInput => ({
  userId,
  revokedAt: null,
  expiresAt: { gt: new Date() },
  tokens: { some: { kind: 'REFRESH', usedAt: null, expiresAt: { gt: new Date() } } },
});

export const findHelpAiConnections = async (userId: number) =>
  await prisma.revalleMcpConnection.findMany({
    where: activeWhere(userId),
    orderBy: { createdAt: 'desc' },
    select: { id: true, clientName: true, redirectHost: true, createdAt: true, lastUsedAt: true, expiresAt: true },
  });

/** A pessoa desconecta uma ligação dela. A de outra pessoa responde como inexistente. */
export const disconnectHelpAi = async ({ userId, id }: { userId: number; id: string }): Promise<void> => {
  const connection = await prisma.revalleMcpConnection.findFirst({ where: { id, userId }, select: { id: true } });

  if (!connection) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Conexão não encontrada.',
      userMessage: 'Conexão não encontrada.',
      statusCode: 404,
    });
  }

  await revokeHelpAiConnection(prisma, id, HELP_AI_REVOKE_REASON.USER);
};
