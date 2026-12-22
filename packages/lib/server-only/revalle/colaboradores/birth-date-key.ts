import { timingSafeEqual } from 'node:crypto';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { normalizeCpf } from '../../../revalle/cpf';
import type { Colaborador } from './map-row';

/**
 * REVALLE (v.55): a cópia do Sólides não guarda a data de nascimento, só esta chave: HMAC-SHA256 de CPF + data
 * (aaaa-mm-dd) com a chave de criptografia do app. Sem a chave não dá para descobrir a data, nem testando as datas
 * possíveis; o CPF entra junto para duas pessoas com o mesmo aniversário não terem a mesma chave.
 */
export const hrBirthDateKey = (cpf: string, isoDate: string, key: string): string =>
  bytesToHex(hmac(sha256, key, `revalle-hr-birth|v1|${normalizeCpf(cpf)}|${isoDate}`));

export const getHrBirthDateSecret = (): string | null => DOCUMENSO_ENCRYPTION_KEY || null;

/**
 * A data digitada (aaaa-mm-dd) confere com a do RH? Na cópia do Sólides compara a chave; na base antiga (Postgres),
 * a data em texto, como antes.
 */
export const colaboradorBirthDateMatches = (colaborador: Colaborador, isoDate: string): boolean => {
  if (!isoDate) {
    return false;
  }

  if (colaborador.birthDateKey === undefined) {
    return colaborador.dataNascimento === isoDate;
  }

  const secret = getHrBirthDateSecret();

  if (!colaborador.birthDateKey || !secret) {
    return false;
  }

  const expected = Buffer.from(hrBirthDateKey(colaborador.cpf, isoDate, secret), 'hex');
  const stored = Buffer.from(colaborador.birthDateKey, 'hex');

  return expected.length === stored.length && timingSafeEqual(expected, stored);
};
