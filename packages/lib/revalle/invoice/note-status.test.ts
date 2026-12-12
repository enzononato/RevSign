import { describe, expect, it } from 'vitest';

import { invoiceNoteStatus, shortNoteTitles } from './note-status';

const base = {
  financeStatus: 'PENDING_APPROVAL' as const,
  envelopeStatus: 'PENDING',
  isDeleted: false,
  checkMark: 'OK' as const,
};

describe('estado da nota no seletor (v.31)', () => {
  it('o alerta da conferência não esconde quem falta', () => {
    expect(invoiceNoteStatus({ ...base, checkMark: 'RECEITA_PROBLEM' })).toEqual({
      stage: 'AWAITING_FINANCE',
      alert: 'CHECK_PROBLEM',
    });
    expect(invoiceNoteStatus({ ...base, financeStatus: 'APPROVED', checkMark: 'ATTENTION' })).toEqual({
      stage: 'APPROVED',
      alert: 'CHECK_ATTENTION',
    });
    expect(invoiceNoteStatus({ ...base, checkMark: 'RECEITA_VALID' }).alert).toBeNull();
    expect(invoiceNoteStatus({ ...base, checkMark: 'INCOMPLETE' }).alert).toBeNull();
  });

  it('v.41: o Financeiro e depois aprovada; a Contabilidade não é mais uma etapa', () => {
    expect(invoiceNoteStatus(base).stage).toBe('AWAITING_FINANCE');
    expect(invoiceNoteStatus({ ...base, financeStatus: 'APPROVED' }).stage).toBe('APPROVED');
    expect(invoiceNoteStatus({ ...base, financeStatus: 'APPROVED', envelopeStatus: 'COMPLETED' }).stage).toBe(
      'APPROVED',
    );
  });

  it('antiga (sem aprovação) ou marcada como nota depois, sem situação: não aguarda ninguém', () => {
    for (const financeStatus of ['LEGACY', null] as const) {
      expect(invoiceNoteStatus({ ...base, financeStatus }).stage).toBeNull();
    }
  });

  it('rascunho, recusada, substituída ou excluída não aguardam ninguém', () => {
    expect(invoiceNoteStatus({ ...base, envelopeStatus: 'DRAFT' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...base, envelopeStatus: 'REJECTED' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...base, financeStatus: 'SUPERSEDED' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...base, financeStatus: 'SUPERSEDED', envelopeStatus: 'COMPLETED' }).stage).toBeNull();
    expect(invoiceNoteStatus({ ...base, isDeleted: true }).stage).toBeNull();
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
