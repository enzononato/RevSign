import { z } from 'zod';

import { maskCpf } from './cpf';
import { formatRevalleDateTime } from './date-format';
import { normalizeEmail } from './email-domain';
import { escapeCsvCell } from './invoice/export-csv';

// REVALLE (v.21): contrato para colaboradores. Partes puras (sem banco): o tamanho do lote da varredura, o pular de
// e-mails repetidos da planilha, a linha "Assinado pela empresa" do certificado e a planilha de situação.

/** Linhas por planilha num modelo marcado como contrato para colaboradores (nos modelos comuns continua 100). */
export const REVALLE_COLLABORATOR_CONTRACT_MAX_ROWS = 3000;

/** Documentos por hora quando `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` não está definida (ou é inválida). */
export const REVALLE_BULK_SEND_DEFAULT_PER_HOUR = 60;

/** v.34: a varredura roda a cada minuto: 60 vezes por hora (antes, a cada 15 minutos, em lotes). */
export const REVALLE_BULK_SEND_SWEEPS_PER_HOUR = 60;

/** Tentativas de envio de cada documento antes de ficar como "falhou". */
export const REVALLE_BULK_SEND_MAX_ATTEMPTS = 3;

// REVALLE (v.47): o convite marcado como enviado cujo e-mail não saiu (o servidor de e-mail recusou, ou o envio caiu
// num reinício). "Enviado" na fila quer dizer que o documento foi distribuído; o e-mail sai depois, num job à parte, e só
// ele marca a pessoa como avisada (`Recipient.sendStatus`).

/** Depois de quanto tempo sem o e-mail sair o convite conta como "E-mail não saiu" (o job tenta 3 vezes em segundos). */
export const REVALLE_EMAIL_NOT_SENT_AFTER_MS = 15 * 60 * 1000;

/** Novas tentativas automáticas do convite cujo e-mail não saiu. Depois disso, só o "Reenviar". */
export const REVALLE_EMAIL_MAX_RETRIES = 5;

/** Intervalo mínimo entre duas tentativas automáticas do mesmo convite. */
export const REVALLE_EMAIL_RETRY_INTERVAL_MS = 30 * 60 * 1000;

/** Os envios de um minuto se espalham por esta janela (bem menos que o minuto da varredura). */
export const REVALLE_BULK_SEND_SPREAD_MS = 40 * 1000;

/** Espera máxima entre dois envios do mesmo minuto. */
export const REVALLE_BULK_SEND_MAX_GAP_MS = 3 * 1000;

/**
 * Espera entre dois envios seguidos da varredura (v.47): os `count` envios do minuto se espalham pela janela, sem
 * rajada no servidor de e-mail. Um envio só (ou nenhum): sem espera.
 */
export const revalleBulkSendGapMs = (count: number): number => {
  if (!Number.isFinite(count) || count <= 1) {
    return 0;
  }

  return Math.min(REVALLE_BULK_SEND_MAX_GAP_MS, Math.floor(REVALLE_BULK_SEND_SPREAD_MS / count));
};

/** Se o convite enviado conta como "E-mail não saiu": a pessoa nunca foi avisada e já passou o tempo do job. */
export const isCollaboratorEmailNotSent = ({
  sendStatus,
  sentAt,
  now = new Date(),
}: {
  sendStatus: string | null | undefined;
  sentAt: Date | null | undefined;
  now?: Date;
}) => sendStatus === 'NOT_SENT' && !!sentAt && now.getTime() - sentAt.getTime() >= REVALLE_EMAIL_NOT_SENT_AFTER_MS;

/** O aviso de "E-mail não saiu": se o RevSign ainda tenta de novo sozinho ou se só o "Reenviar" resolve. */
export const collaboratorEmailNotSentHint = ({
  emailRetries,
  paused,
}: {
  emailRetries: number;
  paused: boolean;
}): string => {
  if (emailRetries >= REVALLE_EMAIL_MAX_RETRIES) {
    return 'O RevSign já tentou de novo 5 vezes. Use Reenviar.';
  }

  return paused ? 'O RevSign tenta de novo sozinho quando o envio for retomado.' : 'O RevSign tenta de novo sozinho.';
};

/** Signatário genérico do modelo criado a partir do documento do representante. */
export const REVALLE_COLLABORATOR_RECIPIENT_NAME = 'Colaborador';

/** O ritmo por hora configurado. Valor vazio, não numérico ou menor que 1 usa o padrão. */
export const revalleBulkSendPerHour = (perHourRaw: string | null | undefined): number => {
  const parsed = Number((perHourRaw ?? '').trim());

  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : REVALLE_BULK_SEND_DEFAULT_PER_HOUR;
};

/**
 * Quantos documentos a varredura do minuto `minute` (0 a 59) envia. O ritmo por hora é repartido pelos 60 minutos sem
 * sobra nem falta: 60 por hora = 1 por minuto; 100 por hora = 1 ou 2 (100 na hora); 30 por hora = 1 a cada 2 minutos.
 */
export const revalleBulkSendBatchSize = (perHourRaw: string | null | undefined, minute = 0): number => {
  const perHour = revalleBulkSendPerHour(perHourRaw);
  const slot =
    ((Math.floor(minute) % REVALLE_BULK_SEND_SWEEPS_PER_HOUR) + REVALLE_BULK_SEND_SWEEPS_PER_HOUR) %
    REVALLE_BULK_SEND_SWEEPS_PER_HOUR;

  return (
    Math.floor((perHour * (slot + 1)) / REVALLE_BULK_SEND_SWEEPS_PER_HOUR) -
    Math.floor((perHour * slot) / REVALLE_BULK_SEND_SWEEPS_PER_HOUR)
  );
};

export type RevalleCollaboratorRow = { name: string; email: string };

/**
 * Tira as linhas repetidas pelo mesmo e-mail (maiúsculas e espaços nas pontas não contam), mantendo a primeira. O e-mail
 * sai normalizado e o nome sem espaços nas pontas.
 */
export const dedupeCollaboratorRows = (
  rows: Array<{ name?: string | null; email?: string | null }>,
): { rows: RevalleCollaboratorRow[]; duplicates: number } => {
  const seen = new Set<string>();
  const unique: RevalleCollaboratorRow[] = [];
  let duplicates = 0;

  for (const row of rows) {
    const email = normalizeEmail(row.email ?? '');

    if (seen.has(email)) {
      duplicates += 1;
      continue;
    }

    seen.add(email);
    unique.push({ name: (row.name ?? '').trim(), email });
  }

  return { rows: unique, duplicates };
};

/** Linha do certificado (e do `/verificar`) do colaborador: quem assinou pela empresa, quando e o código dele. */
export const buildCollaboratorContractLine = ({
  representativeName,
  signedAt,
  verificationCode,
}: {
  representativeName: string;
  signedAt: Date | string;
  verificationCode: string;
}) =>
  `Assinado pela empresa: ${representativeName.trim() || 'Representante'} em ${formatRevalleDateTime(signedAt, { withZoneLabel: true })}, código ${verificationCode}`;

/**
 * v.46: `ENDED` = "Encerrado" (o contrato foi encerrado antes de a pessoa assinar). v.47: `EMAIL_NOT_SENT` = "E-mail não
 * saiu" (distribuído, mas o e-mail do convite não chegou ao servidor de e-mail).
 */
export type RevalleCollaboratorDocStatus =
  | 'QUEUED'
  | 'FAILED'
  | 'SENT'
  | 'EMAIL_NOT_SENT'
  | 'OPENED'
  | 'SIGNED'
  | 'REJECTED'
  | 'ENDED';

export const REVALLE_COLLABORATOR_STATUS_LABELS: Record<RevalleCollaboratorDocStatus, string> = {
  QUEUED: 'Na fila',
  FAILED: 'Falhou',
  SENT: 'Enviado',
  EMAIL_NOT_SENT: 'E-mail não saiu',
  OPENED: 'Abriu o link',
  SIGNED: 'Assinado',
  REJECTED: 'Recusado',
  ENDED: 'Encerrado',
};

/**
 * Situação de um documento do contrato: a fila manda até o envio; depois, o que o colaborador fez. v.46: encerrado
 * (`ENDED`) é "Encerrado", menos quem assinou no mesmo instante do encerramento: assinado continua assinado. v.47: sem
 * abrir e sem o e-mail ter saído (`sendStatus` NOT_SENT) há 15 minutos, "E-mail não saiu". Sem `sendStatus` (o quadro da
 * v.21), continua "Enviado".
 */
export const collaboratorDocStatus = ({
  queueStatus,
  signingStatus,
  readStatus,
  sendStatus,
  sentAt,
  now,
}: {
  queueStatus: 'QUEUED' | 'SENT' | 'FAILED' | 'ENDED';
  signingStatus: string | null | undefined;
  readStatus: string | null | undefined;
  sendStatus?: string | null;
  sentAt?: Date | null;
  now?: Date;
}): RevalleCollaboratorDocStatus => {
  if (queueStatus === 'ENDED') {
    return signingStatus === 'SIGNED' ? 'SIGNED' : 'ENDED';
  }

  if (queueStatus !== 'SENT') {
    return queueStatus;
  }

  if (signingStatus === 'SIGNED') {
    return 'SIGNED';
  }

  if (signingStatus === 'REJECTED') {
    return 'REJECTED';
  }

  if (readStatus === 'OPENED') {
    return 'OPENED';
  }

  return isCollaboratorEmailNotSent({ sendStatus, sentAt, now }) ? 'EMAIL_NOT_SENT' : 'SENT';
};

const FAILURE_LABELS: Record<string, string> = {
  INVOICE_ACCOUNT_REQUIRED: 'É uma nota fiscal: o envio em massa não manda nota fiscal',
  INVOICE_EXTERNAL_RECIPIENT: 'É uma nota fiscal: o envio em massa não manda nota fiscal',
  MISSING_SIGNATURE_FIELD: 'Falta a posição da assinatura do colaborador no modelo',
  INVALID_BODY: 'E-mail recusado',
  NOT_FOUND: 'Documento não encontrado',
  TEMPLATE_DELETED: 'O modelo foi apagado',
};

/** Motivo da falha para o quadro e a planilha: só o código traduzido, nunca a mensagem (que pode ter dado pessoal). */
export const bulkSendFailureLabel = (code: string | null | undefined) => {
  if (!code) {
    return 'Erro no envio';
  }

  return FAILURE_LABELS[code] ?? `Erro no envio (${code})`;
};

export type RevalleCollaboratorStatusRow = {
  name: string;
  email: string;
  /** v.22: o CPF da lista; sai sempre mascarado. */
  cpf?: string | null;
  status: RevalleCollaboratorDocStatus;
  failureCode: string | null;
  date: Date | null;
};

/**
 * Planilha "situação" do contrato: nome;email;situação;data, separada por ponto e vírgula (Excel em português), com BOM
 * e a mesma neutralização de fórmulas da planilha de notas fiscais. Com `withMaskedCpf` (página própria, v.22), a
 * coluna CPF vem depois do e-mail, sempre mascarada; sem ela, nenhum CPF (v.21).
 */
export const buildCollaboratorStatusCsv = (
  rows: RevalleCollaboratorStatusRow[],
  { withMaskedCpf = false }: { withMaskedCpf?: boolean } = {},
) => {
  const lines = [
    (withMaskedCpf ? ['nome', 'email', 'CPF', 'situação', 'data'] : ['nome', 'email', 'situação', 'data']).join(';'),
    ...rows.map((row) =>
      [
        row.name,
        row.email,
        ...(withMaskedCpf ? [row.cpf ? maskCpf(row.cpf) : ''] : []),
        row.status === 'FAILED'
          ? `${REVALLE_COLLABORATOR_STATUS_LABELS.FAILED}: ${bulkSendFailureLabel(row.failureCode)}`
          : REVALLE_COLLABORATOR_STATUS_LABELS[row.status],
        row.date ? formatRevalleDateTime(row.date) : '',
      ]
        .map(escapeCsvCell)
        .join(';'),
    ),
  ];

  return `﻿${lines.join('\r\n')}\r\n`;
};

// REVALLE (v.22): contrato para colaboradores pela página própria.

/** "Nome do remetente" quando o admin não muda: o nome no assunto do convite. */
export const REVALLE_COLLABORATOR_DEFAULT_SENDER_NAME = 'Revalle';

/** "Reenviar" de uma pessoa: no máximo 1 vez a cada 10 minutos. */
export const REVALLE_COLLABORATOR_RESEND_INTERVAL_MS = 10 * 60 * 1000;

export type RevalleCollaboratorContractStatus =
  | 'DRAFT'
  | 'AWAITING_REPRESENTATIVE'
  | 'SENDING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'REJECTED_BY_REPRESENTATIVE'
  | 'ENDED';

export const REVALLE_COLLABORATOR_CONTRACT_STATUS_LABELS: Record<RevalleCollaboratorContractStatus, string> = {
  DRAFT: 'Montando',
  AWAITING_REPRESENTATIVE: 'Aguardando representante',
  SENDING: 'Enviando',
  PAUSED: 'Pausado',
  COMPLETED: 'Concluído',
  REJECTED_BY_REPRESENTATIVE: 'Recusado pelo representante',
  ENDED: 'Encerrado',
};

/**
 * A situação mostrada do contrato. O banco guarda até "Enviando"/"Pausado"; "Concluído" é quando os documentos já foram
 * todos criados e cada colaborador assinou, recusou ou falhou.
 */
export const effectiveCollaboratorContractStatus = ({
  status,
  paused,
  total,
  finished,
  isBuilding,
}: {
  status: RevalleCollaboratorContractStatus;
  paused: boolean;
  total: number;
  finished: number;
  isBuilding: boolean;
}): RevalleCollaboratorContractStatus => {
  if (
    status === 'DRAFT' ||
    status === 'AWAITING_REPRESENTATIVE' ||
    status === 'REJECTED_BY_REPRESENTATIVE' ||
    status === 'ENDED'
  ) {
    return status;
  }

  if (total > 0 && finished >= total && !isBuilding) {
    return 'COMPLETED';
  }

  return paused ? 'PAUSED' : 'SENDING';
};

// REVALLE (v.46): "Encerrar contrato" (só o admin). Quem ainda não assinou não assina mais (o documento é cancelado, sem
// e-mail); os assinados ficam. Partes puras: o motivo e quem pode ser encerrado.

export const COLLABORATOR_CONTRACT_END_REASON_MIN = 3;
export const COLLABORATOR_CONTRACT_END_REASON_MAX = 300;

export const COLLABORATOR_CONTRACT_END_REASON_MESSAGE = `Escreva o motivo, de ${COLLABORATOR_CONTRACT_END_REASON_MIN} a ${COLLABORATOR_CONTRACT_END_REASON_MAX} caracteres.`;

export const COLLABORATOR_CONTRACT_ENDED_MESSAGE = 'Este contrato foi encerrado: nada mais pode ser feito nele.';

/** O motivo do encerramento sem espaços nas pontas, ou null se ficar fora de 3 a 300 caracteres. */
export const normalizeCollaboratorContractEndReason = (reason: string | null | undefined): string | null => {
  const trimmed = (reason ?? '').trim();

  return trimmed.length >= COLLABORATOR_CONTRACT_END_REASON_MIN &&
    trimmed.length <= COLLABORATOR_CONTRACT_END_REASON_MAX
    ? trimmed
    : null;
};

/**
 * Por que o contrato não pode ser encerrado (a mensagem), ou null se pode: rascunho não foi enviado; encerrado não
 * encerra de novo. Vale a situação gravada no banco (não a mostrada).
 */
export const collaboratorContractEndBlocker = (status: RevalleCollaboratorContractStatus): string | null => {
  if (status === 'DRAFT') {
    return 'Rascunho não foi enviado: não há o que encerrar.';
  }

  if (status === 'ENDED') {
    return 'Este contrato já foi encerrado.';
  }

  return null;
};

// A mesma regra do e-mail da lista do envio (`validate-rows.ts`).
const ZCollaboratorEmail = z.string().trim().toLowerCase().max(254).email();

/** v.49: o e-mail do "Trocar e-mail" em minúsculas e sem espaços, ou null se não for um e-mail válido. */
export const normalizeCollaboratorEmail = (email: string | null | undefined): string | null => {
  const parsed = ZCollaboratorEmail.safeParse(email ?? '');

  return parsed.success ? parsed.data : null;
};
