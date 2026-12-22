import { prisma } from '@documenso/prisma';

import { normalizeEmail } from '../../../revalle/email-domain';

/**
 * REVALLE (v.52): o e-mail é de uma conta marcada em "E-mail mudou de dono"? O portão não reconhece esse e-mail pelo
 * cadastro do RH enquanto isso. Fica separado de `owner-check.ts` para o portão não importar o resto (sem ciclo).
 */
export const isOwnerCheckPendingForEmail = async (email: string): Promise<boolean> =>
  (await prisma.revalleOwnerCheck.count({
    where: { user: { email: { equals: normalizeEmail(email), mode: 'insensitive' } } },
  })) > 0;
