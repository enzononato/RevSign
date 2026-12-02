import { prisma } from '@documenso/prisma';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { env } from '../../../utils/env';
import { revalleErrorCode } from '../error-code';
import { areStandardTeamsReady } from '../units/standard-team-names';

/**
 * A conta de serviço do Patrimônio (`NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL`), que envia os termos pelo espaço
 * pessoal dela. Nunca entra em unidade (como em Pessoas e no "Organizar pelo RH").
 */
export const isPatrimonioServiceEmail = (email: string): boolean => {
  const serviceEmail = env('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL')?.trim().toLowerCase();

  return !!serviceEmail && email.trim().toLowerCase() === serviceEmail;
};

/**
 * REVALLE (v.32): depois que os times padrão existem em todas as unidades, a tela aparece para quem ainda não escolheu o
 * time padrão nela (`standardTeamChosenAt`), também para quem já tinha confirmado as unidades. Antes disso vale só a regra
 * da v.27 (sem `confirmedAt`): ninguém que já confirmou vê a tela de novo.
 *
 * REVALLE (v.27, Task 3): a conta ainda precisa passar pela tela "Suas unidades"? Só conta de e-mail da empresa sem a
 * escolha confirmada. A de fora da empresa nunca (só assina), nem a conta de serviço do Patrimônio. Sem unidade cadastrada (instalação sem a v.26) ou banco fora
 * do ar: não prende ninguém na tela.
 */
export const mustConfirmUnitChoice = async ({ userId, email }: { userId: number; email: string }) => {
  if (!isRevalleCompanyEmail(email, getAllowedSignupDomains()) || isPatrimonioServiceEmail(email)) {
    return false;
  }

  try {
    const choice = await prisma.revalleUnitChoice.findUnique({
      where: { userId },
      select: { confirmedAt: true, standardTeamChosenAt: true },
    });

    if (choice?.standardTeamChosenAt) {
      return false;
    }

    if (choice?.confirmedAt) {
      return await areStandardTeamsReady();
    }

    return (await prisma.revalleUnit.count()) > 0;
  } catch (error) {
    console.error(`[revalle] Suas unidades: escolha não lida (${revalleErrorCode(error)}).`);

    return false;
  }
};
