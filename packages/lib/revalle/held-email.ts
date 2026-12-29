/**
 * REVALLE (v.71): o e-mail que não saiu porque o RevSign não alcançou o servidor de e-mail. Regras puras da fila
 * (`RevalleHeldEmail`): quando ainda faz sentido mandar, e o que dizer a quem espera.
 */

export type HeldEmailKind = 'INVITE' | 'COMPLETED';
export type HeldEmailStatus = 'WAITING' | 'SENDING' | 'SENT' | 'DROPPED' | 'MANUAL';

/** Prazo máximo na fila (cobre um fim de semana). Depois disso, só uma pessoa reenvia. */
export const HELD_EMAIL_MAX_AGE_MS = 72 * 60 * 60 * 1000;

/** Saindo há mais que isto: o processo caiu no meio, e ninguém sabe se o e-mail foi. */
export const HELD_EMAIL_STALE_MS = 15 * 60 * 1000;

/** Na volta, quantos saem por minuto (com o limite por hora do SMTP, só o que sobra dele). */
export const HELD_EMAILS_PER_MINUTE = 5;

/** Quanto tempo a linha terminada fica guardada (ela tem o e-mail da pessoa). */
export const HELD_EMAIL_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export type HeldEmailDecision =
  | { action: 'SEND' }
  /** O contrato está pausado: continua na fila. */
  | { action: 'WAIT' }
  | { action: 'DROP'; reason: 'NOT_PENDING' | 'DONE' | 'ALREADY_SENT' }
  | { action: 'MANUAL'; reason: 'EMAIL_CHANGED' | 'LINK_EXPIRED' };

const sameEmail = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/** O convite na fila ainda deve sair? Conferido na hora de mandar, com os dados de agora. */
export const decideHeldInvite = ({
  heldEmail,
  isPending,
  isPaused,
  sentSince,
  recipient,
  now,
}: {
  heldEmail: string;
  /** Documento pendente, não excluído, e não substituído por outra versão. */
  isPending: boolean;
  isPaused: boolean;
  /** Depois de entrar na fila, outro e-mail com o link saiu para a pessoa (alguém reenviou à mão). */
  sentSince: boolean;
  recipient: { email: string; role: string; signingStatus: string; expiresAt: Date | null };
  now: Date;
}): HeldEmailDecision => {
  if (!isPending) {
    return { action: 'DROP', reason: 'NOT_PENDING' };
  }

  if (recipient.signingStatus !== 'NOT_SIGNED' || recipient.role === 'CC') {
    return { action: 'DROP', reason: 'DONE' };
  }

  if (sentSince) {
    return { action: 'DROP', reason: 'ALREADY_SENT' };
  }

  if (!sameEmail(heldEmail, recipient.email)) {
    return { action: 'MANUAL', reason: 'EMAIL_CHANGED' };
  }

  if (recipient.expiresAt && recipient.expiresAt.getTime() <= now.getTime()) {
    return { action: 'MANUAL', reason: 'LINK_EXPIRED' };
  }

  return isPaused ? { action: 'WAIT' } : { action: 'SEND' };
};

/** O aviso de documento concluído: só para o mesmo e-mail, de documento que continua lá, e uma vez. */
export const decideHeldCompletion = ({
  heldEmail,
  isCompleted,
  sentSince,
  currentEmail,
}: {
  heldEmail: string;
  isCompleted: boolean;
  sentSince: boolean;
  currentEmail: string | null;
}): HeldEmailDecision => {
  if (!isCompleted || currentEmail === null) {
    return { action: 'DROP', reason: 'NOT_PENDING' };
  }

  if (sentSince) {
    return { action: 'DROP', reason: 'ALREADY_SENT' };
  }

  return sameEmail(heldEmail, currentEmail) ? { action: 'SEND' } : { action: 'MANUAL', reason: 'EMAIL_CHANGED' };
};

/** Na tela do documento, no lugar de "Enviado". */
export type HeldInviteState = 'WAITING' | 'MANUAL';

export const HELD_INVITE_LABEL = 'Convite ainda não saiu';

export const HELD_INVITE_DETAILS: Record<HeldInviteState, string> = {
  WAITING: 'O envio de e-mails falhou. O RevSign manda este convite sozinho quando o envio voltar.',
  MANUAL: 'O RevSign não vai mandar sozinho. Use "Reenviar" ou copie o link.',
};
