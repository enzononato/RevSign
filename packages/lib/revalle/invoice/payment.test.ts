import { describe, expect, it } from 'vitest';

import { boletoLineData } from './boleto';
import {
  BOLETO_FILE_REQUIRED_MESSAGE,
  BOLETO_NOT_LINKED_MESSAGE,
  DUE_DATE_REQUIRED_MESSAGE,
  dueDateTone,
  earliestDueDate,
  invoicePaymentEditBlocker,
  invoicePaymentProblem,
  invoicePaymentStates,
  isInvoicePaymentRequiredForSend,
  isIsoDay,
  linkBoletosToInvoices,
  PAYMENT_EDIT_CANCELLED_MESSAGE,
  PAYMENT_EDIT_DELETED_MESSAGE,
  PAYMENT_EDIT_SUPERSEDED_MESSAGE,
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

  it('o boleto no mesmo PDF da nota vale como o arquivo do boleto; o vencimento continua exigido', () => {
    const inPdf = (dueDate: string | null) => ({ ...boleto(dueDate), boletoInInvoicePdf: true });

    expect(invoicePaymentProblem(inPdf('2027-01-10'), { hasBoletoFile: false, suggestedDueDate: null })).toBeNull();
    expect(invoicePaymentProblem(inPdf(null), { hasBoletoFile: false, suggestedDueDate: '2027-01-10' })).toBeNull();
    expect(invoicePaymentProblem(inPdf(null), { hasBoletoFile: false, suggestedDueDate: null })).toBe(
      DUE_DATE_REQUIRED_MESSAGE,
    );
    expect(
      invoicePaymentProblem(
        { ...boleto('2027-01-10'), boletoInInvoicePdf: false },
        { hasBoletoFile: false, suggestedDueDate: null },
      ),
    ).toBe(BOLETO_FILE_REQUIRED_MESSAGE);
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
    boletoInInvoicePdf: false,
    totalAmountCents: null,
    grossAmountCents: null,
    netAmountCents: null,
    payableAmountCents: null,
    boletoData: null,
    paysInvoiceItemId: null,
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

describe('boleto no PDF da nota (v.61)', () => {
  const row = (overrides: Partial<PaymentFileRow>): PaymentFileRow => ({
    id: 'nf',
    envelopeItemId: 'item-nf',
    kind: 'NF',
    paymentMethod: 'BOLETO',
    pixKey: null,
    pixKeyType: null,
    paymentDueDate: null,
    paymentDueDateFromBoleto: false,
    boletoInInvoicePdf: false,
    totalAmountCents: 95000,
    grossAmountCents: null,
    netAmountCents: null,
    payableAmountCents: 95000,
    boletoData: null,
    paysInvoiceItemId: null,
    ...overrides,
  });

  it('marcada, a nota sem arquivo de boleto sai com o vencimento da linha digitável do texto dela', () => {
    const { notes } = invoicePaymentStates([
      row({ boletoInInvoicePdf: true, boletoData: { amountCents: 95000, dueDate: '2027-01-10' } }),
    ]);

    expect(notes.get('nf')).toMatchObject({
      suggestedDueDate: '2027-01-10',
      boletoInInvoicePdf: true,
      hasBoletoFile: false,
      problem: null,
    });
  });

  it('marcada sem linha digitável no texto: a pessoa digita o vencimento', () => {
    const { notes } = invoicePaymentStates([row({ boletoInInvoicePdf: true })]);

    expect(notes.get('nf')).toMatchObject({ suggestedDueDate: null, problem: DUE_DATE_REQUIRED_MESSAGE });

    const typed = invoicePaymentStates([
      row({ boletoInInvoicePdf: true, paymentDueDate: new Date('2027-03-05T00:00:00Z') }),
    ]).notes.get('nf');

    expect(typed).toMatchObject({ dueDate: '2027-03-05', problem: null });
  });

  it('sem a marca, a linha digitável do texto da nota não vale (e falta o arquivo do boleto)', () => {
    const { notes } = invoicePaymentStates([row({ boletoData: { amountCents: 95000, dueDate: '2027-01-10' } })]);

    expect(notes.get('nf')).toMatchObject({ suggestedDueDate: null, problem: BOLETO_FILE_REQUIRED_MESSAGE });
  });

  it('o boleto à parte ligado à nota vence o do texto da nota', () => {
    const { notes } = invoicePaymentStates([
      row({ boletoInInvoicePdf: true, boletoData: { amountCents: 95000, dueDate: '2027-01-10' } }),
      row({
        id: 'b',
        envelopeItemId: 'item-b',
        kind: 'BOLETO',
        paymentMethod: null,
        boletoData: { amountCents: 95000, dueDate: '2027-01-20' },
      }),
    ]);

    expect(notes.get('nf')).toMatchObject({ suggestedDueDate: '2027-01-20', hasBoletoFile: true });
  });
});

describe('isInvoicePaymentRequiredForSend (v.61)', () => {
  it('só o envio pela tela exige a forma; a API pública não', () => {
    expect(isInvoicePaymentRequiredForSend({ source: 'app', auth: 'session' })).toBe(true);
    expect(isInvoicePaymentRequiredForSend({ source: 'apiV2', auth: 'api' })).toBe(false);
    expect(isInvoicePaymentRequiredForSend({ source: 'apiV1', auth: 'api' })).toBe(false);
    expect(isInvoicePaymentRequiredForSend({ source: 'app', auth: 'api' })).toBe(false);
    expect(isInvoicePaymentRequiredForSend({ source: 'app', auth: null })).toBe(false);
  });

  it('v.62: vale a forma de entrar, não o caminho: a sessão pelo /api/v2 também exige', () => {
    expect(isInvoicePaymentRequiredForSend({ source: 'apiV2', auth: 'session' })).toBe(true);
    expect(isInvoicePaymentRequiredForSend({ source: 'apiV1', auth: 'session' })).toBe(true);
    expect(isInvoicePaymentRequiredForSend({ source: 'apiV2', auth: 'api' })).toBe(false);
  });
});

describe('invoicePaymentEditBlocker (v.61)', () => {
  it('o Financeiro muda a forma da nota enviada, salvo cancelada, substituída ou excluída', () => {
    for (const status of ['PENDING_APPROVAL', 'APPROVED', 'LEGACY', null]) {
      expect(invoicePaymentEditBlocker({ envelopeFinanceStatus: status, isDeleted: false })).toBeNull();
    }

    expect(invoicePaymentEditBlocker({ envelopeFinanceStatus: 'CANCELLED', isDeleted: false })).toBe(
      PAYMENT_EDIT_CANCELLED_MESSAGE,
    );
    expect(invoicePaymentEditBlocker({ envelopeFinanceStatus: 'SUPERSEDED', isDeleted: false })).toBe(
      PAYMENT_EDIT_SUPERSEDED_MESSAGE,
    );
    expect(invoicePaymentEditBlocker({ envelopeFinanceStatus: 'APPROVED', isDeleted: true })).toBe(
      PAYMENT_EDIT_DELETED_MESSAGE,
    );
  });
});

describe('v.62: o boleto é de cada nota', () => {
  const row = (overrides: Partial<PaymentFileRow>): PaymentFileRow => ({
    id: 'x',
    envelopeItemId: 'item-x',
    kind: 'NF',
    paymentMethod: 'BOLETO',
    pixKey: null,
    pixKeyType: null,
    paymentDueDate: new Date('2027-01-10T00:00:00Z'),
    paymentDueDateFromBoleto: false,
    boletoInInvoicePdf: false,
    totalAmountCents: null,
    grossAmountCents: null,
    netAmountCents: null,
    payableAmountCents: null,
    boletoData: null,
    paysInvoiceItemId: null,
    ...overrides,
  });
  const nf1 = row({ id: 'nf1', envelopeItemId: 'item-nf1', payableAmountCents: 150000, totalAmountCents: 150000 });
  const nf2 = row({ id: 'nf2', envelopeItemId: 'item-nf2', payableAmountCents: 90000, totalAmountCents: 90000 });
  const boletoOf = (amountCents: number, overrides: Partial<PaymentFileRow> = {}) =>
    row({
      id: 'b',
      envelopeItemId: 'item-b',
      kind: 'BOLETO',
      paymentMethod: null,
      paymentDueDate: null,
      boletoData: { amountCents, dueDate: '2027-01-20' },
      ...overrides,
    });

  it('o boleto do valor de uma nota não serve para a outra', () => {
    const { notes } = invoicePaymentStates([nf1, nf2, boletoOf(150000)]);

    expect(notes.get('nf1')).toMatchObject({ boletoItemIds: ['item-b'], problem: null });
    expect(notes.get('nf2')).toMatchObject({
      boletoItemIds: [],
      hasBoletoFile: true,
      problem: BOLETO_FILE_REQUIRED_MESSAGE,
    });
  });

  it('o boleto que não casou com nenhuma nota: as duas pedem, e a mensagem manda escolher', () => {
    const { notes, boletoNotes } = invoicePaymentStates([nf1, nf2, boletoOf(12345)]);

    expect(notes.get('nf1')?.problem).toBe(BOLETO_NOT_LINKED_MESSAGE);
    expect(notes.get('nf2')?.problem).toBe(BOLETO_NOT_LINKED_MESSAGE);
    expect(boletoNotes.get('b')).toEqual([]);
    expect(BOLETO_NOT_LINKED_MESSAGE).toContain('Anexe o boleto desta nota ou marque que ele está no PDF da nota');
  });

  it('quem envia escolhe a nota do boleto: vale antes do valor; a outra nota pode marcar o boleto no PDF', () => {
    const picked = boletoOf(150000, { paysInvoiceItemId: 'item-nf2' });
    const { notes, boletoNotes } = invoicePaymentStates([nf1, { ...nf2, boletoInInvoicePdf: false }, picked]);

    expect(notes.get('nf2')).toMatchObject({
      boletoItemIds: ['item-b'],
      pickedBoletoItemIds: ['item-b'],
      suggestedDueDate: '2027-01-20',
      problem: null,
    });
    expect(notes.get('nf1')).toMatchObject({ pickedBoletoItemIds: [], problem: BOLETO_FILE_REQUIRED_MESSAGE });
    expect(boletoNotes.get('b')).toEqual(['item-nf2']);

    const inPdf = invoicePaymentStates([{ ...nf1, boletoInInvoicePdf: true }, nf2, picked]).notes;

    expect(inPdf.get('nf1')?.problem).toBeNull();
  });

  it('escolha para uma nota que não está no envio é ignorada (o valor decide)', () => {
    const { notes } = invoicePaymentStates([nf1, nf2, boletoOf(90000, { paysInvoiceItemId: 'item-sumiu' })]);

    expect(notes.get('nf2')).toMatchObject({ boletoItemIds: ['item-b'], pickedBoletoItemIds: [], problem: null });
  });

  it('linkBoletosToInvoices: a escolha liga mesmo a nota PIX e sai do casamento pelo valor', () => {
    const links = linkBoletosToInvoices(
      [
        { id: 'nf1', method: 'BOLETO', amounts: [95000] },
        { id: 'nf2', method: 'PIX', amounts: [30000] },
      ],
      [
        { id: 'b1', amountCents: 95000, pickedInvoiceId: 'nf2' },
        { id: 'b2', amountCents: 95000 },
      ],
    );

    expect(links.get('nf2')).toEqual(['b1']);
    expect(links.get('nf1')).toEqual(['b2']);
  });
});
