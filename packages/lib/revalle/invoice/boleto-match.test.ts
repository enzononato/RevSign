import { describe, expect, it } from 'vitest';

import type { BoletoData } from './boleto';
import {
  boletoAmountMatchFor,
  boletoAmountMatchMessage,
  boletoWarningMessage,
  checkBoleto,
  issuerCnpjFromAccessKey,
  matchBoletoAmount,
} from './boleto-match';

const today = '2026-11-16';

const boleto = (overrides: Partial<BoletoData> = {}): BoletoData => ({
  beneficiaryName: null,
  beneficiaryCnpj: null,
  amountCents: 150000,
  dueDate: '2026-12-01',
  digitableLine: null,
  ...overrides,
});

const nf = (totalAmountCents: number | null, issuerCnpj: string | null = null, supplierName: string | null = null) => ({
  totalAmountCents,
  issuerCnpj,
  supplierName,
});

describe('checkBoleto: valor', () => {
  it('igual a uma nota ou à soma das notas não avisa', () => {
    expect(checkBoleto({ boleto: boleto(), otherBoletoAmounts: [], invoices: [nf(90000), nf(150000)], today })).toEqual(
      [],
    );
    expect(checkBoleto({ boleto: boleto(), otherBoletoAmounts: [], invoices: [nf(100000), nf(50000)], today })).toEqual(
      [],
    );
  });

  it('parcelas que somam a nota não avisam', () => {
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 100000 }),
        otherBoletoAmounts: [100000, 100000],
        invoices: [nf(300000)],
        today,
      }),
    ).toEqual([]);
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 100000 }),
        otherBoletoAmounts: [100000],
        invoices: [nf(100000), nf(100000)],
        today,
      }),
    ).toEqual([]);
  });

  it('valor que não bate com nada avisa, com o valor do boleto', () => {
    expect(
      checkBoleto({ boleto: boleto({ amountCents: 149900 }), otherBoletoAmounts: [], invoices: [nf(150000)], today }),
    ).toEqual([{ code: 'AMOUNT_MISMATCH', amountCents: 149900 }]);
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 100000 }),
        otherBoletoAmounts: [90000],
        invoices: [nf(300000)],
        today,
      }),
    ).toEqual([{ code: 'AMOUNT_MISMATCH', amountCents: 100000 }]);
  });

  it('sem valor numa nota nem no boleto, não avisa do valor', () => {
    expect(
      checkBoleto({ boleto: boleto({ amountCents: 1 }), otherBoletoAmounts: [], invoices: [nf(null)], today }),
    ).toEqual([]);
    expect(
      checkBoleto({ boleto: boleto({ amountCents: null }), otherBoletoAmounts: [], invoices: [nf(150000)], today }),
    ).toEqual([]);
  });
});

const amounts = (
  netAmountCents: number | null,
  payableAmountCents: number | null,
  grossAmountCents: number | null = null,
) => ({ netAmountCents, payableAmountCents, grossAmountCents });

describe('matchBoletoAmount (v.61): líquido, total e bruto', () => {
  it('imposto retido: o boleto do líquido bate com o líquido, não avisa divergência', () => {
    // NFS-e de R$ 1.000,00 com ISS retido de R$ 50,00 (o total lido é o bruto): o boleto cobra R$ 950,00.
    expect(matchBoletoAmount(95000, [], [amounts(95000, 100000, 100000)])).toEqual({ kind: 'NET', via: 'NOTE' });
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 95000 }),
        otherBoletoAmounts: [],
        invoices: [{ ...nf(95000), grossAmountCents: 100000, netAmountCents: 95000, payableAmountCents: 100000 }],
        today,
      }),
    ).toEqual([]);
  });

  it('o líquido vem antes: se o boleto é igual ao líquido e ao total, é o líquido', () => {
    expect(matchBoletoAmount(95000, [], [amounts(95000, 95000)])).toEqual({ kind: 'NET', via: 'NOTE' });
  });

  it('sem retenção, bate com o total; boleto do bruto também bate (diz qual)', () => {
    expect(matchBoletoAmount(100000, [], [amounts(null, 100000)])).toEqual({ kind: 'PAYABLE', via: 'NOTE' });
    expect(matchBoletoAmount(100000, [], [amounts(95000, 98000, 100000)])).toEqual({ kind: 'GROSS', via: 'NOTE' });
  });

  it('soma das notas e parcelas, por tipo de valor', () => {
    expect(matchBoletoAmount(150000, [], [amounts(100000, 110000), amounts(50000, 55000)])).toEqual({
      kind: 'NET',
      via: 'SUM',
    });
    expect(matchBoletoAmount(47500, [47500], [amounts(95000, 100000)])).toEqual({ kind: 'NET', via: 'INSTALLMENTS' });
    // Uma nota com líquido e outra só com o total: a soma dos "valores da nota".
    expect(matchBoletoAmount(155000, [], [amounts(95000, 100000), amounts(null, 60000)])).toEqual({
      kind: 'DISPLAY',
      via: 'SUM',
    });
  });

  it('nenhum valor da nota bate: nulo, e o checkBoleto avisa', () => {
    expect(matchBoletoAmount(99999, [], [amounts(95000, 100000, 100000)])).toBeNull();
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 99999 }),
        otherBoletoAmounts: [],
        invoices: [{ ...nf(95000), grossAmountCents: 100000, netAmountCents: 95000, payableAmountCents: 100000 }],
        today,
      }),
    ).toEqual([{ code: 'AMOUNT_MISMATCH', amountCents: 99999 }]);
  });

  it('boletoAmountMatchFor: sem valor no boleto ou nas notas, não confere; nota de antes da v.61 vale pelo total', () => {
    expect(
      boletoAmountMatchFor({ boleto: boleto({ amountCents: null }), otherBoletoAmounts: [], invoices: [nf(1)] }),
    ).toEqual({ checked: false, match: null });
    expect(boletoAmountMatchFor({ boleto: boleto(), otherBoletoAmounts: [], invoices: [nf(null)] })).toEqual({
      checked: false,
      match: null,
    });
    expect(boletoAmountMatchFor({ boleto: boleto(), otherBoletoAmounts: [], invoices: [nf(150000)] })).toEqual({
      checked: true,
      match: { kind: 'PAYABLE', via: 'NOTE' },
    });
  });

  it('a mensagem diz com qual valor bateu', () => {
    expect(boletoAmountMatchMessage({ kind: 'NET', via: 'NOTE' })).toBe(
      'O valor do boleto bate com o valor líquido da nota.',
    );
    expect(boletoAmountMatchMessage({ kind: 'PAYABLE', via: 'SUM' })).toBe(
      'O valor do boleto bate com a soma dos valores totais das notas.',
    );
    expect(boletoAmountMatchMessage({ kind: 'GROSS', via: 'INSTALLMENTS' })).toBe(
      'Os boletos do envio, somados, batem com o valor bruto da nota.',
    );
  });
});

describe('checkBoleto: beneficiário', () => {
  it('compara a raiz do CNPJ (a filial é o mesmo emitente)', () => {
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryCnpj: '12345678000276' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, '12345678000195')],
        today,
      }),
    ).toEqual([]);
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryCnpj: '98765432000198' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, '12345678000195')],
        today,
      }),
    ).toEqual([{ code: 'BENEFICIARY_MISMATCH' }]);
  });

  it('sem CNPJ, compara o nome sem acento, caixa nem pontuação', () => {
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryName: 'ACME COMERCIO LTDA' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, null, 'Acme Comércio Ltda.')],
        today,
      }),
    ).toEqual([]);
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryName: 'ACME COMERCIO LTDA' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, null, 'Beta Distribuidora')],
        today,
      }),
    ).toEqual([{ code: 'BENEFICIARY_MISMATCH' }]);
  });

  it('basta bater com uma das notas; sem dado dos dois lados, não avisa', () => {
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryCnpj: '98765432000198' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, '12345678000195'), nf(10000, '98765432000198')],
        today,
      }),
    ).toEqual([]);
    expect(
      checkBoleto({
        boleto: boleto({ beneficiaryCnpj: '98765432000198' }),
        otherBoletoAmounts: [],
        invoices: [nf(150000, null, 'Acme')],
        today,
      }),
    ).toEqual([]);
  });
});

describe('checkBoleto: vencimento', () => {
  it('vencido só antes de hoje', () => {
    expect(
      checkBoleto({ boleto: boleto({ dueDate: '2026-11-15' }), otherBoletoAmounts: [], invoices: [nf(150000)], today }),
    ).toEqual([{ code: 'OVERDUE', dueDate: '2026-11-15' }]);
    expect(
      checkBoleto({ boleto: boleto({ dueDate: '2026-11-16' }), otherBoletoAmounts: [], invoices: [nf(150000)], today }),
    ).toEqual([]);
  });
});

it('as mensagens dos avisos', () => {
  expect(boletoWarningMessage({ code: 'AMOUNT_MISMATCH', amountCents: 149900 })).toBe(
    'O valor do boleto (R$ 1.499,00) não bate com nenhuma nota do envio.',
  );
  expect(boletoWarningMessage({ code: 'BENEFICIARY_MISMATCH' })).toBe(
    'O beneficiário do boleto é diferente do emitente das notas.',
  );
  expect(boletoWarningMessage({ code: 'OVERDUE', dueDate: '2026-11-15' })).toBe('Boleto vencido em 15/11/2026.');
});

it('o CNPJ do emitente vem da chave de acesso', () => {
  expect(issuerCnpjFromAccessKey('29241012345678000195550010000123451123456784')).toBe('12345678000195');
  expect(issuerCnpjFromAccessKey('2924101234')).toBeNull();
});

describe('v.62: boleto do bruto em nota com retenção de impostos', () => {
  // NFS-e de R$ 1.000,00 com R$ 50,00 retidos: o líquido é R$ 950,00, o bruto e o total são R$ 1.000,00.
  const withheld = { ...nf(95000), grossAmountCents: 100000, netAmountCents: 95000, payableAmountCents: 100000 };

  it('bateu só com o bruto (ou o total): avisa, com o líquido', () => {
    const warnings = checkBoleto({
      boleto: boleto({ amountCents: 100000 }),
      otherBoletoAmounts: [],
      invoices: [withheld],
      today,
    });

    expect(warnings).toEqual([{ code: 'GROSS_WITH_WITHHOLDING', netAmountCents: 95000 }]);
    expect(boletoWarningMessage(warnings[0])).toBe(
      'O boleto cobra o valor bruto; a nota tem retenção de impostos (líquido R$ 950,00).',
    );

    // Sem o total, o boleto bate com o bruto: o mesmo aviso.
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 100000 }),
        otherBoletoAmounts: [],
        invoices: [{ ...withheld, payableAmountCents: null }],
        today,
      }),
    ).toEqual([{ code: 'GROSS_WITH_WITHHOLDING', netAmountCents: 95000 }]);
  });

  it('bateu com o líquido, ou a nota não tem líquido menor: não avisa', () => {
    const check = (amountCents: number, invoice: typeof withheld) =>
      checkBoleto({ boleto: boleto({ amountCents }), otherBoletoAmounts: [], invoices: [invoice], today });

    expect(check(95000, withheld)).toEqual([]);
    // Sem retenção (o líquido igual ao bruto) e sem líquido lido: o bruto é o valor certo.
    expect(check(100000, { ...withheld, netAmountCents: 100000 })).toEqual([]);
    expect(check(100000, { ...withheld, netAmountCents: null })).toEqual([]);
    // Nota lida antes da v.61 (só o total): nada a comparar.
    expect(
      check(100000, { ...nf(100000), grossAmountCents: null, netAmountCents: null, payableAmountCents: null }),
    ).toEqual([]);
  });

  it('parcelas e soma das notas: o líquido somado das notas que entraram na conta', () => {
    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 50000 }),
        otherBoletoAmounts: [50000],
        invoices: [withheld],
        today,
      }),
    ).toEqual([{ code: 'GROSS_WITH_WITHHOLDING', netAmountCents: 95000 }]);

    const other = { ...nf(30000), grossAmountCents: 30000, netAmountCents: 30000, payableAmountCents: 30000 };

    expect(
      checkBoleto({
        boleto: boleto({ amountCents: 130000 }),
        otherBoletoAmounts: [],
        invoices: [withheld, other],
        today,
      }),
    ).toEqual([{ code: 'GROSS_WITH_WITHHOLDING', netAmountCents: 125000 }]);
  });

  it('valor que não bate com nada continua só com a divergência', () => {
    expect(
      checkBoleto({ boleto: boleto({ amountCents: 12345 }), otherBoletoAmounts: [], invoices: [withheld], today }),
    ).toEqual([{ code: 'AMOUNT_MISMATCH', amountCents: 12345 }]);
  });
});
