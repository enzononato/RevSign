import { isValidCpf } from '../cpf';
import { isValidCnpj } from './detect-invoice';

/**
 * v.61: a chave PIX que quem envia a nota digita (forma de pagamento PIX). O tipo é detectado e a chave validada aqui, na
 * tela e no servidor, com a mesma função. A chave é gravada já normalizada: CPF e CNPJ só com os números, e-mail em
 * minúsculas, telefone `+55DDNNNNNNNNN` e a aleatória (EVP) em minúsculas, com os hífens.
 */
export const PIX_KEY_TYPES = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'] as const;

export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export const PIX_KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  CPF: 'CPF',
  CNPJ: 'CNPJ',
  EMAIL: 'E-mail',
  PHONE: 'Telefone',
  EVP: 'Chave aleatória',
};

/** O maior e-mail que o PIX aceita como chave (regra do Bacen). */
export const PIX_EMAIL_MAX_LENGTH = 77;

/** O que a tela e a rota aceitam digitado (com pontuação): bem mais que a maior chave normalizada. */
export const PIX_KEY_INPUT_MAX_LENGTH = 100;

export const PIX_KEY_REQUIRED_MESSAGE = 'Digite a chave PIX.';
export const PIX_KEY_INVALID_MESSAGE =
  'Chave PIX inválida. Use CPF, CNPJ, e-mail, telefone com DDD ou a chave aleatória.';
const PIX_CPF_INVALID_MESSAGE = 'CPF inválido: confira os números da chave PIX.';
const PIX_CNPJ_INVALID_MESSAGE = 'CNPJ inválido: confira os números da chave PIX.';

export type ParsedPixKey =
  | {
      ok: true;
      type: PixKeyType;
      value: string;
      /** 11 números que são um CPF válido e também um celular com DDD: a tela pergunta se é telefone. */
      canBePhone: boolean;
    }
  | { ok: false; message: string };

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const EVP_PATTERN = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/;
const NUMERIC_INPUT = /^[\d\s().+\-/]+$/;

/** DDD (dois números de 1 a 9) e o número: 9 dígitos começando por 9 (celular) ou 8 começando de 2 a 8 (fixo). */
const isNationalPhone = (digits: string) => /^[1-9]{2}(?:9\d{8}|[2-8]\d{7})$/.test(digits);

/** O telefone em `+55DDNNNNNNNNN`, ou nulo. Aceita com ou sem o 55 do país. */
const phoneOf = (digits: string, hasPlus: boolean): string | null => {
  if (hasPlus || ((digits.length === 12 || digits.length === 13) && digits.startsWith('55'))) {
    return digits.startsWith('55') && isNationalPhone(digits.slice(2)) ? `+${digits}` : null;
  }

  return isNationalPhone(digits) ? `+55${digits}` : null;
};

const formatEvp = (raw: string) => {
  const hex = raw.replace(/-/g, '');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * Detecta o tipo e valida a chave. `preferred = 'PHONE'` faz valer o telefone quando os 11 números também são um CPF
 * válido (é a única ambiguidade: um celular com DDD pode passar no dígito do CPF).
 */
export const parsePixKey = (raw: string | null | undefined, preferred?: PixKeyType | null): ParsedPixKey => {
  const text = (raw ?? '').trim();

  if (!text) {
    return { ok: false, message: PIX_KEY_REQUIRED_MESSAGE };
  }

  if (text.length > PIX_KEY_INPUT_MAX_LENGTH) {
    return { ok: false, message: PIX_KEY_INVALID_MESSAGE };
  }

  const lower = text.toLowerCase();

  if (lower.includes('@')) {
    return EMAIL_PATTERN.test(lower) && lower.length <= PIX_EMAIL_MAX_LENGTH
      ? { ok: true, type: 'EMAIL', value: lower, canBePhone: false }
      : { ok: false, message: PIX_KEY_INVALID_MESSAGE };
  }

  if (EVP_PATTERN.test(lower) && /[a-f]|-/.test(lower)) {
    return { ok: true, type: 'EVP', value: formatEvp(lower), canBePhone: false };
  }

  if (!NUMERIC_INPUT.test(text)) {
    return { ok: false, message: PIX_KEY_INVALID_MESSAGE };
  }

  const digits = text.replace(/\D/g, '');
  const hasPlus = text.startsWith('+');
  const phone = phoneOf(digits, hasPlus);

  if (!hasPlus && digits.length === 14 && !text.includes('(')) {
    return isValidCnpj(digits)
      ? { ok: true, type: 'CNPJ', value: digits, canBePhone: false }
      : { ok: false, message: PIX_CNPJ_INVALID_MESSAGE };
  }

  if (!hasPlus && digits.length === 11 && !text.includes('(') && isValidCpf(digits)) {
    if (preferred === 'PHONE' && phone) {
      return { ok: true, type: 'PHONE', value: phone, canBePhone: true };
    }

    return { ok: true, type: 'CPF', value: digits, canBePhone: phone !== null };
  }

  if (phone) {
    return { ok: true, type: 'PHONE', value: phone, canBePhone: false };
  }

  // 11 números com a pontuação de CPF (123.456.789-00) que não passam no dígito: o erro diz que é o CPF.
  if (digits.length === 11 && /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(text)) {
    return { ok: false, message: PIX_CPF_INVALID_MESSAGE };
  }

  return { ok: false, message: digits.length === 11 ? PIX_CPF_INVALID_MESSAGE : PIX_KEY_INVALID_MESSAGE };
};

const formatPhone = (value: string) => {
  const national = value.replace(/^\+55/, '');
  const ddd = national.slice(0, 2);
  const number = national.slice(2);
  const split = number.length - 4;

  return `+55 (${ddd}) ${number.slice(0, split)}-${number.slice(split)}`;
};

/** A chave inteira, com a pontuação de costume (para o Financeiro e o admin). */
export const formatPixKey = (type: PixKeyType, value: string): string => {
  switch (type) {
    case 'CPF':
      return value.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    case 'CNPJ':
      return value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    case 'PHONE':
      return formatPhone(value);
    default:
      return value;
  }
};

/**
 * A chave mascarada, para quem não é do Financeiro nem admin: dá para reconhecer a chave, não para copiá-la. CPF no
 * formato que o Bacen mostra (`***.456.789-**`).
 */
export const maskPixKey = (type: PixKeyType, value: string): string => {
  switch (type) {
    case 'CPF':
      return `***.${value.slice(3, 6)}.${value.slice(6, 9)}-**`;
    case 'CNPJ':
      return `${value.slice(0, 2)}.***.***/****-${value.slice(12)}`;
    case 'EMAIL': {
      const [local, domain] = value.split('@');

      return `${local.slice(0, 2)}***@${domain}`;
    }
    case 'PHONE': {
      const formatted = formatPhone(value);

      return formatted.replace(/\) \d+-/, (match) => `) ${'*'.repeat(match.length - 3)}-`);
    }
    case 'EVP':
      return `${value.slice(0, 4)}…${value.slice(-4)}`;
  }
};

export const isPixKeyType = (value: unknown): value is PixKeyType =>
  typeof value === 'string' && (PIX_KEY_TYPES as readonly string[]).includes(value);

/**
 * v.62: quem vê a chave PIX inteira. Só o admin, o Financeiro cujas revendas cobrem AQUELA nota e quem está enviando a
 * nota enquanto ela é rascunho (foi quem digitou). Os demais (a Contabilidade, quem assina, o remetente depois do envio,
 * o Financeiro de outra revenda) veem a chave mascarada.
 */
export const canSeeFullPixKey = ({
  isAdmin,
  isFinanceInNoteScope,
  isSenderDraft,
}: {
  isAdmin: boolean;
  isFinanceInNoteScope: boolean;
  isSenderDraft: boolean;
}): boolean => isAdmin || isFinanceInNoteScope || isSenderDraft;

/** v.62: a chave para quem vê: inteira (com a pontuação) ou mascarada. */
export const pixKeyForViewer = (type: PixKeyType, value: string, isFull: boolean): string =>
  isFull ? formatPixKey(type, value) : maskPixKey(type, value);
