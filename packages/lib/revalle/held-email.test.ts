import { describe, expect, it } from 'vitest';

import { decideHeldCompletion, decideHeldInvite } from './held-email';

const now = new Date('2026-12-29T12:00:00.000Z');

const invite = {
  heldEmail: 'Maria@revalle.com.br',
  isPending: true,
  isPaused: false,
  sentSince: false,
  recipient: { email: 'maria@revalle.com.br', role: 'SIGNER', signingStatus: 'NOT_SIGNED', expiresAt: null },
  now,
};

const person = (fields: Partial<(typeof invite)['recipient']> & { expiresAt?: Date | null }) => ({
  ...invite,
  recipient: { ...invite.recipient, ...fields },
});

describe('decideHeldInvite', () => {
  it.each([
    ['nada mudou', invite, { action: 'SEND' }],
    ['documento cancelado, recusado ou excluído', { ...invite, isPending: false }, 'NOT_PENDING'],
    ['a pessoa já concluiu', person({ signingStatus: 'SIGNED' }), 'DONE'],
    ['a pessoa recusou', person({ signingStatus: 'REJECTED' }), 'DONE'],
    ['alguém reenviou à mão', { ...invite, sentSince: true }, 'ALREADY_SENT'],
    ['reenviado ao e-mail novo', { ...person({ email: 'nova@revalle.com.br' }), sentSince: true }, 'ALREADY_SENT'],
    ['o e-mail mudou', person({ email: 'nova@revalle.com.br' }), 'EMAIL_CHANGED'],
    ['o link venceu', person({ expiresAt: new Date(now.getTime() - 1) }), 'LINK_EXPIRED'],
    ['contrato pausado', { ...invite, isPaused: true }, { action: 'WAIT' }],
  ])('%s', (_name, input, expected) => {
    expect(decideHeldInvite(input)).toMatchObject(typeof expected === 'string' ? { reason: expected } : expected);
  });
});

describe('decideHeldCompletion', () => {
  const base = { heldEmail: 'a@b.com', isCompleted: true, sentSince: false, currentEmail: 'A@b.com' };

  it('manda uma vez, para o mesmo e-mail', () => {
    expect(decideHeldCompletion(base)).toEqual({ action: 'SEND' });
    expect(decideHeldCompletion({ ...base, sentSince: true })).toMatchObject({ action: 'DROP' });
    expect(decideHeldCompletion({ ...base, isCompleted: false })).toMatchObject({ action: 'DROP' });
    expect(decideHeldCompletion({ ...base, currentEmail: null })).toMatchObject({ action: 'DROP' });
    expect(decideHeldCompletion({ ...base, currentEmail: 'c@d.com' })).toMatchObject({ reason: 'EMAIL_CHANGED' });
  });
});
