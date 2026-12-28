import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from '@documenso/prisma';

import { type AuthorizeRequest, HELP_AI_SCOPE } from '../../../revalle/help-ai/oauth';
import { logger } from '../../../utils/logger';
import { getHelpAiAccess } from './access';
import { HELP_AI_REVOKE_REASON, revokeHelpAiConnection } from './connections';

/**
 * REVALLE (v.67): códigos e tokens do OAuth da Ajuda. Aleatórios (256 bits), guardados só como SHA-256. O acesso dura
 * pouco; o refresh troca a cada uso, e o reuso de um já trocado (ou de um código) revoga a ligação inteira.
 */

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export const HELP_AI_CODE_TTL_MS = 2 * MINUTE;
export const HELP_AI_ACCESS_TTL_MS = 30 * MINUTE;
export const HELP_AI_REFRESH_TTL_MS = 30 * DAY;
/** Depois disso a pessoa autoriza de novo, mesmo usando todo dia. */
export const HELP_AI_CONNECTION_TTL_MS = 180 * DAY;
/** Ligações ativas por pessoa (vários computadores ou contas): a mais antiga sai. */
const MAX_CONNECTIONS = 10;

const PREFIX = { CODE: 'rsajuda_cod_', ACCESS: 'rsajuda_ace_', REFRESH: 'rsajuda_ren_' } as const;

const createSecret = (kind: keyof typeof PREFIX): string => `${PREFIX[kind]}${randomBytes(32).toString('base64url')}`;

const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex');

const isSecret = (kind: keyof typeof PREFIX, value: string): boolean =>
  value.startsWith(PREFIX[kind]) && /^[A-Za-z0-9_-]{43}$/.test(value.slice(PREFIX[kind].length));

const matchesChallenge = (verifier: string, challenge: string): boolean => {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return false;
  }

  const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const issueHelpAiCode = async ({
  userId,
  clientName,
  request,
}: {
  userId: number;
  clientName: string;
  request: AuthorizeRequest;
}): Promise<string> => {
  const code = createSecret('CODE');

  await prisma.revalleMcpAuthCode.create({
    data: {
      codeHash: hashSecret(code),
      userId,
      clientId: request.clientId,
      clientName,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scope: request.scope,
      resource: request.resource,
      expiresAt: new Date(Date.now() + HELP_AI_CODE_TTL_MS),
    },
  });

  return code;
};

export type HelpAiTokens = { accessToken: string; refreshToken: string; expiresIn: number; scope: string };

/** `null`: recusado (a resposta é sempre `invalid_grant`, sem dizer o motivo). */
type TokenResult = HelpAiTokens | null;

const newTokenRows = (connectionId: string, connectionExpiresAt: Date) => {
  const now = Date.now();
  const cap = (ttl: number) => new Date(Math.min(now + ttl, connectionExpiresAt.getTime()));
  const accessToken = createSecret('ACCESS');
  const refreshToken = createSecret('REFRESH');
  const accessExpiresAt = cap(HELP_AI_ACCESS_TTL_MS);

  return {
    rows: [
      { tokenHash: hashSecret(accessToken), kind: 'ACCESS', connectionId, expiresAt: accessExpiresAt },
      { tokenHash: hashSecret(refreshToken), kind: 'REFRESH', connectionId, expiresAt: cap(HELP_AI_REFRESH_TTL_MS) },
    ],
    tokens: {
      accessToken,
      refreshToken,
      expiresIn: Math.max(1, Math.floor((accessExpiresAt.getTime() - now) / 1000)),
    },
  };
};

export const exchangeHelpAiCode = async ({
  code,
  clientId,
  redirectUri,
  codeVerifier,
  resource,
}: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  /** Opcional aqui: o código já está amarrado ao recurso. Se vier, tem de ser o mesmo. */
  resource: string | null;
}): Promise<TokenResult> => {
  if (!isSecret('CODE', code)) {
    return null;
  }

  const codeHash = hashSecret(code);
  const row = await prisma.revalleMcpAuthCode.findUnique({ where: { codeHash } });

  if (!row) {
    return null;
  }

  const { allowed } = await getHelpAiAccess(row.userId);

  return await prisma.$transaction(async (tx) => {
    // Quem marca `usedAt` primeiro leva; o segundo espera a trava da linha e cai no reuso, já com a ligação gravada.
    const claimed = await tx.revalleMcpAuthCode.updateMany({
      where: { codeHash, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (claimed.count === 0) {
      const used = await tx.revalleMcpAuthCode.findUnique({ where: { codeHash }, select: { connectionId: true } });

      if (used?.connectionId) {
        await revokeHelpAiConnection(tx, used.connectionId, HELP_AI_REVOKE_REASON.CODE_REUSE);
      }

      return null;
    }

    // Conferido depois de gasto: um código que apareceu com dado errado não vale mais.
    if (
      !allowed ||
      row.expiresAt.getTime() <= Date.now() ||
      row.clientId !== clientId ||
      row.redirectUri !== redirectUri ||
      (resource !== null && row.resource !== resource) ||
      !matchesChallenge(codeVerifier, row.codeChallenge)
    ) {
      return null;
    }

    const older = await tx.revalleMcpConnection.findMany({
      where: { userId: row.userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      skip: MAX_CONNECTIONS - 1,
      select: { id: true },
    });

    for (const { id } of older) {
      await revokeHelpAiConnection(tx, id, HELP_AI_REVOKE_REASON.REPLACED);
    }

    const connection = await tx.revalleMcpConnection.create({
      data: {
        userId: row.userId,
        clientId: row.clientId,
        clientName: row.clientName,
        redirectHost: new URL(row.redirectUri).host,
        scope: row.scope,
        resource: row.resource,
        expiresAt: new Date(Date.now() + HELP_AI_CONNECTION_TTL_MS),
      },
    });
    const { rows, tokens } = newTokenRows(connection.id, connection.expiresAt);

    await tx.revalleMcpToken.createMany({ data: rows });
    await tx.revalleMcpAuthCode.update({ where: { codeHash }, data: { connectionId: connection.id } });

    logger.info({
      msg: 'Revalle help AI connected',
      connectionId: connection.id,
      userId: row.userId,
      clientId: row.clientId,
    });

    return { ...tokens, scope: connection.scope };
  });
};

export const refreshHelpAiTokens = async ({
  refreshToken,
  clientId,
  resource,
}: {
  refreshToken: string;
  clientId: string;
  resource: string | null;
}): Promise<TokenResult> => {
  if (!isSecret('REFRESH', refreshToken)) {
    return null;
  }

  const tokenHash = hashSecret(refreshToken);
  const row = await prisma.revalleMcpToken.findUnique({ where: { tokenHash }, include: { connection: true } });

  if (!row || row.kind !== 'REFRESH' || row.connection.clientId !== clientId) {
    return null;
  }

  const { connection } = row;
  const { allowed } = await getHelpAiAccess(connection.userId);

  if (!allowed) {
    await revokeHelpAiConnection(prisma, connection.id, HELP_AI_REVOKE_REASON.ACCESS);

    return null;
  }

  if (resource !== null && resource !== connection.resource) {
    return null;
  }

  return await prisma.$transaction(async (tx) => {
    const claimed = await tx.revalleMcpToken.updateMany({
      where: { tokenHash, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (claimed.count === 0) {
      await revokeHelpAiConnection(tx, connection.id, HELP_AI_REVOKE_REASON.TOKEN_REUSE);

      return null;
    }

    const current = await tx.revalleMcpConnection.findUnique({
      where: { id: connection.id },
      select: { revokedAt: true },
    });
    const now = Date.now();

    if (!current || current.revokedAt || row.expiresAt.getTime() <= now || connection.expiresAt.getTime() <= now) {
      return null;
    }

    const { rows, tokens } = newTokenRows(connection.id, connection.expiresAt);

    await tx.revalleMcpToken.createMany({ data: rows });

    return { ...tokens, scope: connection.scope };
  });
};

/** RFC 7009: o aplicativo desliga. Token desconhecido não é erro. */
export const revokeHelpAiToken = async ({ token, clientId }: { token: string; clientId: string }): Promise<void> => {
  if (!isSecret('REFRESH', token) && !isSecret('ACCESS', token)) {
    return;
  }

  const row = await prisma.revalleMcpToken.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: { connection: { select: { id: true, clientId: true } } },
  });

  if (row && row.connection.clientId === clientId) {
    await revokeHelpAiConnection(prisma, row.connection.id, HELP_AI_REVOKE_REASON.CLIENT);
  }
};

export type HelpAiCaller = { userId: number; isAdmin: boolean; connectionId: string; clientId: string };

/** A cada chamada: token de acesso, prazo, ligação, recurso, escopo e o acesso da pessoa, tudo lido do banco. */
export const authenticateHelpAi = async (token: string, resource: string): Promise<HelpAiCaller | null> => {
  if (!isSecret('ACCESS', token)) {
    return null;
  }

  const row = await prisma.revalleMcpToken.findUnique({
    where: { tokenHash: hashSecret(token) },
    include: { connection: true },
  });
  const now = Date.now();

  if (
    !row ||
    row.kind !== 'ACCESS' ||
    row.expiresAt.getTime() <= now ||
    row.connection.revokedAt ||
    row.connection.expiresAt.getTime() <= now ||
    row.connection.resource !== resource ||
    row.connection.scope !== HELP_AI_SCOPE
  ) {
    return null;
  }

  const { connection } = row;
  const access = await getHelpAiAccess(connection.userId);

  if (!access.allowed) {
    await revokeHelpAiConnection(prisma, connection.id, HELP_AI_REVOKE_REASON.ACCESS);

    return null;
  }

  // "Usado por último": no máximo uma gravação por minuto.
  if (!connection.lastUsedAt || now - connection.lastUsedAt.getTime() > MINUTE) {
    await prisma.revalleMcpConnection.updateMany({
      where: { id: connection.id },
      data: { lastUsedAt: new Date(now) },
    });
  }

  return {
    userId: connection.userId,
    isAdmin: access.isAdmin,
    connectionId: connection.id,
    clientId: connection.clientId,
  };
};

/** Faxina: códigos e tokens vencidos saem; a ligação sem token que valha é marcada como vencida e fica de registro. */
export const cleanupHelpAi = async () => {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - DAY);

  const expired = await prisma.revalleMcpConnection.updateMany({
    where: {
      revokedAt: null,
      createdAt: { lt: dayAgo },
      OR: [{ expiresAt: { lt: now } }, { tokens: { none: { kind: 'REFRESH', usedAt: null, expiresAt: { gt: now } } } }],
    },
    data: { revokedAt: now, revokedReason: HELP_AI_REVOKE_REASON.EXPIRED },
  });
  const codes = await prisma.revalleMcpAuthCode.deleteMany({ where: { expiresAt: { lt: dayAgo } } });
  const tokens = await prisma.revalleMcpToken.deleteMany({ where: { expiresAt: { lt: dayAgo } } });

  return { expired: expired.count, codes: codes.count, tokens: tokens.count };
};
