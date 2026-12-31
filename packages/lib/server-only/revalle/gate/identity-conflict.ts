import type { Prisma } from '@prisma/client';

import { normalizeEmail } from '../../../revalle/email-domain';

type LinkReader = { revalleEmailLink: Pick<Prisma.TransactionClient['revalleEmailLink'], 'findMany'> };

export type IdentityConflict = {
  /** O outro e-mail da pessoa, ou null quando este e-mail é que já está ligado a outro CPF. */
  otherEmail: string | null;
};

/**
 * REVALLE (v.73): o CPF já conferido (com a data de nascimento) pode ficar com este e-mail? Uma regra só para o
 * cadastro, a assinatura e "Confirme seus dados". Conflito quando:
 * - o e-mail já está ligado a outro CPF;
 * - o CPF já está ligado a outro e-mail (na assinatura, com `allowHrEmail`, não conta se o RH diz que este e-mail é
 *   mesmo da pessoa: ela assina, sem mudar o vínculo);
 * - o RH traz outro e-mail para a pessoa, a não ser que esse outro e-mail já esteja ligado a outra pessoa (aí a ficha é
 *   que está velha).
 */
export const findIdentityConflict = async (
  db: LinkReader,
  {
    cpf,
    email,
    hrEmail,
    allowHrEmail = false,
  }: { cpf: string; email: string; hrEmail: string | null; allowHrEmail?: boolean },
): Promise<IdentityConflict | null> => {
  const base = hrEmail?.trim() ? normalizeEmail(hrEmail) : null;
  const links = await db.revalleEmailLink.findMany({
    where: { OR: [{ cpf }, { email: { in: base ? [email, base] : [email] } }] },
    select: { email: true, cpf: true },
  });

  const own = links.find((link) => link.email === email);

  // Este par já está ligado: nada a conferir, mesmo que a ficha do RH tenha outro e-mail.
  if (own) {
    return own.cpf === cpf ? null : { otherEmail: null };
  }

  const elsewhere = links.find((link) => link.cpf === cpf && link.email !== email);

  if (elsewhere && !(allowHrEmail && base === email)) {
    return { otherEmail: elsewhere.email };
  }

  const isHrEmailTaken = links.some((link) => link.email === base && link.cpf !== cpf);

  return base && base !== email && !isHrEmailTaken ? { otherEmail: base } : null;
};
