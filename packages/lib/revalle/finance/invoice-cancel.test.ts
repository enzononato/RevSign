import { describe, expect, it } from 'vitest';

import {
  CANCEL_ALREADY_CANCELLED_MESSAGE,
  CANCEL_NOT_SENT_MESSAGE,
  CANCEL_SUPERSEDED_MESSAGE,
  invoiceCancelBlocker,
  invoiceCancelledNoteLines,
  invoiceCancelledSubject,
  isInvoiceCancellable,
  shouldNotifyInvoiceOwner,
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

describe('e-mail do cancelamento para quem enviou (v.50)', () => {
  it('o assunto leva o título do documento', () => {
    expect(invoiceCancelledSubject('Compra de peças')).toBe('Nota cancelada pelo Financeiro: Compra de peças');
  });

  it('uma nota: só o nome do arquivo; várias: "Nota 2 de 3 · arquivo", na ordem das notas', () => {
    expect(invoiceCancelledNoteLines([{ title: 'nf.pdf', index: 1, total: 1 }])).toEqual(['nf.pdf']);
    expect(
      invoiceCancelledNoteLines([
        { title: 'nf-b.pdf', index: 2, total: 3 },
        { title: 'nf-a.pdf', index: 1, total: 3 },
        { title: 'nf-c.pdf', index: 3, total: 3 },
      ]),
    ).toEqual(['Nota 1 de 3 · nf-a.pdf', 'Nota 2 de 3 · nf-b.pdf', 'Nota 3 de 3 · nf-c.pdf']);
    expect(invoiceCancelledNoteLines([])).toEqual([]);
  });

  it('não avisa a conta desativada nem quem cancelou a própria nota', () => {
    expect(shouldNotifyInvoiceOwner({ ownerId: 1, ownerDisabled: false, cancelledById: 2 })).toBe(true);
    expect(shouldNotifyInvoiceOwner({ ownerId: 1, ownerDisabled: true, cancelledById: 2 })).toBe(false);
    expect(shouldNotifyInvoiceOwner({ ownerId: 1, ownerDisabled: false, cancelledById: 1 })).toBe(false);
  });
});
