import { prisma } from '@documenso/prisma';
import { type Prisma, RevalleContentAccessKind, Role } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  CONTENT_FORBIDDEN_MESSAGE,
  CONTENT_OWNER_ONLY_MESSAGE,
  type ContentOwners,
  type ContentOwnersProblem,
  type ContentStanding,
  canViewAllContent,
  contentOwnersProblem,
  contentStanding,
  isProtectedAccountChange,
  parseContentOwners,
} from '../../../revalle/content-access/rules';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { env } from '../../../utils/env';
import { isAdmin } from '../../../utils/is-admin';
import { recordContentEvent } from './log';

/**
 * REVALLE (v.33): a permissão "Ver o conteúdo de todos os documentos". Os donos são os e-mails de
 * `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS` (conta ativa e admin do sistema); só eles dão ou tiram a permissão de outro admin.
 * Sem a variável, ninguém tem a permissão e o acesso é o da v.32. O papel, a conta e a permissão vêm sempre do banco.
 */
export const getContentOwners = (): ContentOwners => parseContentOwners(env('NEXT_PRIVATE_REVALLE_CONTENT_OWNERS'));

export const isContentControlled = (): boolean => getContentOwners().controlled;

/**
 * A variável tem um problema que o TI precisa corrigir? Vale para o aviso do painel e o do início do app; nunca leva o
 * valor. `NO_OWNER`: nenhum dono com conta ativa e de administrador (e-mail errado ou conta que não existe).
 */
export const getContentOwnersProblem = async (): Promise<ContentOwnersProblem> => {
  const owners = getContentOwners();

  if (!owners.controlled) {
    return null;
  }

  const activeOwners =
    owners.emails.length === 0
      ? 0
      : await prisma.user.count({
          where: {
            disabled: false,
            roles: { has: Role.ADMIN },
            email: { in: owners.emails, mode: 'insensitive' },
          },
        });

  return contentOwnersProblem(owners, activeOwners);
};

/** O que carregar da conta para saber a situação dela (`contentStandingOf`). */
export const contentAccountSelect = {
  email: true,
  disabled: true,
  roles: true,
  revalleContentGrant: { select: { userId: true } },
} satisfies Prisma.UserSelect;

type ContentAccountRecord = Prisma.UserGetPayload<{ select: typeof contentAccountSelect }>;

export const contentStandingOf = (user: ContentAccountRecord): ContentStanding =>
  contentStanding(
    {
      email: user.email,
      disabled: user.disabled,
      isSystemAdmin: isAdmin(user),
      hasGrant: user.revalleContentGrant !== null,
    },
    getContentOwners(),
  );

export const getContentStanding = async (userId: number): Promise<ContentStanding> => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: contentAccountSelect });

  return user ? contentStandingOf(user) : 'NONE';
};

/** Admin sem a permissão, com a variável preenchida: as rotas de conteúdo respondem 403 a ele. */
export const isContentRestrictedAdmin = async (userId: number): Promise<boolean> =>
  isContentControlled() && (await getContentStanding(userId)) === 'RESTRICTED';

export const contentForbiddenError = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: CONTENT_FORBIDDEN_MESSAGE,
    userMessage: CONTENT_FORBIDDEN_MESSAGE,
    statusCode: 403,
  });

/** Para as rotas de conteúdo, no lugar do "não encontrado": o admin sem a permissão recebe 403, exista ou não o documento. */
export const assertContentNotRestricted = async (userId: number): Promise<void> => {
  if (await isContentRestrictedAdmin(userId)) {
    throw contentForbiddenError();
  }
};

export const contentOwnerOnlyError = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: CONTENT_OWNER_ONLY_MESSAGE,
    userMessage: CONTENT_OWNER_ONLY_MESSAGE,
    statusCode: 403,
  });

export const assertContentOwner = async (userId: number): Promise<void> => {
  if ((await getContentStanding(userId)) !== 'OWNER') {
    throw contentOwnerOnlyError();
  }
};

/** A permissão da conta aberta em Pessoas → Editar (só um dono chega aqui). */
export const getContentPermission = async (userId: number) => {
  const standing = await getContentStanding(userId);

  return { isSystemAdmin: standing !== 'NONE', isOwner: standing === 'OWNER', allowed: canViewAllContent(standing) };
};

const notActiveAdminError = () => {
  const message = 'Só um administrador do sistema, com a conta ativa, pode ter esta permissão.';

  return new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
};

/** Prende a linha da conta até o fim da transação. */
export const lockAccount = async (tx: Prisma.TransactionClient, userId: number): Promise<void> => {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
};

/**
 * Dar ou tirar a permissão. Só um dono, só de outro admin ativo; a dos donos vem da variável e não muda aqui. Grava a
 * linha e o registro na mesma transação. Pedido repetido não registra de novo.
 */
export const setContentPermission = async ({
  userId,
  allowed,
  actorId,
  requestMetadata,
}: {
  userId: number;
  allowed: boolean;
  actorId: number;
  requestMetadata: RequestMetadata | undefined;
}): Promise<void> => {
  await assertContentOwner(actorId);

  const standing = await getContentStanding(userId);

  if (standing === 'OWNER') {
    const message = 'A permissão dos donos vem da configuração do servidor e não muda aqui.';

    throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
  }

  // Tirar vale sempre (também de quem deixou de ser admin); dar, só a um admin ativo.
  if (allowed && standing !== 'RESTRICTED' && standing !== 'GRANTED') {
    throw notActiveAdminError();
  }

  await prisma.$transaction(async (tx) => {
    // A linha da conta presa: quem tira o papel de admin (`update-account`) espera, e os dois nunca se cruzam.
    await lockAccount(tx, userId);

    const current = await tx.user.findUnique({ where: { id: userId }, select: contentAccountSelect });

    if (allowed && (!current || current.disabled || !isAdmin(current))) {
      throw notActiveAdminError();
    }

    const { count } = allowed
      ? await tx.revalleContentGrant.createMany({ data: [{ userId, grantedById: actorId }], skipDuplicates: true })
      : await tx.revalleContentGrant.deleteMany({ where: { userId } });

    if (count === 0) {
      return;
    }

    await recordContentEvent({
      tx,
      kind: allowed ? RevalleContentAccessKind.PERMISSION_GRANTED : RevalleContentAccessKind.PERMISSION_REVOKED,
      actorId,
      targetUserId: userId,
      requestMetadata,
    });
  });
};

/**
 * Guarda das telas de conta do admin (editar, desativar, excluir): ver `isProtectedAccountChange`. Sem a variável, passa.
 */
export const assertContentAccountChange = async ({
  actorId,
  userId,
  nextEmail,
  losesAccount,
}: {
  actorId: number;
  userId: number;
  nextEmail?: string;
  losesAccount?: boolean;
}): Promise<void> => {
  if (!isContentControlled()) {
    return;
  }

  const [target, actorStanding] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: contentAccountSelect }),
    getContentStanding(actorId),
  ]);

  if (
    target &&
    isProtectedAccountChange({
      owners: getContentOwners(),
      actorIsOwner: actorStanding === 'OWNER',
      target: { email: target.email, hasGrant: target.revalleContentGrant !== null },
      nextEmail,
      losesAccount,
    })
  ) {
    throw contentOwnerOnlyError();
  }
};

/** A conta com a permissão gravada (nome e e-mail, para o registro de quando ela é excluída), ou null. */
export const findContentGrantAccount = async (userId: number): Promise<{ name: string | null; email: string } | null> =>
  (
    await prisma.revalleContentGrant.findUnique({
      where: { userId },
      select: { user: { select: { name: true, email: true } } },
    })
  )?.user ?? null;
