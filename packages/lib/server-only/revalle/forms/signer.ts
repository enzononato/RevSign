import { prisma } from '@documenso/prisma';

import { isFormSignerSyntheticEmail } from '../../../revalle/forms/signer-email';

// REVALLE (v.57/v.58): quem assina o termo de um formulário. Módulo leve (só banco), usado pelo portão, pela regra de
// conta e pela conclusão.

/** O CPF da resposta quando o destinatário assina um termo de formulário; null nos outros documentos. */
export const findFormSignerCpf = async (recipientId: number): Promise<string | null> => {
  const response = await prisma.revalleFormResponse.findUnique({ where: { recipientId }, select: { cpf: true } });

  return response?.cpf ?? null;
};

/**
 * Termo de formulário sem e-mail da empresa: o destinatário é sintético (não recebe e-mail), a pessoa foi conferida por
 * CPF e data de nascimento na mesma visita e conclui sem o código por e-mail.
 */
export const isFormSignerWithoutMailbox = async (recipient: { id: number; email: string }): Promise<boolean> =>
  isFormSignerSyntheticEmail(recipient.email) && (await findFormSignerCpf(recipient.id)) !== null;
