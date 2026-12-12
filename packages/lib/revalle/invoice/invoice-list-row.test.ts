import { describe, expect, it } from 'vitest';

import {
  type InvoiceListRowState,
  invoiceAiTitle,
  invoiceRowAction,
  isAwaitingFinance,
  signerFirstName,
} from './invoice-list-row';

const row = (overrides: Partial<InvoiceListRowState> = {}): InvoiceListRowState => ({
  status: 'PENDING',
  financeStatus: 'PENDING_APPROVAL',
  deleted: false,
  recipients: [
    { name: 'Marina Souza', email: 'marina@revalle.com.br', signingStatus: 'SIGNED' },
    { name: '', email: 'paulo.lima@revalle.com.br', signingStatus: 'NOT_SIGNED' },
  ],
  ...overrides,
});

const finance = { isFinance: true };
const none = { isFinance: false };

describe('invoiceRowAction', () => {
  it('gives Financeiro the approval; nobody else gets an action (v.41: no Contabilidade queue)', () => {
    expect(invoiceRowAction(row(), finance)).toEqual({ kind: 'approve' });
    expect(invoiceRowAction(row(), none)).toEqual({ kind: 'waiting', firstName: 'paulo.lima' });
  });

  it('an approved NF just waits for the signers, even for Financeiro', () => {
    expect(invoiceRowAction(row({ financeStatus: 'APPROVED' }), finance)).toEqual({
      kind: 'waiting',
      firstName: 'paulo.lima',
    });
  });

  it('never offers an action on a deleted, rejected or superseded NF', () => {
    expect(invoiceRowAction(row({ deleted: true }), finance).kind).toBe('waiting');
    expect(
      invoiceRowAction(
        row({
          status: 'REJECTED',
          financeStatus: 'APPROVED',
          recipients: [{ name: 'Ana', email: 'a@x', signingStatus: 'REJECTED' }],
        }),
        finance,
      ),
    ).toEqual({ kind: 'rejected' });
    expect(invoiceRowAction(row({ status: 'COMPLETED', financeStatus: 'SUPERSEDED' }), finance)).toEqual({
      kind: 'superseded',
    });
  });

  it('v.41: a note cancelled by Financeiro is "cancelled" even when sealed, and leaves the queue', () => {
    expect(invoiceRowAction(row({ status: 'CANCELLED', financeStatus: 'CANCELLED' }), finance)).toEqual({
      kind: 'cancelled',
    });
    expect(invoiceRowAction(row({ status: 'COMPLETED', financeStatus: 'CANCELLED' }), finance)).toEqual({
      kind: 'cancelled',
    });
    expect(isAwaitingFinance(row({ status: 'PENDING', financeStatus: 'CANCELLED' }))).toBe(false);
  });

  it('shows the first pending signer, by e-mail when there is no name', () => {
    expect(invoiceRowAction(row(), none)).toEqual({ kind: 'waiting', firstName: 'paulo.lima' });
  });

  it('only Financeiro sends the stuck new-version draft again', () => {
    const draft = row({ status: 'DRAFT', financeStatus: 'APPROVED' });

    expect(isAwaitingFinance(draft)).toBe(true);
    expect(invoiceRowAction(draft, finance)).toEqual({ kind: 'resend' });
    expect(invoiceRowAction(draft, none)).toEqual({ kind: 'draft' });
  });

  it('a completed approved NF is just completed', () => {
    expect(invoiceRowAction(row({ status: 'COMPLETED', financeStatus: 'APPROVED' }), finance)).toEqual({
      kind: 'completed',
    });
  });
});

describe('invoiceAiTitle', () => {
  it('builds the title from what the AI read, or gives up', () => {
    expect(invoiceAiTitle({ invoiceNumber: '55021', supplierName: 'Distribuidora Vale Gás' })).toBe(
      'NF 55021 · Distribuidora Vale Gás',
    );
    expect(invoiceAiTitle({ invoiceNumber: '7710', supplierName: null })).toBe('NF 7710');
    expect(invoiceAiTitle({ invoiceNumber: '  ', supplierName: null })).toBeNull();
    expect(invoiceAiTitle(null)).toBeNull();
  });
});

describe('signerFirstName', () => {
  it('uses the first word of the name', () => {
    expect(signerFirstName({ name: '  Marina  Souza', email: 'm@x' })).toBe('Marina');
  });
});
