import { describe, expect, it } from 'vitest';

import {
  bulkResendPlan,
  confirmationRetryAt,
  isConfirmationResendTooSoon,
  REVALLE_CONFIRMATION_RETRY_DELAYS_MIN,
  signupEmailState,
  signupTokenExpiresAt,
} from './signup-confirmation';

const NOW = new Date('2026-12-23T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60 * 1000);

describe('confirmação de conta', () => {
  it('o link vale 24 horas', () => {
    expect(signupTokenExpiresAt(NOW).toISOString()).toBe('2026-12-24T12:00:00.000Z');
  });

  it('um e-mail a cada 2 minutos por conta', () => {
    expect(isConfirmationResendTooSoon(null, NOW)).toBe(false);
    expect(isConfirmationResendTooSoon(minutesAgo(1), NOW)).toBe(true);
    expect(isConfirmationResendTooSoon(minutesAgo(2), NOW)).toBe(false);
  });

  it('nova tentativa depois de falha: espera crescente que cobre uma queda de 2 horas, e depois desiste', () => {
    expect(confirmationRetryAt(1, NOW)?.toISOString()).toBe('2026-12-23T12:02:00.000Z');
    expect(confirmationRetryAt(2, NOW)?.toISOString()).toBe('2026-12-23T12:05:00.000Z');

    const totalMinutes = REVALLE_CONFIRMATION_RETRY_DELAYS_MIN.reduce((sum, delay) => sum + delay, 0);

    expect(totalMinutes).toBeGreaterThan(4 * 60);
    expect(confirmationRetryAt(REVALLE_CONFIRMATION_RETRY_DELAYS_MIN.length + 1, NOW)).toBeNull();
    expect(confirmationRetryAt(0, NOW)).toBeNull();
  });

  it('ritmo do "Reenviar para todos": 1 por minuto sem limite; com limite, o que sobra da reserva, até 5 por minuto', () => {
    expect(bulkResendPlan(40, null)).toEqual({ perHour: 60, secondsBetween: 60, minutes: 40 });
    // 200 por hora - 50 de reserva = 150 por hora: um a cada 24 s, 40 em 16 min.
    expect(bulkResendPlan(40, 200)).toEqual({ perHour: 150, secondsBetween: 24, minutes: 16 });
    // Limite alto: no máximo 5 por minuto (300 por hora).
    expect(bulkResendPlan(600, 5000).perHour).toBe(300);
    expect(bulkResendPlan(0, null).minutes).toBe(0);
  });

  it('etapa do e-mail de confirmação: na fila, enviado, falhou ou nenhum', () => {
    const base = { lastSentAt: null, lastFailedAt: null, jobRunning: false, queuedForResend: false };

    expect(signupEmailState(base)).toBe('NONE');
    expect(signupEmailState({ ...base, jobRunning: true, lastSentAt: minutesAgo(5) })).toBe('QUEUED');
    expect(signupEmailState({ ...base, lastSentAt: minutesAgo(5) })).toBe('SENT');
    // Falhou depois do último que saiu: falhou (mesmo na fila do "Reenviar para todos").
    expect(
      signupEmailState({ ...base, lastSentAt: minutesAgo(30), lastFailedAt: minutesAgo(5), queuedForResend: true }),
    ).toBe('FAILED');
    // Saiu um depois da falha: enviado.
    expect(signupEmailState({ ...base, lastSentAt: minutesAgo(1), lastFailedAt: minutesAgo(5) })).toBe('SENT');
    expect(signupEmailState({ ...base, lastSentAt: minutesAgo(10), queuedForResend: true })).toBe('QUEUED');
  });
});
