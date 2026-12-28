import { describe, expect, it } from 'vitest';

import {
  isStrongPixHolder,
  needsPixHolderCheck,
  pixHolderCode,
  pixHolderMessage,
  shouldStoreSupplierPixKey,
  supplierCnpjOf,
  supplierPixKeyHint,
} from './pix-holder';
import { maskPixKey } from './pix-key';

// v.65: o titular da chave PIX comparado com o fornecedor da nota (o emitente na chave de acesso). Dados fictícios.
const SUPPLIER = '11222333000181';
const SAME_ROOT_BRANCH = '11222333000262';
const OTHER_COMPANY = '44555666000181';
const CPF = '52998224725';

// Chave de acesso de NF-e (44 dígitos) com o emitente na posição 7 a 20.
const ACCESS_KEY = '29241011222333000181550010000123451123456783';
const PERSON_ACCESS_KEY = '29241000052998224725550010000123451123456785';

const note = (overrides: Partial<Parameters<typeof needsPixHolderCheck>[0]> = {}) => ({
  paymentMethod: 'PIX' as string | null,
  pixKey: OTHER_COMPANY as string | null,
  pixKeyType: 'CNPJ' as const,
  pixHolderCheckedKey: null as string | null,
  accessKeys: [ACCESS_KEY],
  ...overrides,
});

describe('supplierCnpjOf: o CNPJ do fornecedor lido da nota', () => {
  it('sai da chave de acesso; nota de pessoa física ou sem chave fica sem CNPJ', () => {
    expect(supplierCnpjOf([ACCESS_KEY])).toBe(SUPPLIER);
    expect(supplierCnpjOf([PERSON_ACCESS_KEY])).toBeNull();
    expect(supplierCnpjOf([])).toBeNull();
    expect(supplierCnpjOf(['123'])).toBeNull();
  });
});

describe('pixHolderCode: os quatro casos do Trello (checklist 9)', () => {
  it('CNPJ igual, mesma raiz (filial), outro CNPJ, CPF numa nota de empresa', () => {
    const code = (pixKeyType: 'CNPJ' | 'CPF', pixKey: string) =>
      pixHolderCode({ pixKeyType, pixKey, supplierCnpj: SUPPLIER });

    expect(code('CNPJ', SUPPLIER)).toBe('SAME_CNPJ');
    expect(code('CNPJ', SAME_ROOT_BRANCH)).toBe('SAME_ROOT');
    expect(code('CNPJ', OTHER_COMPANY)).toBe('OTHER_CNPJ');
    expect(code('CPF', CPF)).toBe('PERSON_KEY');
  });

  it('e-mail, telefone e aleatória não dá para conferir; sem CNPJ do fornecedor, só o aviso neutro', () => {
    expect(pixHolderCode({ pixKeyType: 'EMAIL', pixKey: 'a@b.com', supplierCnpj: SUPPLIER })).toBe('UNVERIFIABLE');
    expect(pixHolderCode({ pixKeyType: 'PHONE', pixKey: '+5571999998888', supplierCnpj: SUPPLIER })).toBe(
      'UNVERIFIABLE',
    );
    expect(pixHolderCode({ pixKeyType: 'CNPJ', pixKey: OTHER_COMPANY, supplierCnpj: null })).toBe('NO_SUPPLIER_CNPJ');
    expect(pixHolderCode({ pixKeyType: 'CPF', pixKey: CPF, supplierCnpj: null })).toBe('NO_SUPPLIER_CNPJ');
  });

  it('só outro CNPJ (fora da raiz) e CPF são fortes', () => {
    expect(isStrongPixHolder('OTHER_CNPJ')).toBe(true);
    expect(isStrongPixHolder('PERSON_KEY')).toBe(true);
    expect(isStrongPixHolder('SAME_ROOT')).toBe(false);
    expect(isStrongPixHolder('UNVERIFIABLE')).toBe(false);
    expect(isStrongPixHolder('NO_SUPPLIER_CNPJ')).toBe(false);
  });
});

describe('needsPixHolderCheck: a aprovação pede "Conferi o titular da chave PIX"', () => {
  it('pede no alerta forte sem conferência desta chave; não pede na filial, no boleto nem sem CNPJ do fornecedor', () => {
    expect(needsPixHolderCheck(note())).toBe(true);
    expect(needsPixHolderCheck(note({ pixKeyType: 'CPF', pixKey: CPF } as never))).toBe(true);
    expect(needsPixHolderCheck(note({ pixKey: SAME_ROOT_BRANCH }))).toBe(false);
    expect(needsPixHolderCheck(note({ paymentMethod: 'BOLETO' }))).toBe(false);
    expect(needsPixHolderCheck(note({ accessKeys: [] }))).toBe(false);
  });

  it('a conferência vale só para a chave conferida: trocar a chave pede de novo', () => {
    expect(needsPixHolderCheck(note({ pixHolderCheckedKey: OTHER_COMPANY }))).toBe(false);
    expect(needsPixHolderCheck(note({ pixHolderCheckedKey: '99888777000100' }))).toBe(true);
  });
});

describe('shouldStoreSupplierPixKey: a chave guardada do fornecedor (só na aprovação)', () => {
  it('guarda a chave sem alerta forte, ou a forte já conferida; nunca sem CNPJ do fornecedor nem sem PIX', () => {
    expect(shouldStoreSupplierPixKey(note({ pixKey: SUPPLIER }))).toBe(true);
    expect(shouldStoreSupplierPixKey(note({ pixKey: SAME_ROOT_BRANCH }))).toBe(true);
    expect(shouldStoreSupplierPixKey(note())).toBe(false);
    expect(shouldStoreSupplierPixKey(note({ pixHolderCheckedKey: OTHER_COMPANY }))).toBe(true);
    expect(shouldStoreSupplierPixKey(note({ pixKey: SUPPLIER, accessKeys: [] }))).toBe(false);
    expect(shouldStoreSupplierPixKey(note({ paymentMethod: 'BOLETO', pixKey: null }))).toBe(false);
  });
});

describe('a frase do alerta não mostra mais da chave do que a pessoa pode ver', () => {
  it('com a chave mascarada, o CNPJ da chave sai mascarado', () => {
    const masked = maskPixKey('CNPJ', OTHER_COMPANY);
    const message = pixHolderMessage({
      code: 'OTHER_CNPJ',
      pixKeyType: 'CNPJ',
      keyLabel: masked,
      supplier: 'Distribuidora Ficticia (11.222.333/0001-81)',
    });

    expect(message).toBe(
      'A chave PIX é de outro CNPJ (44.***.***/****-81) e a nota é do fornecedor Distribuidora Ficticia (11.222.333/0001-81).',
    );
    expect(message).not.toContain('555.666');
  });

  it('o resumo da chave guardada tem o tipo e só os 4 últimos', () => {
    expect(supplierPixKeyHint('CNPJ', OTHER_COMPANY)).toBe('CNPJ ••••0181');
    expect(supplierPixKeyHint('EVP', '123e4567-e89b-12d3-a456-426614174000')).toBe('Chave aleatória ••••4000');
    expect(supplierPixKeyHint('EMAIL', 'financeiro@fornecedor.com')).toBe('E-mail fi***@fornecedor.com');
  });
});
