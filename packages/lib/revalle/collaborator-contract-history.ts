import {
  bulkSendFailureLabel,
  REVALLE_COLLABORATOR_STATUS_LABELS,
  type RevalleCollaboratorDocStatus,
} from './collaborator-contract';
import { maskCpf } from './cpf';
import { formatRevalleDateTime } from './date-format';
import { escapeCsvCell } from './invoice/export-csv';

// REVALLE (v.35): contrato para colaboradores, tudo o que aconteceu com cada pessoa. Partes puras (sem banco): as datas
// e os reenvios de cada linha, o histórico ("Ver histórico") em português simples e a planilha "Baixar situação".
//
// Fonte de cada dado (nada novo é gravado; tudo vem do histórico do documento, `DocumentAuditLog`):
//   - "Abriu em": o PRIMEIRO `DOCUMENT_OPENED` daquele destinatário (`data.recipientId`).
//   - "Reenvios": os `EMAIL_SENT` daquele destinatário com `data.isResending = true` (o "Reenviar" da página, que passa
//     por `resendDocument`) ou `data.emailType = 'REMINDER'` (os lembretes automáticos). O primeiro convite sai com
//     `isResending: false` e tipo SIGNING_REQUEST: não conta.
//   - E-mail com `recipientRole` OWNER (a cópia do documento concluído para o dono) nunca é da pessoa: o `recipientId`
//     dele é o id de um usuário, que pode coincidir com o do destinatário.
// A tabela e a planilha usam a mesma regra em SQL, agregada no banco (`findQueueActivity` em `page-tracking.ts`); o
// "Ver histórico" usa `summarizeCollaboratorActivity` nos eventos já carregados, e o teste de integração confere que os
// dois dão o mesmo resultado.

export type CollaboratorAuditLog = {
  id: string;
  type: string;
  createdAt: Date;
  data: unknown;
  /** E-mail de quem gerou o evento (os eventos do portão não levam `recipientId`, só o e-mail do destinatário). */
  email?: string | null;
  /** Nome de quem gerou o evento (v.49: quem trocou o e-mail). */
  name?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

const readField = (data: unknown, key: string): unknown =>
  data && typeof data === 'object' && key in data ? (data as Record<string, unknown>)[key] : undefined;

const readString = (data: unknown, key: string): string | null => {
  const value = readField(data, key);

  return typeof value === 'string' ? value : null;
};

const readRecipientId = (data: unknown): number | null => {
  const value = readField(data, 'recipientId');

  return typeof value === 'number' ? value : null;
};

/** O e-mail do documento concluído para o dono grava o id do usuário em `recipientId`: nunca é da pessoa. */
const isOwnerEmail = (log: Pick<CollaboratorAuditLog, 'type' | 'data'>) =>
  log.type === 'EMAIL_SENT' && readString(log.data, 'recipientRole') === 'OWNER';

/** Evento com o `recipientId` daquele destinatário (e não o e-mail do dono). */
const isOfRecipient = (log: Pick<CollaboratorAuditLog, 'type' | 'data'>, recipientId: number) =>
  readRecipientId(log.data) === recipientId && !isOwnerEmail(log);

/** "Reenvios": o "Reenviar" (isResending) e os lembretes automáticos (REMINDER). Nunca o primeiro convite. */
export const isCollaboratorResendLog = (log: Pick<CollaboratorAuditLog, 'type' | 'data'>) =>
  log.type === 'EMAIL_SENT' &&
  (readField(log.data, 'isResending') === true || readString(log.data, 'emailType') === 'REMINDER');

/** "Abriu em" (primeiro DOCUMENT_OPENED) e "Reenvios" de um destinatário. A ordem dos eventos não importa. */
export const summarizeCollaboratorActivity = (
  logs: Pick<CollaboratorAuditLog, 'type' | 'data' | 'createdAt'>[],
  recipientId: number,
): { openedAt: Date | null; resendCount: number } => {
  let openedAt: Date | null = null;
  let resendCount = 0;

  for (const log of logs) {
    if (!isOfRecipient(log, recipientId)) {
      continue;
    }

    if (log.type === 'DOCUMENT_OPENED' && (!openedAt || log.createdAt.getTime() < openedAt.getTime())) {
      openedAt = log.createdAt;
    } else if (isCollaboratorResendLog(log)) {
      resendCount += 1;
    }
  }

  return { openedAt, resendCount };
};

export type CollaboratorHistoryKind =
  | 'INVITE_SENT'
  | 'INVITE_RESENT'
  | 'REMINDER_SENT'
  | 'LINK_OPENED'
  | 'DOCUMENT_VIEWED'
  | 'DOCUMENT_VIEWED_AGAIN'
  | 'TERM_ACCEPTED'
  | 'IDENTITY_FAILED'
  | 'IDENTITY_CONFIRMED'
  | 'IDENTITY_SKIPPED'
  | 'CODE_REQUESTED'
  | 'CODE_FAILED'
  | 'CODE_CONFIRMED'
  | 'LINK_LOCKED'
  | 'LINK_UNLOCKED'
  | 'SIGNED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'SIGNED_COPY_SENT'
  | 'DOCUMENT_COMPLETED'
  | 'DOCUMENT_CANCELLED'
  | 'CONTRACT_ENDED'
  | 'EMAIL_CHANGED';

export const COLLABORATOR_HISTORY_LABELS: Record<CollaboratorHistoryKind, string> = {
  INVITE_SENT: 'Convite enviado',
  INVITE_RESENT: 'Convite reenviado',
  REMINDER_SENT: 'Lembrete enviado',
  LINK_OPENED: 'Abriu o link',
  DOCUMENT_VIEWED: 'Viu o documento',
  DOCUMENT_VIEWED_AGAIN: 'Abriu o documento de novo',
  TERM_ACCEPTED: 'Aceitou o termo',
  IDENTITY_FAILED: 'CPF ou data de nascimento não conferem',
  IDENTITY_CONFIRMED: 'Confirmou CPF e data de nascimento',
  IDENTITY_SKIPPED: 'Confirmação de CPF dispensada',
  CODE_REQUESTED: 'Pediu o código',
  CODE_FAILED: 'Código errado',
  CODE_CONFIRMED: 'Código confirmado',
  LINK_LOCKED: 'Link bloqueado por segurança',
  LINK_UNLOCKED: 'Link desbloqueado pelo administrador',
  SIGNED: 'Assinou',
  REJECTED: 'Recusou',
  EXPIRED: 'O prazo para assinar venceu',
  SIGNED_COPY_SENT: 'Recebeu por e-mail o documento assinado',
  DOCUMENT_COMPLETED: 'Documento concluído',
  DOCUMENT_CANCELLED: 'Documento cancelado',
  CONTRACT_ENDED: 'Contrato encerrado pela empresa',
  EMAIL_CHANGED: 'E-mail trocado',
};

const LOCK_REASONS: Record<string, string> = {
  ATTEMPTS: 'Muitas tentativas de CPF e data de nascimento',
  CODE_ATTEMPTS: 'Muitas tentativas do código',
  CPF_CONFLICT: 'CPF ligado a outro e-mail',
};

// E-mails com o link de assinatura (o primeiro convite).
const INVITE_EMAIL_TYPES = new Set(['SIGNING_REQUEST', 'VIEW_REQUEST', 'APPROVE_REQUEST', 'ASSISTING_REQUEST']);

/** Motivo da recusa: uma linha, sem espaços repetidos, no máximo 300 caracteres. */
const REJECTION_REASON_MAX = 300;

/** Uma nova visita ao documento só aparece de novo depois deste intervalo (cada recarga da página grava um evento). */
export const REPEAT_VIEW_GAP_MS = 30 * 60 * 1000;

/**
 * Eventos que entram no histórico (a consulta só busca estes: os campos preenchidos, que guardam o desenho e o texto
 * da assinatura, nunca saem do banco para esta tela).
 *
 * Ficam DE FORA, de propósito:
 *   - a montagem do documento pela empresa: DOCUMENT_CREATED, DOCUMENT_SENT, RECIPIENT_*, FIELD_*, ENVELOPE_ITEM_*,
 *     DOCUMENT_META_UPDATED e os demais eventos de edição (o histórico é o da pessoa; o "Convite enviado" já diz quando
 *     saiu);
 *   - o que a pessoa escreveu ou desenhou: DOCUMENT_FIELD_INSERTED, DOCUMENT_FIELD_UNINSERTED, DOCUMENT_FIELD_PREFILLED,
 *     DOCUMENT_FIELDS_AUTO_INSERTED e REVALLE_SIGNATURE_STAMPED (o tipo da marca; o "Assinou" já diz);
 *   - REVALLE_SEND_RECEIPT (o comprovante do mesmo e-mail que o EMAIL_SENT já mostra) e REVALLE_RECIPIENT_NAME_FROM_HR
 *     (troca técnica do nome pelo do RH);
 *   - os eventos do representante (ficam no documento dele, não neste) e os de assinatura com certificado (CSC), que o
 *     contrato não usa.
 * De cada evento que entra, só o tipo, a data e hora e, quando foi a própria pessoa, o IP e o navegador. Nunca o CPF
 * (nem mascarado), o código, a data de nascimento, tokens, links, nomes ou e-mails. A exceção é o "Trocar e-mail"
 * (v.49): o e-mail antigo, o novo e quem trocou, que quem abre o histórico já vê na tabela.
 */
export const COLLABORATOR_HISTORY_LOG_TYPES = [
  'EMAIL_SENT',
  'DOCUMENT_OPENED',
  'DOCUMENT_VIEWED',
  'REVALLE_TERM_ACCEPTED',
  'REVALLE_IDENTITY_FAILED',
  'REVALLE_IDENTITY_CONFIRMED',
  'REVALLE_IDENTITY_LINKED',
  'REVALLE_IDENTITY_SKIPPED',
  'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED',
  'DOCUMENT_ACCESS_AUTH_2FA_FAILED',
  'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED',
  'REVALLE_GATE_LOCKED',
  'REVALLE_GATE_UNLOCKED',
  'DOCUMENT_RECIPIENT_COMPLETED',
  'DOCUMENT_RECIPIENT_REJECTED',
  'DOCUMENT_RECIPIENT_EXPIRED',
  'DOCUMENT_COMPLETED',
  'DOCUMENT_CANCELLED',
  // v.46: "Encerrar contrato" (o admin). Só o fato: o motivo fica no contrato, nunca no histórico da pessoa.
  'REVALLE_COLLABORATOR_CONTRACT_ENDED',
  // v.49: só a troca de e-mail feita no "Trocar e-mail" (ver `readEmailChange`).
  'RECIPIENT_UPDATED',
] as const;

// Eventos do portão: não levam `recipientId`, só o e-mail de quem fez (o destinatário).
const GATE_TYPES = new Set([
  'REVALLE_TERM_ACCEPTED',
  'REVALLE_IDENTITY_FAILED',
  'REVALLE_IDENTITY_CONFIRMED',
  'REVALLE_IDENTITY_LINKED',
  'REVALLE_IDENTITY_SKIPPED',
  'REVALLE_GATE_LOCKED',
]);

// Do documento inteiro (o documento do contrato tem um destinatário só: a pessoa).
const DOCUMENT_TYPES = new Set([
  'REVALLE_GATE_UNLOCKED',
  'DOCUMENT_COMPLETED',
  'DOCUMENT_CANCELLED',
  'REVALLE_COLLABORATOR_CONTRACT_ENDED',
]);

// Feitos pela própria pessoa: levam o IP e o navegador. Os outros (e-mails, desbloqueio, conclusão) são do sistema ou
// do admin, e o IP deles não aparece.
const BY_PERSON = new Set<CollaboratorHistoryKind>([
  'LINK_OPENED',
  'DOCUMENT_VIEWED',
  'DOCUMENT_VIEWED_AGAIN',
  'TERM_ACCEPTED',
  'IDENTITY_FAILED',
  'IDENTITY_CONFIRMED',
  'CODE_REQUESTED',
  'CODE_FAILED',
  'CODE_CONFIRMED',
  'LINK_LOCKED',
  'SIGNED',
  'REJECTED',
]);

export type CollaboratorHistoryEntry = {
  id: string;
  at: Date;
  kind: CollaboratorHistoryKind;
  label: string;
  detail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
};

const normalizeEmail = (value: string) => value.trim().toLowerCase();

/** v.49: a troca de e-mail de um RECIPIENT_UPDATED (o antigo e o novo), ou null se o evento não trocou o e-mail. */
const readEmailChange = (log: Pick<CollaboratorAuditLog, 'type' | 'data'>): { from: string; to: string } | null => {
  if (log.type !== 'RECIPIENT_UPDATED') {
    return null;
  }

  const changes = readField(log.data, 'changes');

  if (!Array.isArray(changes)) {
    return null;
  }

  const change = changes.find((item: unknown) => readString(item, 'type') === 'EMAIL');
  const from = readString(change, 'from');
  const to = readString(change, 'to');

  return from && to ? { from, to } : null;
};

const belongsTo = (log: CollaboratorAuditLog, recipient: { id: number }, recipientEmails: Set<string>) => {
  if (readRecipientId(log.data) !== null) {
    return isOfRecipient(log, recipient.id);
  }

  if (GATE_TYPES.has(log.type)) {
    return !log.email || recipientEmails.has(normalizeEmail(log.email));
  }

  return DOCUMENT_TYPES.has(log.type);
};

/** O tipo e o complemento de um evento; null = fica fora do histórico. */
const describe = (
  log: CollaboratorAuditLog,
): { kind: CollaboratorHistoryKind; detail?: string; label?: string } | null => {
  switch (log.type) {
    case 'EMAIL_SENT': {
      const emailType = readString(log.data, 'emailType');

      if (emailType === 'REMINDER') {
        return { kind: 'REMINDER_SENT' };
      }

      if (emailType === 'DOCUMENT_COMPLETED') {
        return { kind: 'SIGNED_COPY_SENT' };
      }

      if (emailType && INVITE_EMAIL_TYPES.has(emailType)) {
        return { kind: readField(log.data, 'isResending') === true ? 'INVITE_RESENT' : 'INVITE_SENT' };
      }

      return null;
    }
    case 'DOCUMENT_OPENED':
      return { kind: 'LINK_OPENED' };
    case 'DOCUMENT_VIEWED':
      return { kind: 'DOCUMENT_VIEWED' };
    case 'REVALLE_TERM_ACCEPTED':
      return { kind: 'TERM_ACCEPTED' };
    case 'REVALLE_IDENTITY_FAILED': {
      const attempt = readField(log.data, 'attempt');

      return { kind: 'IDENTITY_FAILED', ...(typeof attempt === 'number' ? { detail: `Tentativa ${attempt}` } : {}) };
    }
    case 'REVALLE_IDENTITY_CONFIRMED':
    case 'REVALLE_IDENTITY_LINKED':
      return { kind: 'IDENTITY_CONFIRMED' };
    case 'REVALLE_IDENTITY_SKIPPED':
      return { kind: 'IDENTITY_SKIPPED' };
    case 'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED':
      return { kind: 'CODE_REQUESTED' };
    case 'DOCUMENT_ACCESS_AUTH_2FA_FAILED':
      return { kind: 'CODE_FAILED' };
    case 'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED':
      return readString(log.data, 'revalleMethod') === 'AUTHENTICATOR'
        ? { kind: 'CODE_CONFIRMED', detail: 'Pelo app autenticador' }
        : { kind: 'CODE_CONFIRMED' };
    case 'REVALLE_GATE_LOCKED': {
      const reason = LOCK_REASONS[readString(log.data, 'reason') ?? ''];

      return { kind: 'LINK_LOCKED', ...(reason ? { detail: reason } : {}) };
    }
    case 'REVALLE_GATE_UNLOCKED':
      return { kind: 'LINK_UNLOCKED' };
    case 'DOCUMENT_RECIPIENT_COMPLETED':
      return { kind: 'SIGNED' };
    case 'DOCUMENT_RECIPIENT_REJECTED': {
      const reason = (readString(log.data, 'reason') ?? '').replace(/\s+/g, ' ').trim().slice(0, REJECTION_REASON_MAX);

      return { kind: 'REJECTED', ...(reason ? { label: `Recusou: ${reason}` } : {}) };
    }
    case 'DOCUMENT_RECIPIENT_EXPIRED':
      return { kind: 'EXPIRED' };
    case 'DOCUMENT_COMPLETED':
      return { kind: 'DOCUMENT_COMPLETED' };
    case 'DOCUMENT_CANCELLED':
      return { kind: 'DOCUMENT_CANCELLED' };
    case 'REVALLE_COLLABORATOR_CONTRACT_ENDED':
      return { kind: 'CONTRACT_ENDED' };
    case 'RECIPIENT_UPDATED': {
      const change = readEmailChange(log);

      if (!change) {
        return null;
      }

      const by = log.name?.trim() || log.email?.trim();

      return { kind: 'EMAIL_CHANGED', detail: `De ${change.from} para ${change.to}${by ? ` · por ${by}` : ''}` };
    }
    default:
      return null;
  }
};

/**
 * "Ver histórico": a linha do tempo de uma pessoa no documento dela, do mais antigo para o mais recente. Só os eventos de
 * `COLLABORATOR_HISTORY_LOG_TYPES` daquele destinatário (e os do documento inteiro); o resto fica fora (ver acima).
 */
export const buildCollaboratorHistory = (
  logs: CollaboratorAuditLog[],
  recipient: { id: number; email: string },
): CollaboratorHistoryEntry[] => {
  const ordered = [...logs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const entries: CollaboratorHistoryEntry[] = [];

  // Os eventos do portão gravam o e-mail da época: depois de um "Trocar e-mail" (v.49), os do e-mail antigo continuam
  // sendo da pessoa.
  const recipientEmails = new Set([normalizeEmail(recipient.email)]);

  for (const log of ordered) {
    const change = isOfRecipient(log, recipient.id) ? readEmailChange(log) : null;

    if (change) {
      recipientEmails.add(normalizeEmail(change.from));
      recipientEmails.add(normalizeEmail(change.to));
    }
  }
  let lastViewAt: number | null = null;

  for (const log of ordered) {
    if (!belongsTo(log, recipient, recipientEmails)) {
      continue;
    }

    const described = describe(log);

    if (!described) {
      continue;
    }

    let { kind } = described;

    if (kind === 'DOCUMENT_VIEWED') {
      const time = log.createdAt.getTime();
      // Conta a partir da última visualização MOSTRADA: recargas a cada 20 minutos ainda aparecem a cada 30.
      if (lastViewAt !== null) {
        if (time - lastViewAt < REPEAT_VIEW_GAP_MS) {
          continue;
        }

        kind = 'DOCUMENT_VIEWED_AGAIN';
      }

      lastViewAt = time;
    }

    const byPerson = BY_PERSON.has(kind);

    entries.push({
      id: log.id,
      at: log.createdAt,
      kind,
      label: described.label ?? COLLABORATOR_HISTORY_LABELS[kind],
      detail: described.detail ?? null,
      ipAddress: byPerson ? (log.ipAddress ?? null) : null,
      userAgent: byPerson ? (log.userAgent ?? null) : null,
    });
  }

  return entries;
};

export type CollaboratorCsvRow = {
  name: string;
  email: string;
  /** O CPF da lista (sai mascarado); null nos contratos da v.21. */
  cpf: string | null;
  status: RevalleCollaboratorDocStatus;
  failureCode: string | null;
  /** Quando a pessoa entrou na fila. */
  queuedAt: Date | null;
  sentAt: Date | null;
  openedAt: Date | null;
  signedAt: Date | null;
  rejectedAt: Date | null;
  resendCount: number;
  /** Só na situação "Falhou". */
  failedAt: Date | null;
  /** v.72: vazio para quem não tem (ou com o RH fora do ar). */
  costCenter: string | null;
};

const CSV_HEADER = [
  'nome',
  'e-mail',
  'CPF',
  'situação',
  'entrou na fila em',
  'enviado em',
  'abriu em',
  'assinou em',
  'recusou em',
  'reenvios',
  'falhou em',
  'motivo da falha',
  // v.72: no fim, para não deslocar as colunas de quem já usa a planilha em fórmulas.
  'centro de custo',
];

const csvDate = (date: Date | null) => (date ? formatRevalleDateTime(date) : '');

/**
 * Planilha "Baixar situação" (v.35): as treze colunas de `CSV_HEADER`, separadas por ponto e vírgula (Excel em português),
 * com BOM e a mesma neutralização de fórmulas da planilha de notas fiscais. CPF sempre mascarado; vazio na v.21.
 */
export const buildCollaboratorCsv = (rows: CollaboratorCsvRow[]) => {
  const lines = [
    CSV_HEADER.join(';'),
    ...rows.map((row) =>
      [
        row.name,
        row.email,
        row.cpf ? maskCpf(row.cpf) : '',
        REVALLE_COLLABORATOR_STATUS_LABELS[row.status],
        csvDate(row.queuedAt),
        csvDate(row.sentAt),
        csvDate(row.openedAt),
        csvDate(row.signedAt),
        csvDate(row.rejectedAt),
        String(row.resendCount),
        row.status === 'FAILED' ? csvDate(row.failedAt) : '',
        row.status === 'FAILED' ? bulkSendFailureLabel(row.failureCode) : '',
        row.costCenter ?? '',
      ]
        .map(escapeCsvCell)
        .join(';'),
    ),
  ];

  return `﻿${lines.join('\r\n')}\r\n`;
};
