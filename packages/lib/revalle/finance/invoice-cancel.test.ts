import { describe, expect, it } from 'vitest';

import {
  CANCEL_ALREADY_CANCELLED_MESSAGE,
  CANCEL_NOT_SENT_MESSAGE,
  CANCEL_SUPERSEDED_MESSAGE,
  invoiceCancelBlocker,
  isInvoiceCancellable,
  toInvoiceCancelled,
} from './invoice-cancel';

describe('invoiceCancelBlocker', () => {
  it('cancela a nota enviada e viva, antes ou depois da aprovação, pendente ou selada', () => {
    for (const financeStatus of ['PENDING_APPROVAL', 'APPROVED', 'LEGACY'] as const) {
      for (const envelopeStatus of ['PENDING', 'COMPLETED']) {
        expect(invoiceCancelBlocker({ financeStatus, envelopeStatus })).toBeNull();
      }
    }
  });

  it('já cancelada e substituída têm a mensagem delas, qualquer que seja o envio', () => {
    expect(invoiceCancelBlocker({ financeStatus: 'CANCELLED', envelopeStatus: 'COMPLETED' })).toBe(
      CANCEL_ALREADY_CANCELLED_MESSAGE,
    );
    expect(invoiceCancelBlocker({ financeStatus: 'SUPERSEDED', envelopeStatus: 'PENDING' })).toBe(
      CANCEL_SUPERSEDED_MESSAGE,
    );
  });

  it('rascunho, recusada, cancelada pelo upstream ou sem estado no Financeiro: "Só dá para cancelar nota enviada."', () => {
    expect(invoiceCancelBlocker({ financeStatus: 'APPROVED', envelopeStatus: 'DRAFT' })).toBe(CANCEL_NOT_SENT_MESSAGE);
    expect(invoiceCancelBlocker({ financeStatus: 'PENDING_APPROVAL', envelopeStatus: 'REJECTED' })).toBe(
      CANCEL_NOT_SENT_MESSAGE,
    );
    expect(invoiceCancelBlocker({ financeStatus: 'PENDING_APPROVAL', envelopeStatus: 'CANCELLED' })).toBe(
      CANCEL_NOT_SENT_MESSAGE,
    );
    expect(invoiceCancelBlocker({ financeStatus: null, envelopeStatus: 'PENDING' })).toBe(CANCEL_NOT_SENT_MESSAGE);
  });

  it('a nota excluída pelo remetente não mostra o botão', () => {
    expect(isInvoiceCancellable({ financeStatus: 'APPROVED', envelopeStatus: 'COMPLETED', isDeleted: false })).toBe(
      true,
    );
    expect(isInvoiceCancellable({ financeStatus: 'APPROVED', envelopeStatus: 'COMPLETED', isDeleted: true })).toBe(
      false,
    );
  });
});

describe('toInvoiceCancelled', () => {
  const at = new Date('2026-12-12T13:05:00.000Z');

  it('a marca só existe na nota cancelada pelo Financeiro', () => {
    expect(
      toInvoiceCancelled({
        financeStatus: 'CANCELLED',
        cancelledAt: at,
        cancelledByName: 'Ana',
        cancelReason: 'Nota de teste enviada por engano',
        cancelledAfterApproval: true,
      }),
    ).toEqual({ at, byName: 'Ana', reason: 'Nota de teste enviada por engano', afterApproval: true });

    expect(
      toInvoiceCancelled({
        financeStatus: 'APPROVED',
        cancelledAt: null,
        cancelledByName: null,
        cancelReason: null,
        cancelledAfterApproval: false,
      }),
    ).toBeNull();
  });
});
