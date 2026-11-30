import { prisma } from '@documenso/prisma';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { revalleErrorCode } from '../error-code';

/**
 * REVALLE (v.27, Task 3): a conta ainda precisa passar pela tela "Suas unidades"? Só conta de e-mail da empresa sem a
 * escolha confirmada. A de fora da empresa nunca (só assina). Sem unidade cadastrada (instalação sem a v.26) ou banco fora
 * do ar: não prende ninguém na tela.
 */
export const mustConfirmUnitChoice = async ({ userId, email }: { userId: number; email: string }) => {
  if (!isRevalleCompanyEmail(email, getAllowedSignupDomains())) {
    return false;
  }

  try {
    const choice = await prisma.revalleUnitChoice.findUnique({ where: { userId }, select: { confirmedAt: true } });

    if (choice?.confirmedAt) {
      return false;
    }

    return (await prisma.revalleUnit.count()) > 0;
  } catch (error) {
    console.error(`[revalle] Suas unidades: escolha não lida (${revalleErrorCode(error)}).`);

    return false;
  }
};
