import { prisma } from '@documenso/prisma';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { normalizeCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';

/**
 * REVALLE (v.52): o que o portão de assinatura precisa saber da marca "E-mail mudou de dono". Fica separado de
 * `owner-check.ts` para o portão não importar o resto (sem ciclo).
 */

/** HMAC do CPF com a chave do app: guarda quem usava o e-mail sem guardar o CPF. */
export const ownerCpfKey = (cpf: string): string => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('Missing DOCUMENSO_ENCRYPTION_KEY');
  }

  return bytesToHex(hmac(sha256, DOCUMENSO_ENCRYPTION_KEY, `revalle-owner-cpf|v1|${normalizeCpf(cpf)}`));
};

/** As chaves de quem usava o e-mail, se a conta do e-mail está marcada; senão null. */
const previousOwnerKeysFor = async (email: string): Promise<string[] | null> => {
  const check = await prisma.revalleOwnerCheck.findFirst({
    where: { user: { email: insensitiveEquals(normalizeEmail(email)) } },
    select: { previousCpfKeys: true },
  });

  return check ? check.previousCpfKeys : null;
};

/** O e-mail é de uma conta marcada? O portão não reconhece esse e-mail pelo cadastro do RH enquanto isso. */
export const isOwnerCheckPendingForEmail = async (email: string): Promise<boolean> =>
  (await previousOwnerKeysFor(email)) !== null;

/** O CPF é de quem usava o e-mail antes da marca (a conta ainda não confirmou)? O portão recusa. */
export const isPreviousOwnerCpf = async (email: string, cpf: string): Promise<boolean> => {
  const keys = await previousOwnerKeysFor(email);

  return keys !== null && keys.includes(ownerCpfKey(cpf));
};
