/**
 * REVALLE (v.71): o envio de e-mails está fora do ar? Regras puras (o estado fica no banco, em `RevalleSmtpStatus`, e vale
 * para todos os processos). Três perguntas: o que a falha quer dizer (`classifyEmailFailure`), quando deixa de ser um tropeço
 * e vira queda (`nextStateAfterFailure`) e quando tentar a conexão de novo.
 */

export const EMAIL_DOWN_CODE = 'REVALLE_EMAIL_DOWN';

/** Para quem espera o código, na assinatura e nos Formulários. */
export const EMAIL_DOWN_CODE_MESSAGE =
  'O RevSign não está conseguindo enviar e-mails agora, por isso o código não saiu. O problema não é com você, e o documento continua guardado aqui. Tente de novo mais tarde pelo mesmo link.';

/** Para quem reenvia um convite à mão. */
export const EMAIL_DOWN_RESEND_MESSAGE =
  'O RevSign não está conseguindo enviar e-mails agora. O convite que ainda não saiu fica na fila e sai sozinho quando o envio voltar. Os outros, reenvie mais tarde.';

/**
 * CONNECTION: não falou com o servidor de e-mail (fora do ar, firewall, DNS). AUTH: o servidor recusou o usuário ou a senha.
 * REJECTED: o servidor respondeu e recusou esta mensagem ou este destinatário (não é queda). OTHER: nada disso.
 */
export type EmailFailureKind = 'CONNECTION' | 'AUTH' | 'REJECTED' | 'OTHER';

export type EmailFailure = {
  kind: EmailFailureKind;
  /**
   * A mensagem com certeza não chegou ao servidor de e-mail: mandar de novo não duplica. Na dúvida (a conexão caiu no
   * meio do envio), falso, e só uma pessoa reenvia.
   */
  neverDelivered: boolean;
};

const CONNECT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'EDNS',
  'ETLS',
]);

const CONNECTION_CODES = new Set(['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ECONNRESET', 'EPIPE', 'EPROTOCOL']);

const BEFORE_MESSAGE = /connection timeout|greeting|unexpected socket close|terminates connection|invalid (ehlo|helo)/i;

const read = (error: unknown, key: string): unknown =>
  typeof error === 'object' && error !== null && key in error ? (error as Record<string, unknown>)[key] : undefined;

/** Os códigos são os do nodemailer 9 (ele troca o ECONNREFUSED da conexão por ESOCKET e guarda o `syscall`). */
export const classifyEmailFailure = (error: unknown): EmailFailure => {
  const code = String(read(error, 'code') ?? '').toUpperCase();
  const message = String(read(error, 'message') ?? '');
  const responseCode = Number(read(error, 'responseCode') ?? 0);
  const syscall = read(error, 'syscall');

  if (code === EMAIL_DOWN_CODE) {
    return { kind: read(error, 'kind') === 'AUTH' ? 'AUTH' : 'CONNECTION', neverDelivered: true };
  }

  if (code === 'EAUTH' || code === 'ENOAUTH') {
    // 4xx na senha é "tente mais tarde" (o servidor de autenticação caiu), não senha errada.
    const temporary = responseCode >= 400 && responseCode < 500;

    return { kind: temporary ? 'CONNECTION' : 'AUTH', neverDelivered: true };
  }

  if (code === 'EENVELOPE' || code === 'EMESSAGE') {
    return { kind: 'REJECTED', neverDelivered: false };
  }

  if (CONNECT_CODES.has(code) || syscall === 'connect' || syscall === 'getaddrinfo') {
    return { kind: 'CONNECTION', neverDelivered: true };
  }

  if (/^unexpected socket close$/i.test(message)) {
    return { kind: 'CONNECTION', neverDelivered: true };
  }

  if (CONNECTION_CODES.has(code)) {
    return { kind: 'CONNECTION', neverDelivered: BEFORE_MESSAGE.test(message) };
  }

  return { kind: 'OTHER', neverDelivered: false };
};

export type EmailDownKind = 'CONNECTION' | 'AUTH';

export type EmailHealthState = {
  /** Falhas de conexão ou de senha seguidas, contando as tentativas de conexão da sonda. */
  connectionFailures: number;
  /** Envios que não saíram desde a primeira falha (sem a sonda; com os recusados na hora). */
  failedSends: number;
  firstFailureAt: Date | null;
  /** O aviso está aceso desde aqui (a primeira falha); `null` = no ar, ou ainda só um tropeço. */
  downSince: Date | null;
  downKind: EmailDownKind | null;
  /** Quando a varredura tenta a conexão de novo; `null` = não tenta sozinha (no ar, ou senha recusada). */
  nextProbeAt: Date | null;
  /** Tentativas da sonda desde que o aviso acendeu. */
  probes: number;
};

export const HEALTHY_EMAIL_STATE: EmailHealthState = {
  connectionFailures: 0,
  failedSends: 0,
  firstFailureAt: null,
  downSince: null,
  downKind: null,
  nextProbeAt: null,
  probes: 0,
};

/** Um tropeço isolado não acende o aviso: 3 falhas seguidas, com pelo menos 2 minutos entre a primeira e a última. */
export const EMAIL_DOWN_MIN_FAILURES = 3;
export const EMAIL_DOWN_MIN_SPAN_MS = 2 * 60 * 1000;

/** Senha recusada: 2 vezes seguidas bastam (insistir pode fazer o provedor bloquear a conta ou o endereço). */
export const EMAIL_AUTH_DOWN_MIN_FAILURES = 2;

/** Enquanto é só suspeita, a varredura (de cada minuto) confere na próxima passada. */
export const EMAIL_SUSPECT_PROBE_MS = 45 * 1000;

/** Com o aviso aceso, as esperas entre uma tentativa de conexão e outra, em minutos; depois, sempre a última. */
export const EMAIL_PROBE_DELAYS_MIN = [2, 5, 10, 15] as const;

export const emailProbeDelayMs = (probes: number): number =>
  EMAIL_PROBE_DELAYS_MIN[Math.min(Math.max(0, probes), EMAIL_PROBE_DELAYS_MIN.length - 1)] * 60 * 1000;

/** O botão "Testar agora" e a tentativa da subida do app: no máximo uma por minuto. */
export const EMAIL_TEST_INTERVAL_MS = 60 * 1000;

/** Depois de uma falha de conexão ou de senha. `source`: um e-mail de verdade, ou só a tentativa de conexão. */
export const nextStateAfterFailure = (
  state: EmailHealthState,
  { kind, source, at }: { kind: EmailDownKind; source: 'SEND' | 'PROBE'; at: Date },
): EmailHealthState => {
  const connectionFailures = state.connectionFailures + 1;
  const firstFailureAt = state.firstFailureAt ?? at;
  const failedSends = state.failedSends + (source === 'SEND' ? 1 : 0);
  const probes = state.downSince && source === 'PROBE' ? state.probes + 1 : state.probes;

  const isDown =
    state.downSince !== null ||
    (kind === 'AUTH'
      ? connectionFailures >= EMAIL_AUTH_DOWN_MIN_FAILURES
      : connectionFailures >= EMAIL_DOWN_MIN_FAILURES &&
        at.getTime() - firstFailureAt.getTime() >= EMAIL_DOWN_MIN_SPAN_MS);

  // A sonda reservou a vez em `nextProbeAt` enquanto tentava: a hora da próxima sai daqui.
  const scheduledProbeAt = source === 'SEND' ? state.nextProbeAt : null;

  const base = { connectionFailures, failedSends, firstFailureAt, probes };

  if (!isDown) {
    return {
      ...base,
      downSince: null,
      downKind: null,
      nextProbeAt: scheduledProbeAt ?? new Date(at.getTime() + EMAIL_SUSPECT_PROBE_MS),
    };
  }

  const nextProbeAt =
    kind === 'AUTH'
      ? null
      : // A falha de um envio que já estava no ar quando o aviso acendeu não adianta a próxima tentativa.
        state.downSince && scheduledProbeAt
        ? scheduledProbeAt
        : new Date(at.getTime() + emailProbeDelayMs(probes));

  return { ...base, downSince: state.downSince ?? firstFailureAt, downKind: kind, nextProbeAt };
};

/** Um envio recusado na hora porque já se sabe que está fora: conta no aviso e não mexe no resto. */
export const nextStateAfterRefusal = (state: EmailHealthState): EmailHealthState => ({
  ...state,
  failedSends: state.failedSends + 1,
});

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export type EmailDownSummary = {
  kind: EmailDownKind;
  failedSends: number;
  /** Na fila: convites e cópias do documento concluído. */
  waitingInvites: number;
  waitingCopies: number;
};

/** O que fazer, para o administrador. Sem host, usuário nem senha: só o nome das variáveis. */
export const emailDownAdvice = (kind: EmailDownKind): string =>
  kind === 'AUTH'
    ? 'O servidor de e-mail recusou o usuário ou a senha. Confira NEXT_PRIVATE_SMTP_USERNAME e NEXT_PRIVATE_SMTP_PASSWORD no EasyPanel. O RevSign não tenta de novo sozinho, para o provedor não bloquear a conta: depois de corrigir, clique em "Testar agora".'
    : 'O RevSign não consegue falar com o servidor de e-mail. Confira se ele está no ar e se o firewall não bloqueou o endereço do RevSign. O RevSign tenta de novo sozinho, de tempos em tempos.';

export const describeEmailDownCounts = ({
  failedSends,
  waitingInvites,
  waitingCopies,
}: Omit<EmailDownSummary, 'kind'>): string => {
  const waiting = [
    waitingInvites > 0 ? plural(waitingInvites, 'convite', 'convites') : null,
    waitingCopies > 0 ? plural(waitingCopies, 'aviso de conclusão', 'avisos de conclusão') : null,
  ].filter(Boolean);
  const total = waitingInvites + waitingCopies;

  return [
    `${plural(failedSends, 'envio não saiu', 'envios não saíram')} até agora.`,
    waiting.length > 0
      ? `${waiting.join(' e ')} ${total === 1 ? 'está na fila e sai sozinho' : 'estão na fila e saem sozinhos'} quando voltar.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');
};
