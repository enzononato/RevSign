import { prisma } from '@documenso/prisma';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';

// REVALLE (v.57): quem usa a aba Formulários. O admin do sistema vê e edita todos; quem tem o perfil "Criador de
// formulários" cria e vê só os dele; os outros não veem a aba (403). Lido do banco a cada pedido, sem cache: quem sai do
// perfil perde a aba na hora.

export type RevalleFormsActor = { userId: number; isAdmin: boolean; isCreator: boolean };

export const getFormsActor = async (userId: number): Promise<RevalleFormsActor> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { roles: true, disabled: true, revalleFormCreator: { select: { userId: true } } },
  });

  if (!user || user.disabled) {
    return { userId, isAdmin: false, isCreator: false };
  }

  return { userId, isAdmin: isAdmin(user), isCreator: user.revalleFormCreator !== null };
};

export const canUseForms = async (userId: number): Promise<boolean> => {
  const actor = await getFormsActor(userId);

  return actor.isAdmin || actor.isCreator;
};

const forbidden = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: 'Só quem cria formulários ou o administrador usa esta página.',
    userMessage: 'Só quem cria formulários ou o administrador usa esta página.',
    statusCode: 403,
  });

export const assertCanUseForms = async (userId: number): Promise<RevalleFormsActor> => {
  const actor = await getFormsActor(userId);

  if (!actor.isAdmin && !actor.isCreator) {
    throw forbidden();
  }

  return actor;
};

export const formNotFound = () =>
  new AppError(AppErrorCode.NOT_FOUND, {
    message: 'Formulário não encontrado.',
    userMessage: 'Formulário não encontrado.',
    statusCode: 404,
  });

/**
 * O formulário, se a pessoa pode abri-lo: o admin abre todos; o criador, só os que ele criou (e só enquanto tem o
 * perfil). Formulário de outra pessoa responde como inexistente (404), sem dizer que existe.
 */
export const assertFormAccess = async (userId: number, formId: string) => {
  const actor = await assertCanUseForms(userId);

  const form = formId.length <= 64 ? await prisma.revalleForm.findUnique({ where: { id: formId } }) : null;

  if (!form || (!actor.isAdmin && form.createdById !== userId)) {
    throw formNotFound();
  }

  return { actor, form };
};

/** O admin marca ou desmarca o perfil. Idempotente. */
export const setFormCreator = async ({
  userId,
  isCreator,
  adminId,
}: {
  userId: number;
  isCreator: boolean;
  adminId: number;
}): Promise<void> => {
  const admin = await getFormsActor(adminId);

  if (!admin.isAdmin) {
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

  if (isCreator) {
    await prisma.revalleFormCreator.createMany({ data: [{ userId, addedById: adminId }], skipDuplicates: true });

    return;
  }

  await prisma.revalleFormCreator.deleteMany({ where: { userId } });
};
