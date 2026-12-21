import { prisma } from '@documenso/prisma';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';
import { findUserStandardTeamIds } from '../collaborator-contract/tracking-access';

// REVALLE (v.51): quem vê a página "Termos de equipamento" (os termos do Patrimônio). O admin sempre; os outros, se
// estão num time padrão liberado pelo admin (mesma regra dos "Times que acompanham" dos Contratos, v.40: o nome do
// time, em qualquer unidade). A liberação é da página inteira e vale para os termos de todas as revendas.

export const PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE =
  'Só o administrador ou um time liberado pode ver os termos de equipamento.';

const ONLY_ADMIN_MESSAGE = 'Só o administrador escolhe os times que veem os termos de equipamento.';

const isUserAdmin = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  return user !== null && isAdmin(user);
};

/** Os times padrão liberados, na ordem da lista central. */
export const findPatrimonioViewerTeams = async (): Promise<{ id: string; name: string }[]> => {
  const rows = await prisma.revallePatrimonioViewerTeam.findMany({
    select: { standardTeam: { select: { id: true, name: true, position: true } } },
  });

  return rows
    .map((row) => row.standardTeam)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ id, name }) => ({ id, name }));
};

/** O item "Termos de equipamento" do menu e a página: o admin, ou quem está num time liberado. */
export const canViewPatrimonioTermos = async (userId: number): Promise<boolean> => {
  if (await isUserAdmin(userId)) {
    return true;
  }

  const standardTeamIds = await findUserStandardTeamIds(userId);

  if (standardTeamIds.length === 0) {
    return false;
  }

  const count = await prisma.revallePatrimonioViewerTeam.count({
    where: { standardTeamId: { in: standardTeamIds } },
  });

  return count > 0;
};

/** 403 para quem não é admin nem está num time liberado. */
export const assertCanViewPatrimonioTermos = async (userId: number): Promise<{ isAdmin: boolean }> => {
  if (await isUserAdmin(userId)) {
    return { isAdmin: true };
  }

  if (!(await canViewPatrimonioTermos(userId))) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE,
      userMessage: PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
  }

  return { isAdmin: false };
};

/** Troca a lista de times liberados (só o admin). Devolve a lista nova. */
export const setPatrimonioViewerTeams = async ({
  userId,
  standardTeamIds,
}: {
  userId: number;
  standardTeamIds: string[];
}): Promise<{ id: string; name: string }[]> => {
  if (!(await isUserAdmin(userId))) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: ONLY_ADMIN_MESSAGE,
      userMessage: ONLY_ADMIN_MESSAGE,
      statusCode: 403,
    });
  }

  const ids = [...new Set(standardTeamIds)];
  const found = await prisma.revalleStandardTeam.count({ where: { id: { in: ids } } });

  if (found !== ids.length) {
    const message = 'Escolha times da lista de times padrão.';

    throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
  }

  await prisma.$transaction([
    prisma.revallePatrimonioViewerTeam.deleteMany({ where: { standardTeamId: { notIn: ids } } }),
    prisma.revallePatrimonioViewerTeam.createMany({
      data: ids.map((standardTeamId) => ({ standardTeamId, grantedById: userId })),
      skipDuplicates: true,
    }),
  ]);

  return await findPatrimonioViewerTeams();
};
