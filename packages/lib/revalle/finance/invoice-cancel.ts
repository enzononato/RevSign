import type { FinanceStatus } from './finance-status';

/**
 * v.41: o Financeiro cancela a nota (o envio inteiro), com motivo, sem apagar. Regras puras, as mesmas na página da NF
 * (`viewer.canCancel`), na lista e em `cancelInvoice`, que confere tudo de novo com o envio travado.
 */

/** A marca "Cancelada pelo Financeiro" (a mesma forma na lista, na página da NF e na planilha). */
export type InvoiceCancelled = { at: Date; byName: string | null; reason: string; afterApproval: boolean };

/** A nota ainda viva no Financeiro: aguardando, aprovada ou antiga (de antes da aprovação). Não a substituída nem a cancelada. */
export const CANCELLABLE_FINANCE_STATUSES = [
  'PENDING_APPROVAL',
  'APPROVED',
  'LEGACY',
] as const satisfies FinanceStatus[];

/** Só nota enviada: pendente ou concluída (selada). Rascunho, recusada e cancelada pelo upstream, não. */
export const CANCELLABLE_ENVELOPE_STATUSES = ['PENDING', 'COMPLETED'] as const;

export const CANCEL_ALREADY_CANCELLED_MESSAGE = 'Essa nota já foi cancelada.';
export const CANCEL_SUPERSEDED_MESSAGE = 'Essa nota foi substituída por uma nova versão; cancele a versão atual.';
export const CANCEL_NOT_SENT_MESSAGE = 'Só dá para cancelar nota enviada.';
export const CANCEL_STATE_CHANGED_MESSAGE = 'A nota mudou enquanto você cancelava. Abra de novo.';

/** Por que a nota não pode ser cancelada (a mensagem do 400), ou nulo quando pode. */
export const invoiceCancelBlocker = ({
  financeStatus,
  envelopeStatus,
}: {
  financeStatus: FinanceStatus | null;
  envelopeStatus: string;
}): string | null => {
  if (financeStatus === 'CANCELLED') {
    return CANCEL_ALREADY_CANCELLED_MESSAGE;
  }

  if (financeStatus === 'SUPERSEDED') {
    return CANCEL_SUPERSEDED_MESSAGE;
  }

  const isLiveStatus = CANCELLABLE_FINANCE_STATUSES.some((status) => status === financeStatus);
  const isSent = CANCELLABLE_ENVELOPE_STATUSES.some((status) => status === envelopeStatus);

  return isLiveStatus && isSent ? null : CANCEL_NOT_SENT_MESSAGE;
};

export const isInvoiceCancellable = ({
  financeStatus,
  envelopeStatus,
  isDeleted,
}: {
  financeStatus: FinanceStatus | null;
  envelopeStatus: string;
  isDeleted: boolean;
}) => !isDeleted && invoiceCancelBlocker({ financeStatus, envelopeStatus }) === null;

/** A marca de cancelada a partir da linha da NF (nula quando não foi cancelada). */
export const toInvoiceCancelled = (row: {
  financeStatus: FinanceStatus | null;
  cancelledAt: Date | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  cancelledAfterApproval: boolean;
}): InvoiceCancelled | null =>
  row.financeStatus === 'CANCELLED' && row.cancelledAt
    ? {
        at: row.cancelledAt,
        byName: row.cancelledByName,
        reason: row.cancelReason ?? '',
        afterApproval: row.cancelledAfterApproval,
      }
    : null;

/** v.50: o assunto do e-mail que avisa quem enviou que o Financeiro cancelou a nota. */
export const invoiceCancelledSubject = (title: string) => `Nota cancelada pelo Financeiro: ${title}`;

/**
 * v.50: as notas canceladas, uma linha por nota, para o e-mail de quem enviou. O cancelamento vale para o envio inteiro:
 * com uma nota, só o nome do arquivo; com várias, "Nota 2 de 3 · nf-b.pdf" na ordem dos arquivos. Sem linha de arquivo
 * (envio de antes da Fase 9), vazio: o e-mail fica só com o título do documento.
 */
export const invoiceCancelledNoteLines = (notes: Array<{ title: string; index: number; total: number }>): string[] => {
  const sorted = [...notes].sort((a, b) => a.index - b.index);

  return sorted.map((note) => (note.total > 1 ? `Nota ${note.index} de ${note.total} · ${note.title}` : note.title));
};

/**
 * v.50: quem enviou recebe o aviso do cancelamento, menos quando não há quem avisar: a conta dele foi desativada, ou foi
 * ele mesmo quem cancelou (é do Financeiro).
 */
export const shouldNotifyInvoiceOwner = ({
  ownerId,
  ownerDisabled,
  cancelledById,
}: {
  ownerId: number;
  ownerDisabled: boolean;
  cancelledById: number | null;
}) => !ownerDisabled && ownerId !== cancelledById;
