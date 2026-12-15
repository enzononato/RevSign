import { describe, expect, it } from 'vitest';

import {
  collaboratorDocStatus,
  collaboratorEmailNotSentHint,
  isCollaboratorEmailNotSent,
  REVALLE_COLLABORATOR_STATUS_LABELS,
  REVALLE_EMAIL_MAX_RETRIES,
  revalleBulkSendGapMs,
} from './collaborator-contract';

// REVALLE (v.47): convite "enviado" cujo e-mail não saiu, e os envios espalhados pelo minuto.

const NOW = new Date('2026-12-15T18:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60 * 1000);

describe('revalleBulkSendGapMs', () => {
  it('no wait for zero or one send', () => {
    expect(revalleBulkSendGapMs(0)).toBe(0);
    expect(revalleBulkSendGapMs(1)).toBe(0);
    expect(revalleBulkSendGapMs(Number.NaN)).toBe(0);
  });

  it('spreads the sends of a minute over 40 seconds, at most 3 seconds apart', () => {
    expect(revalleBulkSendGapMs(2)).toBe(3000);
    expect(revalleBulkSendGapMs(22)).toBe(1818);
    expect(revalleBulkSendGapMs(200)).toBe(200);

    // 1.300 por hora = 21 ou 22 por minuto: tudo começa antes de 40 s.
    for (const count of [2, 5, 13, 22, 50, 200]) {
      expect((count - 1) * revalleBulkSendGapMs(count)).toBeLessThan(40_000);
    }
  });
});

describe('isCollaboratorEmailNotSent', () => {
  it('only when the person was never e-mailed and the send is at least 15 minutes old', () => {
    expect(isCollaboratorEmailNotSent({ sendStatus: 'NOT_SENT', sentAt: minutesAgo(15), now: NOW })).toBe(true);
    expect(isCollaboratorEmailNotSent({ sendStatus: 'NOT_SENT', sentAt: minutesAgo(14), now: NOW })).toBe(false);
    expect(isCollaboratorEmailNotSent({ sendStatus: 'SENT', sentAt: minutesAgo(120), now: NOW })).toBe(false);
    expect(isCollaboratorEmailNotSent({ sendStatus: 'NOT_SENT', sentAt: null, now: NOW })).toBe(false);
    expect(isCollaboratorEmailNotSent({ sendStatus: undefined, sentAt: minutesAgo(120), now: NOW })).toBe(false);
  });
});

describe('collaboratorDocStatus with the e-mail state (v.47)', () => {
  const sent = (overrides: Partial<Parameters<typeof collaboratorDocStatus>[0]>) =>
    collaboratorDocStatus({
      queueStatus: 'SENT',
      signingStatus: 'NOT_SIGNED',
      readStatus: 'NOT_OPENED',
      sendStatus: 'NOT_SENT',
      sentAt: minutesAgo(60),
      now: NOW,
      ...overrides,
    });

  it('"E-mail não saiu" for a sent invite whose e-mail never went out', () => {
    expect(sent({})).toBe('EMAIL_NOT_SENT');
    expect(REVALLE_COLLABORATOR_STATUS_LABELS.EMAIL_NOT_SENT).toBe('E-mail não saiu');
  });

  it('stays "Enviado" while the e-mail job may still be running, or once it went out', () => {
    expect(sent({ sentAt: minutesAgo(5) })).toBe('SENT');
    expect(sent({ sendStatus: 'SENT' })).toBe('SENT');
  });

  it('what the person did wins over the e-mail state', () => {
    expect(sent({ readStatus: 'OPENED' })).toBe('OPENED');
    expect(sent({ signingStatus: 'SIGNED' })).toBe('SIGNED');
    expect(sent({ signingStatus: 'REJECTED' })).toBe('REJECTED');
  });

  it('other queue states are unchanged', () => {
    expect(sent({ queueStatus: 'QUEUED' })).toBe('QUEUED');
    expect(sent({ queueStatus: 'FAILED' })).toBe('FAILED');
    expect(sent({ queueStatus: 'ENDED' })).toBe('ENDED');
  });

  it('without the e-mail state (v.21 panel), stays "Enviado"', () => {
    expect(collaboratorDocStatus({ queueStatus: 'SENT', signingStatus: 'NOT_SIGNED', readStatus: 'NOT_OPENED' })).toBe(
      'SENT',
    );
  });
});

describe('collaboratorEmailNotSentHint', () => {
  it('says RevSign retries by itself while tries remain', () => {
    expect(collaboratorEmailNotSentHint({ emailRetries: 0, paused: false })).toBe('O RevSign tenta de novo sozinho.');
    expect(collaboratorEmailNotSentHint({ emailRetries: REVALLE_EMAIL_MAX_RETRIES - 1, paused: false })).toBe(
      'O RevSign tenta de novo sozinho.',
    );
  });

  it('paused contract: retries after resuming', () => {
    expect(collaboratorEmailNotSentHint({ emailRetries: 1, paused: true })).toBe(
      'O RevSign tenta de novo sozinho quando o envio for retomado.',
    );
  });

  it('after 5 tries, only "Reenviar"', () => {
    expect(collaboratorEmailNotSentHint({ emailRetries: REVALLE_EMAIL_MAX_RETRIES, paused: false })).toBe(
      'O RevSign já tentou de novo 5 vezes. Use Reenviar.',
    );
  });
});
