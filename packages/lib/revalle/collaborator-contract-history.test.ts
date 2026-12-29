import { describe, expect, it } from 'vitest';

import {
  buildCollaboratorCsv,
  buildCollaboratorHistory,
  COLLABORATOR_HISTORY_LOG_TYPES,
  type CollaboratorAuditLog,
  isCollaboratorResendLog,
  summarizeCollaboratorActivity,
} from './collaborator-contract-history';

const at = (iso: string) => new Date(iso);

const RECIPIENT = { id: 7, email: 'maria@revalle.com.br' };

const person = { ipAddress: '10.0.0.7', userAgent: 'Mozilla/5.0 (Android 14) Chrome/130.0' };

let seq = 0;

const log = (
  type: string,
  iso: string,
  data: Record<string, unknown> = {},
  extra: Partial<CollaboratorAuditLog> = {},
): CollaboratorAuditLog => {
  seq += 1;

  return { id: `log-${seq}`, type, createdAt: at(iso), data, email: null, ipAddress: null, userAgent: null, ...extra };
};

const email = (iso: string, data: Record<string, unknown>) =>
  log('EMAIL_SENT', iso, { recipientId: RECIPIENT.id, emailType: 'SIGNING_REQUEST', isResending: false, ...data });

describe('isCollaboratorResendLog', () => {
  it('counts the manual "Reenviar" (isResending) and the automatic reminders (REMINDER)', () => {
    expect(isCollaboratorResendLog(email('2026-12-07T10:00:00Z', { isResending: true }))).toBe(true);
    expect(isCollaboratorResendLog(email('2026-12-07T10:00:00Z', { emailType: 'REMINDER' }))).toBe(true);
  });

  it('does not count the first invitation, the signed copy or other events', () => {
    expect(isCollaboratorResendLog(email('2026-12-07T10:00:00Z', {}))).toBe(false);
    expect(isCollaboratorResendLog(email('2026-12-07T10:00:00Z', { emailType: 'DOCUMENT_COMPLETED' }))).toBe(false);
    expect(isCollaboratorResendLog(log('DOCUMENT_OPENED', '2026-12-07T10:00:00Z', { isResending: true }))).toBe(false);
  });
});

describe('summarizeCollaboratorActivity', () => {
  it('"Abriu em" is the first DOCUMENT_OPENED of that recipient, whatever the order', () => {
    const logs = [
      log('DOCUMENT_OPENED', '2026-12-07T12:00:00Z', { recipientId: 7 }),
      log('DOCUMENT_OPENED', '2026-12-07T11:00:00Z', { recipientId: 7 }),
      log('DOCUMENT_OPENED', '2026-12-07T09:00:00Z', { recipientId: 99 }),
      // Ver o documento ou passar o portão não é a abertura do link.
      log('DOCUMENT_VIEWED', '2026-12-07T10:30:00Z', { recipientId: 7 }),
    ];

    expect(summarizeCollaboratorActivity(logs, RECIPIENT.id).openedAt).toEqual(at('2026-12-07T11:00:00Z'));
  });

  it('never opened: empty', () => {
    expect(summarizeCollaboratorActivity([email('2026-12-07T10:00:00Z', {})], RECIPIENT.id)).toEqual({
      openedAt: null,
      resendCount: 0,
    });
  });

  it('"Reenvios" counts resends and reminders of that recipient only, never the first invitation', () => {
    const logs = [
      email('2026-12-07T10:00:00Z', {}),
      email('2026-12-07T11:00:00Z', { isResending: true }),
      email('2026-12-08T10:00:00Z', { emailType: 'REMINDER' }),
      email('2026-12-08T11:00:00Z', { recipientId: 99, isResending: true }),
      email('2026-12-09T10:00:00Z', { emailType: 'DOCUMENT_COMPLETED' }),
      // "true" em texto não é o booleano gravado pelo "Reenviar" (a consulta SQL também só aceita o booleano).
      email('2026-12-09T11:00:00Z', { isResending: 'true' }),
    ];

    expect(summarizeCollaboratorActivity(logs, RECIPIENT.id).resendCount).toBe(2);
  });

  it('the owner e-mail never counts, even when the user id equals the recipient id', () => {
    const logs = [
      email('2026-12-07T10:00:00Z', { recipientRole: 'OWNER', emailType: 'REMINDER' }),
      email('2026-12-07T11:00:00Z', { recipientRole: 'OWNER', isResending: true }),
    ];

    expect(summarizeCollaboratorActivity(logs, RECIPIENT.id).resendCount).toBe(0);
  });
});

describe('buildCollaboratorHistory', () => {
  it('maps each event to plain Portuguese, oldest first, with IP and browser only for what the person did', () => {
    const logs = [
      log('DOCUMENT_COMPLETED', '2026-12-07T10:20:00Z', { transactionId: 'tx' }),
      log('DOCUMENT_RECIPIENT_COMPLETED', '2026-12-07T10:19:00Z', { recipientId: 7, actionAuth: [] }, person),
      log('DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', '2026-12-07T10:18:00Z', { recipientId: 7 }, person),
      log('DOCUMENT_ACCESS_AUTH_2FA_FAILED', '2026-12-07T10:17:30Z', { recipientId: 7 }, person),
      log('DOCUMENT_ACCESS_AUTH_2FA_REQUESTED', '2026-12-07T10:17:00Z', { recipientId: 7 }, person),
      log('DOCUMENT_VIEWED', '2026-12-07T10:16:00Z', { recipientId: 7 }, person),
      log('REVALLE_IDENTITY_CONFIRMED', '2026-12-07T10:15:00Z', { cpfMasked: '***.533.447-**' }, person),
      log('REVALLE_IDENTITY_FAILED', '2026-12-07T10:14:00Z', { attempt: 1, cpfMasked: '***.718.364-**' }, person),
      log('REVALLE_TERM_ACCEPTED', '2026-12-07T10:13:00Z', { termVersion: '1' }, person),
      email('2026-12-07T10:12:00Z', { isResending: true }),
      log('DOCUMENT_OPENED', '2026-12-07T10:11:00Z', { recipientId: 7 }, person),
      email('2026-12-07T10:10:00Z', {}),
    ];

    const history = buildCollaboratorHistory(logs, RECIPIENT);

    expect(history.map((entry) => entry.label)).toEqual([
      'Convite enviado',
      'Abriu o link',
      'Convite reenviado',
      'Aceitou o termo',
      'CPF ou data de nascimento não conferem',
      'Confirmou CPF e data de nascimento',
      'Viu o documento',
      'Pediu o código',
      'Código errado',
      'Código confirmado',
      'Assinou',
      'Documento concluído',
    ]);

    const opened = history.find((entry) => entry.kind === 'LINK_OPENED');
    const invite = history.find((entry) => entry.kind === 'INVITE_SENT');

    expect(opened).toMatchObject({ ipAddress: '10.0.0.7', userAgent: person.userAgent });
    expect(invite).toMatchObject({ ipAddress: null, userAgent: null });
    expect(history.find((entry) => entry.kind === 'IDENTITY_FAILED')?.detail).toBe('Tentativa 1');
  });

  it('reminders, refusal with the reason, lock and unlock', () => {
    const history = buildCollaboratorHistory(
      [
        email('2026-12-07T10:00:00Z', { emailType: 'REMINDER' }),
        log('REVALLE_GATE_LOCKED', '2026-12-07T10:05:00Z', { reason: 'CODE_ATTEMPTS' }, person),
        log(
          'REVALLE_GATE_UNLOCKED',
          '2026-12-07T10:06:00Z',
          { unlockedBy: 'admin@revalle.com.br' },
          {
            email: 'admin@revalle.com.br',
            ipAddress: '10.9.9.9',
          },
        ),
        log(
          'DOCUMENT_RECIPIENT_REJECTED',
          '2026-12-07T10:07:00Z',
          { recipientId: 7, reason: '  Não concordo  com a cláusula 3 ' },
          person,
        ),
      ],
      RECIPIENT,
    );

    expect(history.map(({ label, detail }) => [label, detail])).toEqual([
      ['Lembrete enviado', null],
      ['Link bloqueado por segurança', 'Muitas tentativas do código'],
      ['Link desbloqueado pelo administrador', null],
      ['Recusou: Não concordo com a cláusula 3', null],
    ]);

    // O desbloqueio é do admin: nem o e-mail nem o IP dele aparecem.
    expect(JSON.stringify(history)).not.toContain('admin@revalle.com.br');
    expect(JSON.stringify(history)).not.toContain('10.9.9.9');
  });

  it('never carries field values, the code, the CPF, the birth date, tokens or links', () => {
    const history = buildCollaboratorHistory(
      [
        log('DOCUMENT_FIELD_INSERTED', '2026-12-07T10:00:00Z', {
          recipientId: 7,
          field: { type: 'SIGNATURE', data: 'data:image/png;base64,AAAA' },
        }),
        log('DOCUMENT_FIELD_INSERTED', '2026-12-07T10:00:01Z', {
          recipientId: 7,
          field: { type: 'TEXT', data: 'texto digitado' },
        }),
        log('DOCUMENT_FIELD_UNINSERTED', '2026-12-07T10:00:02Z', { field: 'TEXT', fieldId: '1' }),
        log('REVALLE_IDENTITY_FAILED', '2026-12-07T10:01:00Z', { attempt: 2, cpfMasked: '***.533.447-**' }),
        log('REVALLE_IDENTITY_CONFIRMED', '2026-12-07T10:02:00Z', { cpfMasked: '***.533.447-**' }),
        log('REVALLE_RECIPIENT_NAME_FROM_HR', '2026-12-07T10:03:00Z', { recipientId: 7, from: 'Ma', to: 'Maria' }),
        log('REVALLE_SEND_RECEIPT', '2026-12-07T10:04:00Z', { recipientId: 7, receiptId: 'rcpt' }),
        log('REVALLE_SIGNATURE_STAMPED', '2026-12-07T10:05:00Z', { recipientId: 7, signatureKind: 'IMAGE' }),
        log('DOCUMENT_CREATED', '2026-12-07T09:00:00Z', { title: 'Contrato' }),
        log('DOCUMENT_SENT', '2026-12-07T09:00:01Z', {}),
        log('RECIPIENT_CREATED', '2026-12-07T09:00:02Z', { recipientId: 7, recipientEmail: RECIPIENT.email }),
        log('FIELD_CREATED', '2026-12-07T09:00:03Z', { fieldRecipientId: 7 }),
        log('DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', '2026-12-07T10:06:00Z', { recipientId: 7, token: '123456' }),
        log('EMAIL_SENT', '2026-12-07T10:07:00Z', {
          recipientId: 7,
          emailType: 'SIGNING_REQUEST',
          isResending: false,
          signingUrl: 'https://x/sign/tok_secret',
        }),
      ],
      RECIPIENT,
    );

    const json = JSON.stringify(history);

    expect(history.map((entry) => entry.kind)).toEqual([
      'IDENTITY_FAILED',
      'IDENTITY_CONFIRMED',
      'CODE_CONFIRMED',
      'INVITE_SENT',
    ]);

    for (const secret of ['base64', 'texto digitado', '533.447', '123456', 'tok_secret', 'rcpt', 'Maria', 'IMAGE']) {
      expect(json).not.toContain(secret);
    }
  });

  it('only the events of that person: other recipients and gate events of another e-mail stay out', () => {
    const history = buildCollaboratorHistory(
      [
        log('DOCUMENT_OPENED', '2026-12-07T10:00:00Z', { recipientId: 99 }),
        email('2026-12-07T10:01:00Z', { recipientId: 99 }),
        log('REVALLE_TERM_ACCEPTED', '2026-12-07T10:02:00Z', { termVersion: '1' }, { email: 'outro@revalle.com.br' }),
        log('REVALLE_TERM_ACCEPTED', '2026-12-07T10:03:00Z', { termVersion: '1' }, { email: 'MARIA@revalle.com.br' }),
      ],
      RECIPIENT,
    );

    expect(history.map((entry) => entry.at)).toEqual([at('2026-12-07T10:03:00Z')]);
  });

  it('"Trocar e-mail" shows old, new and who changed; gate events of the old e-mail stay with the person', () => {
    const changed = { ...RECIPIENT, email: 'maria.nova@gmail.com' };
    const emailChange = (iso: string, recipientId: number, from: string, to: string) =>
      log(
        'RECIPIENT_UPDATED',
        iso,
        { recipientId, changes: [{ type: 'EMAIL', from, to }] },
        { name: 'Ana do DP', email: 'ana@revalle.com.br', ...person },
      );

    const history = buildCollaboratorHistory(
      [
        log('REVALLE_TERM_ACCEPTED', '2026-12-07T10:00:00Z', {}, { email: 'maria@revalle.com.br' }),
        emailChange('2026-12-07T11:00:00Z', 7, 'maria@revalle.com.br', 'maria.nova@gmail.com'),
        // Mudou o nome, não o e-mail; e a troca de outra pessoa.
        log('RECIPIENT_UPDATED', '2026-12-07T11:01:00Z', {
          recipientId: 7,
          changes: [{ type: 'NAME', from: 'a', to: 'b' }],
        }),
        emailChange('2026-12-07T11:02:00Z', 99, 'x@revalle.com.br', 'y@revalle.com.br'),
        log('REVALLE_TERM_ACCEPTED', '2026-12-07T11:03:00Z', {}, { email: 'outro@revalle.com.br' }),
      ],
      changed,
    );

    expect(history.map(({ kind, detail, ipAddress }) => [kind, detail, ipAddress])).toEqual([
      ['TERM_ACCEPTED', null, null],
      ['EMAIL_CHANGED', 'De maria@revalle.com.br para maria.nova@gmail.com · por Ana do DP', null],
    ]);
    expect(COLLABORATOR_HISTORY_LOG_TYPES).toContain('RECIPIENT_UPDATED');
  });

  it("the completed e-mail of the owner is not the person's, even with the same id", () => {
    const history = buildCollaboratorHistory(
      [
        email('2026-12-07T10:00:00Z', { recipientRole: 'OWNER', emailType: 'DOCUMENT_COMPLETED' }),
        email('2026-12-07T10:01:00Z', { recipientRole: 'SIGNER', emailType: 'DOCUMENT_COMPLETED' }),
      ],
      RECIPIENT,
    );

    expect(history.map((entry) => [entry.kind, entry.at.toISOString()])).toEqual([
      ['SIGNED_COPY_SENT', '2026-12-07T10:01:00.000Z'],
    ]);
  });

  it('reloads every 20 minutes: a new view appears 30 minutes after the last one shown', () => {
    const history = buildCollaboratorHistory(
      ['10:00', '10:20', '10:40', '11:00', '11:20'].map((time) =>
        log('DOCUMENT_VIEWED', `2026-12-07T${time}:00Z`, { recipientId: 7 }),
      ),
      RECIPIENT,
    );

    expect(history.map(({ kind, at: when }) => [kind, when.toISOString().slice(11, 16)])).toEqual([
      ['DOCUMENT_VIEWED', '10:00'],
      ['DOCUMENT_VIEWED_AGAIN', '10:40'],
      ['DOCUMENT_VIEWED_AGAIN', '11:20'],
    ]);
  });

  it('repeated views of the document collapse: shown again only after 30 minutes', () => {
    const history = buildCollaboratorHistory(
      [
        log('DOCUMENT_VIEWED', '2026-12-07T10:00:00Z', { recipientId: 7 }),
        log('DOCUMENT_VIEWED', '2026-12-07T10:05:00Z', { recipientId: 7 }),
        log('DOCUMENT_VIEWED', '2026-12-07T10:20:00Z', { recipientId: 7 }),
        log('DOCUMENT_VIEWED', '2026-12-07T11:30:00Z', { recipientId: 7 }),
      ],
      RECIPIENT,
    );

    expect(history.map(({ label, at: when }) => [label, when.toISOString()])).toEqual([
      ['Viu o documento', '2026-12-07T10:00:00.000Z'],
      ['Abriu o documento de novo', '2026-12-07T11:30:00.000Z'],
    ]);
  });

  it('the query list covers every event that can appear', () => {
    expect(COLLABORATOR_HISTORY_LOG_TYPES).toContain('DOCUMENT_OPENED');
    expect(COLLABORATOR_HISTORY_LOG_TYPES).toContain('EMAIL_SENT');
    expect(COLLABORATOR_HISTORY_LOG_TYPES).not.toContain('DOCUMENT_FIELD_INSERTED');
  });
});

describe('buildCollaboratorCsv', () => {
  const base = {
    name: 'Ana',
    email: 'a@revalle.com.br',
    cpf: '39053344705',
    status: 'SIGNED' as const,
    failureCode: null,
    queuedAt: at('2026-12-07T12:00:00Z'),
    sentAt: at('2026-12-07T13:00:00Z'),
    openedAt: at('2026-12-07T13:10:00Z'),
    signedAt: at('2026-12-07T13:20:00Z'),
    rejectedAt: null,
    resendCount: 1,
    failedAt: null,
    costCenter: '[JUAZEIRO] - Entrega',
  };

  it('the thirteen columns, BOM, semicolons, masked CPF and Bahia time', () => {
    const csv = buildCollaboratorCsv([base]);

    expect(csv).toBe(
      '\uFEFFnome;e-mail;CPF;situação;entrou na fila em;enviado em;abriu em;assinou em;recusou em;reenvios;falhou em;motivo da falha;centro de custo\r\n' +
        'Ana;a@revalle.com.br;***.533.447-**;Assinado;07/12/2026 09:00;07/12/2026 10:00;07/12/2026 10:10;07/12/2026 10:20;;1;;;[JUAZEIRO] - Entrega\r\n',
    );
  });

  it('failure date and reason in their own columns; v.21 rows without CPF; formulas neutralised', () => {
    const csv = buildCollaboratorCsv([
      {
        ...base,
        name: '=HYPERLINK("x")',
        cpf: null,
        costCenter: null,
        status: 'FAILED',
        failureCode: 'INVALID_BODY',
        sentAt: null,
        openedAt: null,
        signedAt: null,
        resendCount: 0,
        failedAt: at('2026-12-07T14:00:00Z'),
      },
      { ...base, email: '+cmd@revalle.com.br', status: 'REJECTED', signedAt: null, rejectedAt: base.signedAt },
    ]);

    const lines = csv
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');

    expect(lines[1]).toBe(
      `"'=HYPERLINK(""x"")";a@revalle.com.br;;Falhou;07/12/2026 09:00;;;;;0;07/12/2026 11:00;E-mail recusado;`,
    );
    expect(lines[2]).toBe(
      `Ana;'+cmd@revalle.com.br;***.533.447-**;Recusado;07/12/2026 09:00;07/12/2026 10:00;07/12/2026 10:10;;07/12/2026 10:20;1;;;[JUAZEIRO] - Entrega`,
    );
    expect(csv).not.toMatch(/39053344705|390\.533\.447-05/);
  });
});
