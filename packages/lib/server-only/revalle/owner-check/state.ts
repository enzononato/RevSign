import { prisma } from '@documenso/prisma';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

import { DocumentStatus, type Prisma, SigningStatus } from '@prisma/client';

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

/** A marca da conta do e-mail (null: não está marcada). */
const ownerCheckFor = async (email: string, db: Prisma.TransactionClient = prisma) =>
  await db.revalleOwnerCheck.findFirst({
    where: { user: { email: insensitiveEquals(normalizeEmail(email)) } },
    select: { previousCpfKeys: true, expectedCpfKey: true },
  });

/**
 * O que a marca diz deste CPF. PREVIOUS: usava o e-mail antes. v.73, quando o admin indicou de quem a conta passa a ser:
 * EXPECTED é essa pessoa (o e-mail antigo dela deixa de ser conflito) e OTHER é qualquer outra. NONE: nada a dizer.
 */
export type OwnerCpfVerdict = 'NONE' | 'PREVIOUS' | 'EXPECTED' | 'OTHER';

export const ownerCpfVerdict = (
  check: { previousCpfKeys: string[]; expectedCpfKey: string | null } | null,
  cpf: string,
): OwnerCpfVerdict => {
  if (!check) {
    return 'NONE';
  }

  const key = ownerCpfKey(cpf);

  if (check.expectedCpfKey) {
    return check.expectedCpfKey === key ? 'EXPECTED' : 'OTHER';
  }

  return check.previousCpfKeys.includes(key) ? 'PREVIOUS' : 'NONE';
};

export const getOwnerCpfVerdict = async (
  email: string,
  cpf: string,
  db?: Prisma.TransactionClient,
): Promise<OwnerCpfVerdict> => ownerCpfVerdict(await ownerCheckFor(email, db), cpf);

/**
 * v.73: o vínculo da pessoa indicada sai do e-mail antigo e vem para este, e os documentos deste e-mail que tinham sido
 * bloqueados por conflito de CPF voltam a abrir (os bloqueios por erro de digitação ou de código continuam).
 */
export const moveLinkToExpectedOwner = async (tx: Prisma.TransactionClient, email: string, cpf: string) => {
  await tx.revalleEmailLink.deleteMany({
    where: {
      OR: [
        { cpf, email: { not: email } },
        { email, cpf: { not: cpf } },
      ],
    },
  });

  await tx.revalleRecipientGate.updateMany({
    where: {
      lockReason: 'CPF_CONFLICT',
      lockedAt: { not: null },
      recipient: {
        email: insensitiveEquals(email),
        signingStatus: SigningStatus.NOT_SIGNED,
        envelope: { status: DocumentStatus.PENDING },
      },
    },
    data: { lockedAt: null, lockReason: null, conflictCpf: null, identityStatus: 'PENDING', pendingCpf: null },
  });
};
