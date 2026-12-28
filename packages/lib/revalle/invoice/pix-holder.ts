import { DateTime } from 'luxon';

import { REVALLE_TIME_ZONE } from '../date-format';
import { isValidCnpj } from './detect-invoice';
import { accessKeyCnpj, formatCnpj, isPersonIssuer } from './invoice-check';
import { maskPixKey, PIX_KEY_TYPE_LABELS, type PixKeyType } from './pix-key';

/**
 * v.65: quem é o titular da chave PIX da nota, comparado com o fornecedor (o emitente). Só dá para conferir chave de CNPJ
 * ou de CPF; e-mail, telefone e chave aleatória ficam como "não dá para conferir". Puro: a tela, a aprovação e a chave
 * guardada por fornecedor usam as mesmas regras.
 */
export const CNPJ_ROOT_LENGTH = 8;

export const PIX_HOLDER_CODES = [
  'SAME_CNPJ',
  'SAME_ROOT',
  'OTHER_CNPJ',
  'PERSON_KEY',
  'UNVERIFIABLE',
  'NO_SUPPLIER_CNPJ',
] as const;

export type PixHolderCode = (typeof PIX_HOLDER_CODES)[number];

/** `STRONG` pede "Conferi o titular" na aprovação; `LIGHT` é aviso leve; `INFO` é neutro; `OK` bate com o fornecedor. */
export type PixHolderLevel = 'OK' | 'LIGHT' | 'STRONG' | 'INFO';

export const PIX_HOLDER_LEVELS: Record<PixHolderCode, PixHolderLevel> = {
  SAME_CNPJ: 'OK',
  SAME_ROOT: 'LIGHT',
  OTHER_CNPJ: 'STRONG',
  PERSON_KEY: 'STRONG',
  UNVERIFIABLE: 'INFO',
  NO_SUPPLIER_CNPJ: 'INFO',
};

/** v.65 (texto da v.66, que vale também na troca da chave da nota aprovada). */
export const PIX_HOLDER_CHECK_REQUIRED_MESSAGE =
  'A chave PIX desta nota é de outro titular: marque "Conferi o titular da chave PIX" para continuar.';

/**
 * O CNPJ do fornecedor que o sistema já lê da nota: o emitente na chave de acesso (a do texto ou, sem ela, a que a IA
 * leu; é a primeira de `accessKeys`). A nota de pessoa física ("000" + CPF) e a chave sem CNPJ válido ficam sem CNPJ.
 */
export const supplierCnpjOf = (accessKeys: readonly string[]): string | null => {
  const cnpj = accessKeys[0] ? accessKeyCnpj(accessKeys[0]) : null;

  if (!cnpj || isPersonIssuer(cnpj) || !isValidCnpj(cnpj)) {
    return null;
  }

  return cnpj;
};

export const pixHolderCode = ({
  pixKeyType,
  pixKey,
  supplierCnpj,
}: {
  pixKeyType: PixKeyType;
  pixKey: string;
  supplierCnpj: string | null;
}): PixHolderCode => {
  if (pixKeyType !== 'CNPJ' && pixKeyType !== 'CPF') {
    return 'UNVERIFIABLE';
  }

  if (!supplierCnpj) {
    return 'NO_SUPPLIER_CNPJ';
  }

  if (pixKeyType === 'CPF') {
    return 'PERSON_KEY';
  }

  if (pixKey === supplierCnpj) {
    return 'SAME_CNPJ';
  }

  return pixKey.slice(0, CNPJ_ROOT_LENGTH) === supplierCnpj.slice(0, CNPJ_ROOT_LENGTH) ? 'SAME_ROOT' : 'OTHER_CNPJ';
};

export const isStrongPixHolder = (code: PixHolderCode | null): boolean =>
  code !== null && PIX_HOLDER_LEVELS[code] === 'STRONG';

/** A conferência gravada vale para a chave da nota agora (trocar a chave pede a conferência de novo). */
export const isPixHolderCheckCurrent = (file: { pixKey: string | null; pixHolderCheckedKey: string | null }) =>
  file.pixKey !== null && file.pixHolderCheckedKey === file.pixKey;

/**
 * A aprovação desta nota pede "Conferi o titular da chave PIX": PIX com alerta forte e sem conferência para esta chave.
 */
export const needsPixHolderCheck = (file: {
  paymentMethod: string | null;
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  pixHolderCheckedKey: string | null;
  accessKeys: readonly string[];
}): boolean => {
  if (file.paymentMethod !== 'PIX' || !file.pixKey || !file.pixKeyType) {
    return false;
  }

  const code = pixHolderCode({
    pixKeyType: file.pixKeyType,
    pixKey: file.pixKey,
    supplierCnpj: supplierCnpjOf(file.accessKeys),
  });

  return isStrongPixHolder(code) && !isPixHolderCheckCurrent(file);
};

/**
 * Guardar a chave como a do fornecedor (só na aprovação): PIX com chave, fornecedor com CNPJ, e o alerta não é forte ou o
 * Financeiro conferiu esta chave.
 */
export const shouldStoreSupplierPixKey = (file: {
  paymentMethod: string | null;
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  pixHolderCheckedKey: string | null;
  accessKeys: readonly string[];
}): boolean => {
  const supplierCnpj = supplierCnpjOf(file.accessKeys);

  if (file.paymentMethod !== 'PIX' || !file.pixKey || !file.pixKeyType || !supplierCnpj) {
    return false;
  }

  const code = pixHolderCode({ pixKeyType: file.pixKeyType, pixKey: file.pixKey, supplierCnpj });

  return !isStrongPixHolder(code) || isPixHolderCheckCurrent(file);
};

/** "Fornecedor X (12.345.678/0001-90)", o nome sozinho, o CNPJ sozinho, ou "da nota". */
export const supplierLabel = (supplierName: string | null, supplierCnpj: string | null): string => {
  const name = supplierName?.trim() || null;

  if (name && supplierCnpj) {
    return `${name} (${formatCnpj(supplierCnpj)})`;
  }

  return name ?? (supplierCnpj ? formatCnpj(supplierCnpj) : 'da nota');
};

/**
 * A frase do alerta. `keyLabel` é a chave como a pessoa pode vê-la (inteira ou mascarada, `pixKeyForViewer`): o alerta
 * nunca mostra mais da chave do que a própria chave na tela.
 */
export const pixHolderMessage = ({
  code,
  pixKeyType,
  keyLabel,
  supplier,
}: {
  code: PixHolderCode;
  pixKeyType: PixKeyType;
  keyLabel: string;
  supplier: string;
}): string => {
  switch (code) {
    case 'SAME_CNPJ':
      return 'A chave PIX é do mesmo CNPJ do fornecedor da nota.';
    case 'SAME_ROOT':
      return `Chave de outra filial do mesmo fornecedor (CNPJ ${keyLabel}).`;
    case 'OTHER_CNPJ':
      return `A chave PIX é de outro CNPJ (${keyLabel}) e a nota é do fornecedor ${supplier}.`;
    case 'PERSON_KEY':
      return `Chave de pessoa física (CPF ${keyLabel}) numa nota de empresa (fornecedor ${supplier}).`;
    case 'UNVERIFIABLE':
      return `O sistema não consegue conferir o titular desta chave (${PIX_KEY_TYPE_LABELS[pixKeyType].toLowerCase()}).`;
    case 'NO_SUPPLIER_CNPJ':
      return 'Fornecedor sem CNPJ lido; confira o titular da chave PIX.';
  }
};

/**
 * A chave guardada do fornecedor, para quem não pode vê-la: o tipo e os 4 últimos caracteres ("CNPJ ••••0181"). O e-mail
 * fica mascarado como na nota (os 4 últimos seriam o fim do domínio).
 */
export const supplierPixKeyHint = (type: PixKeyType, value: string): string => {
  if (type === 'EMAIL') {
    return `${PIX_KEY_TYPE_LABELS[type]} ${maskPixKey(type, value)}`;
  }

  const tail = type === 'EVP' ? value.slice(-4) : value.replace(/\D/g, '').slice(-4);

  return `${PIX_KEY_TYPE_LABELS[type]} ••••${tail}`;
};

/** "24/12" no fuso de Brasília. */
export const formatDayMonth = (date: Date | string): string =>
  (typeof date === 'string' ? DateTime.fromISO(date) : DateTime.fromJSDate(date))
    .setZone(REVALLE_TIME_ZONE)
    .toFormat('dd/MM');
