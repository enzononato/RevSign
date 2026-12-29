import { describe, expect, it } from 'vitest';

import {
  classifyEmailFailure,
  describeEmailDownCounts,
  type EmailHealthState,
  emailProbeDelayMs,
  HEALTHY_EMAIL_STATE,
  nextStateAfterFailure,
  nextStateAfterRefusal,
} from './email-health';

const START = new Date('2026-12-29T12:00:00.000Z');
const later = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const failWith = (fields: Record<string, unknown>, message = 'x') => Object.assign(new Error(message), fields);

describe('classifyEmailFailure', () => {
  it.each([
    [failWith({ code: 'ESOCKET', syscall: 'connect' }, 'connect ECONNREFUSED 10.0.0.1:465'), 'CONNECTION', true],
    [failWith({ code: 'ETIMEDOUT', command: 'CONN' }, 'Connection timeout'), 'CONNECTION', true],
    [failWith({ code: 'ETIMEDOUT', command: 'CONN' }, 'Greeting never received'), 'CONNECTION', true],
    [failWith({ code: 'EDNS', syscall: 'getaddrinfo' }, 'getaddrinfo ENOTFOUND mail'), 'CONNECTION', true],
    [failWith({ code: 'EPROTOCOL' }, 'Invalid greeting. response=421 busy'), 'CONNECTION', true],
    [failWith({}, 'Unexpected socket close'), 'CONNECTION', true],
    // Na dúvida: a conexão caiu com a mensagem talvez entregue.
    [failWith({ code: 'ETIMEDOUT', command: 'CONN' }, 'Timeout'), 'CONNECTION', false],
    [failWith({ code: 'ECONNECTION', command: 'CONN' }, 'Connection closed unexpectedly'), 'CONNECTION', false],
    [failWith({ code: 'ESOCKET', syscall: 'read' }, 'read ECONNRESET'), 'CONNECTION', false],
    [failWith({ code: 'EAUTH', responseCode: 535 }, 'Invalid login'), 'AUTH', true],
    [failWith({ code: 'EAUTH', responseCode: 454 }, 'Temporary authentication failure'), 'CONNECTION', true],
    [failWith({ code: 'EENVELOPE', responseCode: 550 }, 'No such user'), 'REJECTED', false],
    [failWith({ code: 'EMESSAGE', responseCode: 554 }, 'Message failed'), 'REJECTED', false],
    [failWith({ code: 'REVALLE_EMAIL_DOWN', kind: 'AUTH' }), 'AUTH', true],
    [failWith({ code: 'REVALLE_EMAIL_DOWN', kind: 'CONNECTION' }), 'CONNECTION', true],
    [new Error('template quebrado'), 'OTHER', false],
    [null, 'OTHER', false],
  ])('%s -> %s, certeza de que não saiu: %s', (error, kind, neverDelivered) => {
    expect(classifyEmailFailure(error)).toEqual({ kind, neverDelivered });
  });
});

const fail = (state: EmailHealthState, at: Date, source: 'SEND' | 'PROBE' = 'SEND') =>
  nextStateAfterFailure(state, { kind: 'CONNECTION', source, at });

describe('nextStateAfterFailure', () => {
  it('um tropeço isolado, mesmo com vários e-mails juntos, não acende o aviso', () => {
    let state = HEALTHY_EMAIL_STATE;

    for (let index = 0; index < 10; index += 1) {
      state = fail(state, later(index));
    }

    expect(state).toMatchObject({ downSince: null, downKind: null, failedSends: 10 });
    expect(state.nextProbeAt).toEqual(later(45));
  });

  it('acende na 3ª falha com 2 minutos, desde a primeira, e espaça as tentativas', () => {
    let state = fail(HEALTHY_EMAIL_STATE, later(0));

    state = fail(state, later(60), 'PROBE');
    expect(state).toMatchObject({ downSince: null, nextProbeAt: later(105) });

    state = fail(state, later(120), 'PROBE');
    expect(state).toMatchObject({ downSince: START, downKind: 'CONNECTION', failedSends: 1, probes: 0 });
    expect(state.nextProbeAt).toEqual(later(120 + 2 * 60));

    state = fail(state, later(300), 'PROBE');
    expect(state.nextProbeAt).toEqual(later(300 + 5 * 60));

    // Um envio que já estava no ar não empurra nem adianta a próxima tentativa.
    expect(fail(state, later(310)).nextProbeAt).toEqual(state.nextProbeAt);
    expect([0, 1, 2, 3, 40].map((probes) => emailProbeDelayMs(probes) / 60_000)).toEqual([2, 5, 10, 15, 15]);
  });

  it('senha recusada: na 2ª vez acende e não tenta mais sozinho', () => {
    const auth = { kind: 'AUTH', source: 'SEND' } as const;
    const first = nextStateAfterFailure(HEALTHY_EMAIL_STATE, { ...auth, at: later(0) });

    expect(first).toMatchObject({ downSince: null, nextProbeAt: later(45) });

    const second = nextStateAfterFailure(first, { ...auth, source: 'PROBE', at: later(60) });

    expect(second).toMatchObject({ downSince: START, downKind: 'AUTH', nextProbeAt: null });

    // O teste do administrador não alcançou o servidor: volta a ser queda de conexão, com tentativas.
    expect(fail(second, later(600), 'PROBE')).toMatchObject({ downKind: 'CONNECTION', downSince: START });
    expect(fail(second, later(600), 'PROBE').nextProbeAt).not.toBeNull();
  });

  it('o envio recusado na hora só soma no aviso', () => {
    const state = { ...HEALTHY_EMAIL_STATE, failedSends: 4, downSince: START, connectionFailures: 3 };

    expect(nextStateAfterRefusal(state)).toEqual({ ...state, failedSends: 5 });
  });
});

describe('describeEmailDownCounts', () => {
  it('singular, plural e sem fila', () => {
    expect(describeEmailDownCounts({ failedSends: 1, waitingInvites: 0, waitingCopies: 0 })).toBe(
      '1 envio não saiu até agora.',
    );
    expect(describeEmailDownCounts({ failedSends: 5, waitingInvites: 1, waitingCopies: 0 })).toBe(
      '5 envios não saíram até agora. 1 convite está na fila e sai sozinho quando voltar.',
    );
    expect(describeEmailDownCounts({ failedSends: 5, waitingInvites: 3, waitingCopies: 1 })).toBe(
      '5 envios não saíram até agora. 3 convites e 1 aviso de conclusão estão na fila e saem sozinhos quando voltar.',
    );
  });
});
