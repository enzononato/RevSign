import { describe, expect, it } from 'vitest';

import {
  capBatchByAllowance,
  countMailRecipients,
  revalleBulkEmailAllowance,
  revalleRemindersPerMinute,
  revalleSendBucket,
  revalleSmtpPerHour,
  revalleSmtpPoolOptions,
  smtpErrorCode,
} from './smtp-budget';

describe('limite de e-mails por hora do SMTP', () => {
  it('sem o valor (ou com valor inválido) não há limite: o lote fica como antes', () => {
    for (const raw of [undefined, null, '', '  ', 'abc', '0', '-5']) {
      expect(revalleSmtpPerHour(raw)).toBeNull();
    }

    expect(revalleBulkEmailAllowance(null, 999)).toBeNull();
    expect(capBatchByAllowance(3, null)).toBe(3);
  });

  it('os envios em massa usam o limite menos a reserva de 25% e o que já saiu na última hora', () => {
    expect(revalleSmtpPerHour(' 400 ')).toBe(400);
    // 400 - 100 (reserva) - 250 enviados = 50.
    expect(revalleBulkEmailAllowance(400, 250)).toBe(50);
    // Reserva arredondada para cima: 10 → 3.
    expect(revalleBulkEmailAllowance(10, 0)).toBe(7);
    // Limite gasto: nada de massa, nunca negativo.
    expect(revalleBulkEmailAllowance(400, 1000)).toBe(0);
    expect(capBatchByAllowance(5, 2)).toBe(2);
    expect(capBatchByAllowance(1, 0)).toBe(0);
  });

  it('conta cada destinatário (Para, Cc e Cco), no mínimo 1', () => {
    expect(countMailRecipients({ to: 'a@x.com' })).toBe(1);
    expect(countMailRecipients({ to: ['a@x.com', { address: 'b@x.com' }], cc: 'c@x.com, d@x.com', bcc: [] })).toBe(4);
    expect(countMailRecipients({})).toBe(1);
  });

  it('agrupa os envios pelo minuto', () => {
    expect(revalleSendBucket(new Date('2026-12-22T17:14:37.123Z')).toISOString()).toBe('2026-12-22T17:14:00.000Z');
  });
});

describe('conexões com o SMTP', () => {
  const read = (values: Record<string, string>) => (name: string) => values[name];

  it('por padrão reaproveita no máximo 2 conexões, desiste da conexão em 30 s e não limita o ritmo', () => {
    expect(revalleSmtpPoolOptions(read({}))).toEqual({
      pool: true,
      maxConnections: 2,
      maxMessages: 100,
      connectionTimeout: 30_000,
      greetingTimeout: 30_000,
    });
  });

  it('aceita o número de conexões e o ritmo por minuto, e desliga com NEXT_PRIVATE_REVALLE_SMTP_POOL=false', () => {
    expect(
      revalleSmtpPoolOptions(
        read({ NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS: '1', NEXT_PRIVATE_REVALLE_SMTP_RATE_PER_MINUTE: '20' }),
      ),
    ).toMatchObject({ maxConnections: 1, rateDelta: 60_000, rateLimit: 20 });
    expect(revalleSmtpPoolOptions(read({ NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS: 'x' }))?.maxConnections).toBe(2);
    expect(revalleSmtpPoolOptions(read({ NEXT_PRIVATE_REVALLE_SMTP_POOL: 'FALSE' }))).toBeNull();
  });

  it('lembretes: 2 por minuto por padrão', () => {
    expect(revalleRemindersPerMinute(undefined)).toBe(2);
    expect(revalleRemindersPerMinute('6')).toBe(6);
    expect(revalleRemindersPerMinute('0')).toBe(2);
  });

  it('o código da falha vai limpo para o log, nunca a mensagem', () => {
    expect(smtpErrorCode(Object.assign(new Error('connect ETIMEDOUT 1.2.3.4:465'), { code: 'ETIMEDOUT' }))).toBe(
      'ETIMEDOUT',
    );
    expect(smtpErrorCode({ code: 'e-auth <x@y.com>' })).toBe('EAUTHXYCOM');
    expect(smtpErrorCode(new Error('sem código'))).toBe('UNKNOWN');
  });
});
