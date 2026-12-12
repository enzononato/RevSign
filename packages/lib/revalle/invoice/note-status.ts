import type { FinanceStatus } from '../finance/finance-status';
import type { InvoiceCheckMark } from './invoice-check';

/**
 * v.31: o que o seletor de notas da página da NF mostra de cada nota: quem ainda falta (`stage`) e, junto, o alerta da
 * conferência (`alert`). São dois porque um não pode esconder o outro: a nota com atenção também precisa dizer se o
 * Financeiro já aprovou. Rascunho, recusada, substituída ou excluída não aguarda ninguém (`stage` nulo). v.41: o
 * Financeiro encerra a nota; a Contabilidade não é mais uma etapa.
 */
export type InvoiceNoteStage = 'AWAITING_FINANCE' | 'APPROVED';
export type InvoiceNoteAlert = 'CHECK_PROBLEM' | 'CHECK_ATTENTION';
export type InvoiceNoteStatus = { stage: InvoiceNoteStage | null; alert: InvoiceNoteAlert | null };

const noteStage = (financeStatus: FinanceStatus | null, envelopeStatus: string): InvoiceNoteStage | null => {
  if (envelopeStatus !== 'PENDING' && envelopeStatus !== 'COMPLETED') {
    return null;
  }

  if (financeStatus === 'PENDING_APPROVAL') {
    return 'AWAITING_FINANCE';
  }

  return financeStatus === 'APPROVED' ? 'APPROVED' : null;
};

export const invoiceNoteStatus = ({
  financeStatus,
  envelopeStatus,
  isDeleted,
  checkMark,
}: {
  /** A situação da nota no Financeiro (`fileFinanceStatus`). */
  financeStatus: FinanceStatus | null;
  envelopeStatus: string;
  /** Excluída pelo remetente (só o admin ainda abre). */
  isDeleted: boolean;
  checkMark: InvoiceCheckMark | null;
}): InvoiceNoteStatus => ({
  stage: isDeleted ? null : noteStage(financeStatus, envelopeStatus),
  alert: checkMark === 'RECEITA_PROBLEM' ? 'CHECK_PROBLEM' : checkMark === 'ATTENTION' ? 'CHECK_ATTENTION' : null,
});

/**
 * v.31: o nome curto de cada nota no seletor: sem ".pdf" e sem o começo que todas repetem ("NotaFiscal - 12 -
 * RevalleBonfim.pdf" → "RevalleBonfim"). O corte volta até o último separador, para não partir uma palavra.
 */
export const shortNoteTitles = (titles: readonly string[]): string[] => {
  const bare = titles.map((title) => title.replace(/\.pdf$/i, '').trim());

  if (bare.length < 2) {
    return bare;
  }

  let prefix = bare[0];

  for (const title of bare) {
    while (!title.startsWith(prefix)) {
      prefix = prefix.slice(0, -1);
    }
  }

  const cut = prefix.match(/^.*[\s\-_.]/)?.[0].length ?? 0;

  return bare.map((title) => title.slice(cut).replace(/^[\s\-_.]+/, '') || title);
};
