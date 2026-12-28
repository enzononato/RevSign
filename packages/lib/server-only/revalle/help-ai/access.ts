import { prisma } from '@documenso/prisma';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';
import { HELP_AI_REVOKE_REASON, revokeUserHelpAiConnections } from './connections';

// REVALLE (v.67): quem liga o Claude ou o ChatGPT à Ajuda. O administrador ativo sempre; os outros pelo perfil "Usar a IA
// de ajuda" (Pessoas → Editar), desligado por padrão. Lido do banco a cada chamada, sem cache.

export type HelpAiAccess = { allowed: boolean; isAdmin: boolean };

export const getHelpAiAccess = async (userId: number): Promise<HelpAiAccess> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      roles: true,
      disabled: true,
      revalleHelpAiUser: { select: { userId: true } },
      revalleOwnerCheck: { select: { userId: true } },
    },
  });

  // "E-mail mudou de dono" pendente: a conta ainda não é de quem está usando.
  if (!user || user.disabled || user.revalleOwnerCheck) {
    return { allowed: false, isAdmin: false };
  }

  const admin = isAdmin(user);

  return { allowed: admin || user.revalleHelpAiUser !== null, isAdmin: admin };
};

/** O admin liga ou desliga o perfil. Desligar corta as ligações na hora. Idempotente. */
export const setHelpAiUser = async ({
  userId,
  enabled,
  adminId,
}: {
  userId: number;
  enabled: boolean;
  adminId: number;
}): Promise<void> => {
  const actor = await prisma.user.findUnique({ where: { id: adminId }, select: { roles: true, disabled: true } });

  if (!actor || actor.disabled || !isAdmin(actor)) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: 'Só o administrador pode fazer isso.',
      userMessage: 'Só o administrador pode fazer isso.',
      statusCode: 403,
    });
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.', statusCode: 404 });
  }

  if (enabled) {
    await prisma.revalleHelpAiUser.createMany({ data: [{ userId, addedById: adminId }], skipDuplicates: true });

    return;
  }

  await prisma.revalleHelpAiUser.deleteMany({ where: { userId } });

  if (!(await getHelpAiAccess(userId)).allowed) {
    await revokeUserHelpAiConnections(prisma, userId, HELP_AI_REVOKE_REASON.ACCESS);
  }
};
