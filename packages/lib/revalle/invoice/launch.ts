import type { FinanceStatus } from '../finance/finance-status';
import { normalizeInvoiceDescription } from './description';
import { fileFinanceStatus } from './invoice-files';

/**
 * v.61: depois da aprovação, o Financeiro lança a nota no sistema dele e confirma aqui ("Marcar como lançada"), com uma
 * prova opcional (texto e/ou imagem). Aprovada → "A lançar" → "Lançada". Regras puras, as mesmas na lista, na página da
 * nota e no servidor (que confere tudo de novo com o envio travado).
 */
export const LAUNCH_NOTE_MAX_LENGTH = 500;

/** A imagem (ou PDF) da prova: até 5 MB. */
export const LAUNCH_PROOF_MAX_BYTES = 5 * 1024 * 1024;

/** Quantas notas um "Marcar como lançadas" em lote leva de uma vez (a página da lista tem 20). */
export const LAUNCH_BATCH_MAX = 50;

export const LAUNCH_NOTE_TOO_LONG_MESSAGE = `O texto da prova pode ter até ${LAUNCH_NOTE_MAX_LENGTH} caracteres.`;
export const LAUNCH_PROOF_TOO_BIG_MESSAGE = 'A imagem da prova pode ter até 5 MB.';
export const LAUNCH_PROOF_TYPE_MESSAGE = 'A prova precisa ser uma imagem PNG ou JPG, ou um PDF.';

export const LAUNCH_ALREADY_MESSAGE = 'Esta nota já foi lançada.';
export const LAUNCH_CANCELLED_MESSAGE = 'Nota cancelada pelo Financeiro: não é lançada.';
export const LAUNCH_SUPERSEDED_MESSAGE = 'Esta versão foi substituída: lance a versão atual.';
export const LAUNCH_NOT_APPROVED_MESSAGE = 'Só a nota aprovada pelo Financeiro pode ser lançada.';
export const LAUNCH_DELETED_MESSAGE = 'Esta nota foi excluída pelo remetente.';
export const LAUNCH_NOT_LAUNCHED_MESSAGE = 'Esta nota não está lançada.';

export type InvoiceLaunchState = {
  /** A situação do envio no Financeiro (a da nota sai dela e de `approvedAt`, `fileFinanceStatus`). */
  envelopeFinanceStatus: FinanceStatus | null;
  approvedAt: Date | null;
  envelopeStatus: string;
  isDeleted: boolean;
  launchedAt: Date | null;
};

const SENT_STATUSES = new Set(['PENDING', 'COMPLETED']);

/**
 * Por que a nota não pode ser marcada como lançada, ou nulo. Só a nota aprovada (ela mesma, num envio de várias notas que
 * ainda aguarda outras), enviada (pendente ou concluída) e viva; cancelada, substituída, recusada e excluída ficam fora.
 */
export const invoiceLaunchBlocker = (state: InvoiceLaunchState): string | null => {
  if (state.launchedAt !== null) {
    return LAUNCH_ALREADY_MESSAGE;
  }

  const status = fileFinanceStatus(state.envelopeFinanceStatus, state.approvedAt);

  if (status === 'CANCELLED') {
    return LAUNCH_CANCELLED_MESSAGE;
  }

  if (status === 'SUPERSEDED') {
    return LAUNCH_SUPERSEDED_MESSAGE;
  }

  if (state.isDeleted) {
    return LAUNCH_DELETED_MESSAGE;
  }

  return status === 'APPROVED' && SENT_STATUSES.has(state.envelopeStatus) ? null : LAUNCH_NOT_APPROVED_MESSAGE;
};

/** Desfazer vale para qualquer nota lançada (também a cancelada depois): o lançamento só some com registro. */
export const invoiceLaunchUndoBlocker = ({ launchedAt }: Pick<InvoiceLaunchState, 'launchedAt'>): string | null =>
  launchedAt === null ? LAUNCH_NOT_LAUNCHED_MESSAGE : null;

export type InvoiceLaunchStage = 'TO_LAUNCH' | 'LAUNCHED';

/** "A lançar" (pode ser lançada), "Lançada", ou nada (ainda não aprovada, cancelada...). */
export const invoiceLaunchStage = (state: InvoiceLaunchState): InvoiceLaunchStage | null => {
  if (state.launchedAt !== null) {
    return 'LAUNCHED';
  }

  return invoiceLaunchBlocker(state) === null ? 'TO_LAUNCH' : null;
};

export const launchStageLabel = (stage: InvoiceLaunchStage | null, isLegacy: boolean): string => {
  if (stage === 'LAUNCHED') {
    return isLegacy ? 'Lançada (antes da v.61)' : 'Lançada';
  }

  return stage === 'TO_LAUNCH' ? 'A lançar' : '';
};

/**
 * A nota que a subida da v.61 marca como "Lançada (antes da v.61)": a que já estava aprovada (e viva, como em "A lançar")
 * antes do corte, o fim da migração. A aprovada depois dele entra em "A lançar" como qualquer nota nova.
 */
export const isLegacyLaunchCandidate = (
  state: Omit<InvoiceLaunchState, 'isDeleted'> & { kind: string; approvedOrCreatedAt: Date },
  cutoff: Date,
): boolean =>
  state.kind === 'NF' &&
  invoiceLaunchBlocker({ ...state, isDeleted: false }) === null &&
  state.approvedOrCreatedAt.getTime() <= cutoff.getTime();

/** O texto da prova como é gravado (mesma limpeza da descrição da nota); vazio = nulo. */
export const normalizeLaunchNote = (value: string | null | undefined) => normalizeInvoiceDescription(value);

export type LaunchProofType = { mimeType: 'image/png' | 'image/jpeg' | 'application/pdf'; extension: string };

const startsWith = (bytes: Uint8Array, signature: number[]) =>
  bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte);

/** O tipo da prova pelos primeiros bytes (nunca pelo nome nem pelo tipo que o navegador diz). */
export const detectLaunchProofType = (bytes: Uint8Array): LaunchProofType | null => {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }

  return null;
};
