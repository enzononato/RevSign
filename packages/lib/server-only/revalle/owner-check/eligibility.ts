import { Role } from '@prisma/client';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { normalizeEmail } from '../../../revalle/email-domain';
import { OWNER_FLAG_ERRORS } from '../../../revalle/owner-check';
import { signupIdentityExemptEmail } from '../signup/identity';
import { isPatrimonioServiceEmail } from '../unit-choice/gate';

export type OwnerFlagBlock = (typeof OWNER_FLAG_ERRORS)[keyof typeof OWNER_FLAG_ERRORS];

/**
 * REVALLE (v.53): por que esta conta não pode ser marcada em "E-mail mudou de dono" (null: pode). Uma regra só para o
 * servidor (`flagOwnerChange`) e para a tela Pessoas, que esconde o botão quando a marca seria recusada (conta de fora,
 * administrador do sistema, e-mail isento da verificação, conta de serviço do Patrimônio).
 */
export const ownerFlagBlock = ({ email, roles }: { email: string; roles: Role[] }): OwnerFlagBlock | null => {
  const normalized = normalizeEmail(email);

  if (!isRevalleCompanyEmail(normalized, getAllowedSignupDomains())) {
    return OWNER_FLAG_ERRORS.NOT_COMPANY;
  }

  if (roles.includes(Role.ADMIN) || normalized === signupIdentityExemptEmail()) {
    return OWNER_FLAG_ERRORS.ADMIN;
  }

  if (isPatrimonioServiceEmail(normalized)) {
    return OWNER_FLAG_ERRORS.SERVICE;
  }

  return null;
};
