import { describe, expect, it } from 'vitest';

import { boletoLineData } from './boleto';
import {
  BOLETO_FILE_REQUIRED_MESSAGE,
  DUE_DATE_REQUIRED_MESSAGE,
  dueDateTone,
  earliestDueDate,
  invoicePaymentProblem,
  invoicePaymentStates,
  isIsoDay,
  linkBoletosToInvoices,
  PAYMENT_METHOD_REQUIRED_MESSAGE,
  type PaymentFileRow,
} from './payment';

const pix = (pixKey: string | null) => ({ method: 'PIX' as const, pixKey, pixKeyType: null, dueDate: null });
const boleto = (dueDate: string | null) => ({ method: 'BOLETO' as const, pixKey: null, pixKeyType: null, dueDate });

describe('invoicePaymentProblem', () => {
  it('sem forma, pede a forma', () => {
    expect(
      invoicePaymentProblem(
        { method: null, pixKey: null, pixKeyType: null, dueDate: null },
        { hasBoletoFile: true, suggestedDueDate: null },
      ),
    ).toBe(PAYMENT_METHOD_REQUIRED_MESSAGE);
  });

  it('PIX precisa de chave válida e não pede boleto', () => {
    expect(invoicePaymentProblem(pix('111.444.777-35'), { hasBoletoFile: false, suggestedDueDate: null })).toBeNull();
    expect(invoicePaymentProblem(pix(''), { hasBoletoFile: false, suggestedDueDate: null })).toBe(
      'Digite a chave PIX.',
    );
    expect(invoicePaymentProblem(pix('111.444.777-36'), { hasBoletoFile: false, suggestedDueDate: null })).toMatch(
      /CPF inválido/,
    );
  });

  it('boleto precisa do arquivo do boleto no envio', () => {
    expect(invoicePaymentProblem(boleto('2027-01-10'), { hasBoletoFile: false, suggestedDueDate: null })).toBe(
      BOLETO_FILE_REQUIRED_MESSAGE,
    );
  });

  it('boleto precisa do vencimento: o digitado ou, sem ele, o lido do boleto', () => {
    expect(invoicePaymentProblem(boleto('2027-01-10'), { hasBoletoFile: true, suggestedDueDate: null })).toBeNull();
    expect(invoicePaymentProblem(boleto(null), { hasBoletoFile: true, suggestedDueDate: '2027-01-10' })).toBeNull();
    expect(invoicePaymentProblem(boleto(null), { hasBoletoFile: true, suggestedDueDate: null })).toBe(
      DUE_DATE_REQUIRED_MESSAGE,
    );
    expect(invoicePaymentProblem(boleto('2027-02-30'), { hasBoletoFile: true, suggestedDueDate: null })).toBe(
      DUE_DATE_REQUIRED_MESSAGE,
    );
  });
});

describe('vencimento', () => {
  it('isIsoDay só aceita dia que existe', () => {
    expect(isIsoDay('2027-01-10')).toBe(true);
    expect(isIsoDay('2027-02-29')).toBe(false);
    expect(isIsoDay('10/01/2027')).toBe(false);
    expect(isIsoDay(null)).toBe(false);
  });

  it('dueDateTone: vencido, vence em até 3 dias, depois', () => {
    const today = '2026-12-24';

    expect(dueDateTone('2026-12-23', today)).toBe('OVERDUE');
    expect(dueDateTone('2026-12-24', today)).toBe('SOON');
    expect(dueDateTone('2026-12-27', today)).toBe('SOON');
    expect(dueDateTone('2026-12-28', today)).toBe('LATER');
    expect(dueDateTone(null, today)).toBeNull();
  });

  it('earliestDueDate: o mais cedo dos boletos, ignorando os sem data', () => {
    expect(earliestDueDate(['2027-02-10', null, '2027-01-10'])).toBe('2027-01-10');
    expect(earliestDueDate([null])).toBeNull();
  });

  it('o vencimento sugerido sai do fator da linha digitável (antes e depois da troca de base de 22/02/2025)', () => {
    const ref = new Date('2026-11-16T12:00:00Z');

    expect(boletoLineData('34191.09123 34567.812341 56789.012301 1 16470000150000', ref)).toMatchObject({
      amountCents: 150000,
      dueDate: '2026-12-01',
    });
    expect(boletoLineData('34191.09123 34567.812341 56789.012301 6 99990000150000', ref)?.dueDate).toBe('2025-02-21');
    expect(boletoLineData('34191.09123 34567.812341 56789.012301 1 10000000150000', ref)?.dueDate).toBe('2025-02-22');
    expect(boletoLineData('linha que não é boleto', ref)).toBeNull();
  });
});

describe('linkBoletosToInvoices', () => {
  it('uma nota: todo boleto é dela', () => {
    const links = linkBoletosToInvoices(
      [{ id: 'nf1', method: 'BOLETO', amounts: [100000] }],
      [
        { id: 'b1', amountCents: 50000 },
        { id: 'b2', amountCents: null },
      ],
    );

    expect(links.get('nf1')).toEqual(['b1', 'b2']);
  });

  it('várias notas: pelo valor (líquido ou total) de cada uma; só as notas com a forma Boleto', () => {
    const links = linkBoletosToInvoices(
      [
        { id: 'nf1', method: 'BOLETO', amounts: [95000, 100000] },
        { id: 'nf2', method: 'BOLETO', amounts: [null, 30000] },
        { id: 'nf3', method: 'PIX', amounts: [95000] },
      ],
      [
        { id: 'b1', amountCents: 95000 },
        { id: 'b2', amountCents: 30000 },
      ],
    );

    expect(links.get('nf1')).toEqual(['b1']);
    expect(links.get('nf2')).toEqual(['b2']);
    expect(links.has('nf3')).toBe(false);
  });

  it('parcelas que somam uma nota são dela; boleto da soma paga todas; o que não casa fica sem nota', () => {
    const notes = [
      { id: 'nf1', method: 'BOLETO' as const, amounts: [90000] },
      { id: 'nf2', method: 'BOLETO' as const, amounts: [60000] },
    ];

    expect(
      linkBoletosToInvoices(notes, [
        { id: 'p1', amountCents: 30000 },
        { id: 'p2', amountCents: 60000 },
      ]).get('nf1'),
    ).toEqual([]);

    const installments = linkBoletosToInvoices(notes, [
      { id: 'p1', amountCents: 45000 },
      { id: 'p2', amountCents: 45000 },
    ]);

    expect(installments.get('nf1')).toEqual(['p1', 'p2']);

    const total = linkBoletosToInvoices(notes, [{ id: 'b', amountCents: 150000 }]);

    expect(total.get('nf1')).toEqual(['b']);
    expect(total.get('nf2')).toEqual(['b']);

    const none = linkBoletosToInvoices(notes, [{ id: 'x', amountCents: 1234 }]);

    expect([...none.values()].flat()).toEqual([]);
  });
});

describe('invoicePaymentStates', () => {
  const row = (overrides: Partial<PaymentFileRow>): PaymentFileRow => ({
    id: 'x',
    envelopeItemId: 'item-x',
    kind: 'NF',
    paymentMethod: null,
    pixKey: null,
    pixKeyType: null,
    paymentDueDate: null,
    paymentDueDateFromBoleto: false,
    totalAmountCents: null,
    grossAmountCents: null,
    netAmountCents: null,
    payableAmountCents: null,
    boletoData: null,
    ...overrides,
  });

  it('o vencimento sugerido vem do boleto ligado à nota; com ele, a nota com Boleto já pode sair', () => {
    const { notes, boletoNotes } = invoicePaymentStates([
      row({
        id: 'nf',
        envelopeItemId: 'item-nf',
        paymentMethod: 'BOLETO',
        totalAmountCents: 95000,
        netAmountCents: 95000,
      }),
      row({
        id: 'b',
        envelopeItemId: 'item-b',
        kind: 'BOLETO',
        boletoData: { amountCents: 95000, dueDate: '2027-01-10' },
      }),
    ]);

    expect(notes.get('nf')).toMatchObject({
      method: 'BOLETO',
      dueDate: null,
      suggestedDueDate: '2027-01-10',
      boletoItemIds: ['item-b'],
      problem: null,
    });
    expect(boletoNotes.get('b')).toEqual(['item-nf']);
  });

  it('sem forma, a nota não sai; PIX com chave gravada sai; o vencimento gravado volta como AAAA-MM-DD', () => {
    const { notes } = invoicePaymentStates([
      row({ id: 'a' }),
      row({ id: 'p', paymentMethod: 'PIX', pixKey: '11222333000181', pixKeyType: 'CNPJ' }),
      row({ id: 'd', paymentMethod: 'BOLETO', paymentDueDate: new Date('2027-02-01T00:00:00Z') }),
    ]);

    expect(notes.get('a')?.problem).toBe(PAYMENT_METHOD_REQUIRED_MESSAGE);
    expect(notes.get('p')?.problem).toBeNull();
    expect(notes.get('d')).toMatchObject({ dueDate: '2027-02-01', problem: BOLETO_FILE_REQUIRED_MESSAGE });
  });
});
