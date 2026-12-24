import { describe, expect, it } from 'vitest';

import {
  canSeeFullPixKey,
  formatPixKey,
  maskPixKey,
  PIX_KEY_INVALID_MESSAGE,
  PIX_KEY_REQUIRED_MESSAGE,
  parsePixKey,
  pixKeyForViewer,
} from './pix-key';

// 529.982.247-25 é um CPF válido e também um celular com DDD 52; 111.444.777-35 é CPF válido e não é celular.
const AMBIGUOUS_CPF = '52998224725';
const CPF = '11144477735';
const CNPJ = '11222333000181';

describe('parsePixKey: tipo e normalização', () => {
  it('CPF com ou sem pontuação vira só os números', () => {
    expect(parsePixKey('111.444.777-35')).toEqual({ ok: true, type: 'CPF', value: CPF, canBePhone: false });
    expect(parsePixKey(` ${CPF} `)).toEqual({ ok: true, type: 'CPF', value: CPF, canBePhone: false });
  });

  it('CNPJ com ou sem pontuação vira só os números', () => {
    expect(parsePixKey('11.222.333/0001-81')).toMatchObject({ ok: true, type: 'CNPJ', value: CNPJ });
    expect(parsePixKey(CNPJ)).toMatchObject({ ok: true, type: 'CNPJ', value: CNPJ });
  });

  it('e-mail vai em minúsculas', () => {
    expect(parsePixKey('Financeiro@Fornecedor.COM.br')).toEqual({
      ok: true,
      type: 'EMAIL',
      value: 'financeiro@fornecedor.com.br',
      canBePhone: false,
    });
  });

  it('telefone com DDD, com ou sem o 55, vira +55DDNNNNNNNNN', () => {
    expect(parsePixKey('(74) 99123-4567')).toMatchObject({ ok: true, type: 'PHONE', value: '+5574991234567' });
    expect(parsePixKey('+55 74 99123-4567')).toMatchObject({ ok: true, type: 'PHONE', value: '+5574991234567' });
    expect(parsePixKey('5574991234567')).toMatchObject({ ok: true, type: 'PHONE', value: '+5574991234567' });
    expect(parsePixKey('(87) 3861-1234')).toMatchObject({ ok: true, type: 'PHONE', value: '+558738611234' });
  });

  it('chave aleatória (EVP) vai em minúsculas, com os hífens', () => {
    expect(parsePixKey('123E4567-E89B-12D3-A456-426614174000')).toMatchObject({
      ok: true,
      type: 'EVP',
      value: '123e4567-e89b-12d3-a456-426614174000',
    });
    expect(parsePixKey('123e4567e89b12d3a456426614174000')).toMatchObject({
      type: 'EVP',
      value: '123e4567-e89b-12d3-a456-426614174000',
    });
  });

  it('11 números que são CPF e celular: CPF, avisando que pode ser telefone; com a preferência, telefone', () => {
    expect(parsePixKey(AMBIGUOUS_CPF)).toEqual({ ok: true, type: 'CPF', value: AMBIGUOUS_CPF, canBePhone: true });
    expect(parsePixKey(AMBIGUOUS_CPF, 'PHONE')).toEqual({
      ok: true,
      type: 'PHONE',
      value: '+5552998224725',
      canBePhone: true,
    });
    // Escrito como telefone, é telefone.
    expect(parsePixKey('(52) 99822-4725')).toMatchObject({ type: 'PHONE', canBePhone: false });
  });
});

describe('parsePixKey: recusa', () => {
  it('vazio pede a chave', () => {
    expect(parsePixKey('')).toEqual({ ok: false, message: PIX_KEY_REQUIRED_MESSAGE });
    expect(parsePixKey('   ')).toEqual({ ok: false, message: PIX_KEY_REQUIRED_MESSAGE });
    expect(parsePixKey(null)).toEqual({ ok: false, message: PIX_KEY_REQUIRED_MESSAGE });
  });

  it('CPF e CNPJ com dígito errado dizem qual é', () => {
    expect(parsePixKey('111.444.777-36')).toEqual({ ok: false, message: expect.stringContaining('CPF inválido') });
    expect(parsePixKey('11.222.333/0001-82')).toEqual({ ok: false, message: expect.stringContaining('CNPJ inválido') });
  });

  it('e-mail malformado, longo demais, texto solto e número curto não passam', () => {
    for (const raw of [
      'fulano@',
      'a b@x.com',
      `${'a'.repeat(70)}@exemplo.com`,
      'chave do fornecedor',
      '12345',
      '+1 202 555 0100',
    ]) {
      expect(parsePixKey(raw), raw).toEqual({ ok: false, message: expect.any(String) });
    }

    expect(parsePixKey('chave do fornecedor')).toEqual({ ok: false, message: PIX_KEY_INVALID_MESSAGE });
  });

  it('texto acima do limite não é lido', () => {
    expect(parsePixKey(`${'1'.repeat(101)}`)).toEqual({ ok: false, message: PIX_KEY_INVALID_MESSAGE });
  });
});

describe('formatPixKey e maskPixKey', () => {
  it('formata com a pontuação de costume', () => {
    expect(formatPixKey('CPF', CPF)).toBe('111.444.777-35');
    expect(formatPixKey('CNPJ', CNPJ)).toBe('11.222.333/0001-81');
    expect(formatPixKey('PHONE', '+5574991234567')).toBe('+55 (74) 99123-4567');
    expect(formatPixKey('EMAIL', 'a@b.com')).toBe('a@b.com');
  });

  it('mascara sem deixar copiar a chave', () => {
    expect(maskPixKey('CPF', CPF)).toBe('***.444.777-**');
    expect(maskPixKey('CNPJ', CNPJ)).toBe('11.***.***/****-81');
    expect(maskPixKey('EMAIL', 'financeiro@fornecedor.com')).toBe('fi***@fornecedor.com');
    expect(maskPixKey('PHONE', '+5574991234567')).toBe('+55 (74) *****-4567');
    expect(maskPixKey('PHONE', '+558738611234')).toBe('+55 (87) ****-1234');
    expect(maskPixKey('EVP', '123e4567-e89b-12d3-a456-426614174000')).toBe('123e…4000');
  });
});

describe('v.62: quem vê a chave inteira', () => {
  it('só o admin, o Financeiro da revenda da nota e quem envia o rascunho', () => {
    const none = { isAdmin: false, isFinanceInNoteScope: false, isSenderDraft: false };

    expect(canSeeFullPixKey(none)).toBe(false);
    expect(canSeeFullPixKey({ ...none, isAdmin: true })).toBe(true);
    expect(canSeeFullPixKey({ ...none, isFinanceInNoteScope: true })).toBe(true);
    expect(canSeeFullPixKey({ ...none, isSenderDraft: true })).toBe(true);
  });

  it('pixKeyForViewer: inteira com pontuação, ou mascarada', () => {
    expect(pixKeyForViewer('CNPJ', '11222333000181', true)).toBe('11.222.333/0001-81');
    expect(pixKeyForViewer('CNPJ', '11222333000181', false)).toBe('11.***.***/****-81');
  });
});
