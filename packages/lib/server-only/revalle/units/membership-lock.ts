import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';

export const REVALLE_UNIT_MEMBERSHIP_ADMIN_ONLY_MESSAGE =
  'Nas unidades, só o administrador do sistema muda membros, papéis e grupos. Fale com o TI.';

/** O que a rota do upstream recebe para achar a organização: o time, a organização, o grupo do time ou o da organização. */
export type UnitMembershipTarget =
  | { teamId: number }
  | { organisationId: string }
  | { teamGroupId: string }
  | { organisationGroupId: string };

const unitWhere = (target: UnitMembershipTarget): Prisma.RevalleUnitWhereInput => {
  if ('teamId' in target) {
    return { organisation: { teams: { some: { id: target.teamId } } } };
  }

  if ('organisationId' in target) {
    return { organisationId: target.organisationId };
  }

  if ('teamGroupId' in target) {
    return { organisation: { teams: { some: { teamGroups: { some: { id: target.teamGroupId } } } } } };
  }

  return { organisation: { groups: { some: { id: target.organisationGroupId } } } };
};

/**
 * REVALLE (v.27): na unidade, o papel no time decide o que a pessoa vê (Gerente vê o time todo). Por isso, numa
 * organização de unidade (`RevalleUnit`), só o admin do sistema põe ou tira gente, muda papel ou mexe em grupo pelas
 * rotas de configurações do upstream (o caminho normal é Admin → Pessoas). Fora das unidades, segue o upstream. O papel
 * vem do banco a cada chamada (a sessão pode ser anterior à promoção ou ao rebaixamento). Alvo que não existe passa: a
 * rota do upstream responde como sempre.
 */
export const assertUnitMembershipByAdmin = async ({
  userId,
  target,
}: {
  userId: number;
  target: UnitMembershipTarget;
}): Promise<void> => {
  const unit = await prisma.revalleUnit.findFirst({ where: unitWhere(target), select: { organisationId: true } });

  if (!unit) {
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (user && isAdmin(user)) {
    return;
  }

  throw new AppError(AppErrorCode.FORBIDDEN, {
    message: REVALLE_UNIT_MEMBERSHIP_ADMIN_ONLY_MESSAGE,
    userMessage: REVALLE_UNIT_MEMBERSHIP_ADMIN_ONLY_MESSAGE,
    statusCode: 403,
  });
};
