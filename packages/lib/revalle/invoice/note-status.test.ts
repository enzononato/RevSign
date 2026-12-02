import { describe, expect, it } from 'vitest';

import { invoiceNoteStatus, shortNoteTitles } from './note-status';

const base = {
  financeStatus: 'PENDING_APPROVAL' as const,
  envelopeStatus: 'PENDING',
  isDeleted: false,
  accountingState: 'WAITING' as const,
  checkMark: 'OK' as const,
};

describe('estado da nota no seletor (v.31)', () => {
  it('o alerta da conferência não esconde quem falta', () => {
    expect(invoiceNoteStatus({ ...base, checkMark: 'RECEITA_PROBLEM' })).toEqual({
      stage: 'AWAITING_FINANCE',
      alert: 'CHECK_PROBLEM',
    });
    expect(
      invoiceNoteStatus({
        ...base,
        financeStatus: 'APPROVED',
        accountingState: 'VALIDATED',
        checkMark: 'ATTENTION',
      }),
    ).toEqual({ stage: 'APPROVED', alert: 'CHECK_ATTENTION' });
    expect(invoiceNoteStatus({ ...base, checkMark: 'RECEITA_VALID' }).alert).toBeNull();
    expect(invoiceNoteStatus({ ...base, checkMark: 'INCOMPLETE' }).alert).toBeNull();
  });

  it('o Financeiro, depois a Contabilidade, depois aprovada', () => {
    const approved = { ...base, financeStatus: 'APPROVED' as const };

    expect(invoiceNoteStatus(base).stage).toBe('AWAITING_FINANCE');
    expect(invoiceNoteStatus(approved).stage).toBe('AWAITING_ACCOUNTING');
    expect(invoiceNoteStatus({ ...approved, accountingState: 'NO_COST_CENTER' }).stage).toBe('AWAITING_ACCOUNTING');
    expect(invoiceNoteStatus({ ...approved, accountingState: 'VALIDATED', envelopeStatus: 'COMPLETED' }).stage).toBe(
      'APPROVED',
    );
  });

  it('antiga (sem aprovação): só a Contabilidade; marcada como nota depois, sem situação: igual', () => {
    for (const financeStatus of ['LEGACY', null] as const) {
      expect(invoiceNoteStatus({ ...base, financeStatus }).stage).toBe('AWAITING_ACCOUNTING');
      expect(invoiceNoteStatus({ ...base, financeStatus, accountingState: 'VALIDATED' }).stage).toBeNull();
    }
  });

  it('rascunho, recusada, substituída ou excluída não aguardam ninguém', () => {
    const closed = { ...base, accountingState: 'NO_VALIDATION' as const };

    expect(invoiceNoteStatus({ ...base, envelopeStatus: 'DRAFT' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...closed, envelopeStatus: 'REJECTED' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...closed, financeStatus: 'SUPERSEDED' }).stage).toBeNull();
    expect(
      invoiceNoteStatus({
        ...base,
        financeStatus: 'SUPERSEDED',
        envelopeStatus: 'COMPLETED',
        accountingState: 'VALIDATED',
      }).stage,
    ).toBeNull();
    expect(invoiceNoteStatus({ ...closed, isDeleted: true }).stage).toBeNull();
  });
});

describe('nome curto da nota no seletor (v.31)', () => {
  it('tira o .pdf e o começo repetido, sem partir palavra', () => {
    expect(
      shortNoteTitles([
        'NotaFiscal - 12 - RevalleAlagoinhas.pdf',
        'NotaFiscal - 12 - RevalleBonfim.pdf',
        'NotaFiscal - 12 - RevalleMatriz.PDF',
      ]),
    ).toEqual(['RevalleAlagoinhas', 'RevalleBonfim', 'RevalleMatriz']);
    expect(shortNoteTitles(['nf-a.pdf', 'nf-a-copia.pdf'])).toEqual(['a', 'a-copia']);
  });

  it('nomes iguais ou uma nota só ficam inteiros (sem .pdf)', () => {
    expect(shortNoteTitles(['nota.pdf', 'nota.pdf'])).toEqual(['nota', 'nota']);
    expect(shortNoteTitles(['NotaFiscal - 12.pdf'])).toEqual(['NotaFiscal - 12']);
  });
});
