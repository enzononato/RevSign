import { prisma } from '@documenso/prisma';

import { normalizeEmail } from '../../../revalle/email-domain';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';

/**
 * REVALLE (v.52): o e-mail é de uma conta marcada em "E-mail mudou de dono"? O portão não reconhece esse e-mail pelo
 * cadastro do RH enquanto isso. Fica separado de `owner-check.ts` para o portão não importar o resto (sem ciclo).
 */
export const isOwnerCheckPendingForEmail = async (email: string): Promise<boolean> =>
  (await prisma.revalleOwnerCheck.count({
    where: { user: { email: insensitiveEquals(normalizeEmail(email)) } },
  })) > 0;
