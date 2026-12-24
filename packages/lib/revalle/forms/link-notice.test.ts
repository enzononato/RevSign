import { describe, expect, it } from 'vitest';

import { exceedsFormEmailLimits } from './email-code';
import {
  FORM_LINK_PER_ADDRESS_LIMITS,
  FORM_LINK_PER_FORM_LIMITS,
  FORM_LINK_PER_PERSON_LIMITS,
  FORM_LINK_PER_SENDER_LIMITS,
  formLinkNoticeMessage,
  formLinkSweepBatchSize,
  isFormLinkRecent,
  isFormLinkSmtpExhausted,
  planFormLinkBulk,
} from './link-notice';

// v.63: "Reenviar o link" e "Avisar quem falta".
const NOW = new Date('2026-12-24T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const HOUR = 60 * 60 * 1000;

describe('limite por pessoa: 1 link em 24 h em cada formulário', () => {
  it('o segundo em 24 h passa do limite; depois de 24 h, não', () => {
    expect(exceedsFormEmailLimits([NOW], FORM_LINK_PER_PERSON_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([ago(23 * HOUR), NOW], FORM_LINK_PER_PERSON_LIMITS, NOW)).toBe(true);
    expect(exceedsFormEmailLimits([ago(25 * HOUR), NOW], FORM_LINK_PER_PERSON_LIMITS, NOW)).toBe(false);
  });

  it('v.64: o link tem o próprio limite por endereço, 3 por dia (somando os formulários)', () => {
    const three = [1, 5, 20].map((hours) => ago(hours * HOUR));

    expect(exceedsFormEmailLimits([...three.slice(1), NOW], FORM_LINK_PER_ADDRESS_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...three, NOW], FORM_LINK_PER_ADDRESS_LIMITS, NOW)).toBe(true);
    expect(exceedsFormEmailLimits([ago(25 * HOUR), ...three.slice(1), NOW], FORM_LINK_PER_ADDRESS_LIMITS, NOW)).toBe(
      false,
    );
  });

  it('"Avisado" conta como recente por 24 h', () => {
    expect(isFormLinkRecent(ago(HOUR), NOW)).toBe(true);
    expect(isFormLinkRecent(ago(24 * HOUR + 1), NOW)).toBe(false);
    expect(isFormLinkRecent(null, NOW)).toBe(false);
  });
});

describe('planFormLinkBulk', () => {
  it('pula quem está sem e-mail no Sólides e quem recebeu há pouco (ou está na fila), e conta os dois', () => {
    const plan = planFormLinkBulk(
      [
        { cpf: 'a', email: 'a@x.com', lastSentAt: null },
        { cpf: 'b', email: null, lastSentAt: null },
        { cpf: 'c', email: 'c@x.com', lastSentAt: ago(2 * HOUR) },
        { cpf: 'd', email: 'd@x.com', lastSentAt: ago(30 * HOUR) },
        { cpf: 'e', email: null, lastSentAt: ago(HOUR) },
        { cpf: 'f', email: 'f@x.com', lastSentAt: null, queued: true },
      ],
      NOW,
    );

    expect(plan).toEqual({ toSend: ['a', 'd'], withoutEmail: 2, recent: 2 });
  });

  it('ninguém com e-mail: nada a mandar', () => {
    expect(planFormLinkBulk([{ cpf: 'b', email: null, lastSentAt: null }], NOW)).toEqual({
      toSend: [],
      withoutEmail: 1,
      recent: 0,
    });
  });
});

describe('formLinkNoticeMessage', () => {
  it('título, link, prazo e "se não foi você quem pediu, ignore"; nunca um código', () => {
    const message = formLinkNoticeMessage({
      title: 'Pesquisa de clima',
      url: 'https://revsign.test/f/ABCDEFGHJK',
      closesAt: new Date('2026-12-30T21:00:00.000Z'),
    });

    expect(message.subject).toBe('Pesquisa de clima — responda pelo link');
    expect(message.link.href).toBe('https://revsign.test/f/ABCDEFGHJK');
    expect(message.paragraphs.join(' ')).toContain('Prazo: até 30/12/2026');
    expect(message.paragraphs.at(-1)).toBe('Se não foi você quem pediu, ignore este e-mail.');
    expect('code' in message).toBe(false);
  });

  it('sem prazo, sem a linha do prazo', () => {
    const message = formLinkNoticeMessage({ title: 'T', url: 'u', closesAt: null });

    expect(message.paragraphs.some((paragraph) => paragraph.startsWith('Prazo'))).toBe(false);
  });
});

describe('v.64: "Reenviar o link" na hora tem limite por quem manda e por formulário', () => {
  const inLastHour = (count: number) => Array.from({ length: count }, (_, i) => ago((i + 1) * 30 * 1000));

  it('30 por hora de cada pessoa que manda', () => {
    expect(exceedsFormEmailLimits([...inLastHour(29), NOW], FORM_LINK_PER_SENDER_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...inLastHour(30), NOW], FORM_LINK_PER_SENDER_LIMITS, NOW)).toBe(true);
    expect(
      exceedsFormEmailLimits([...inLastHour(30).map(() => ago(2 * HOUR)), NOW], FORM_LINK_PER_SENDER_LIMITS, NOW),
    ).toBe(false);
  });

  it('60 por hora em cada formulário, somando todos que mandam', () => {
    expect(exceedsFormEmailLimits([...inLastHour(59), NOW], FORM_LINK_PER_FORM_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...inLastHour(60), NOW], FORM_LINK_PER_FORM_LIMITS, NOW)).toBe(true);
  });

  it('sem sobra no SMTP (com limite por hora), recusa; sem limite configurado, segue', () => {
    expect(isFormLinkSmtpExhausted(0)).toBe(true);
    expect(isFormLinkSmtpExhausted(-3)).toBe(true);
    expect(isFormLinkSmtpExhausted(1)).toBe(false);
    expect(isFormLinkSmtpExhausted(null)).toBe(false);
  });
});

describe('v.64: formLinkSweepBatchSize (o ritmo dividido com a confirmação de conta)', () => {
  const pace = { perMinuteDefault: 1, perMinuteMax: 5 };

  it('sem limite por hora: 1 por minuto para as duas filas juntas', () => {
    expect(formLinkSweepBatchSize({ allowance: null, alreadyUsed: 0, ...pace })).toBe(1);
    expect(formLinkSweepBatchSize({ allowance: null, alreadyUsed: 1, ...pace })).toBe(0);
    expect(formLinkSweepBatchSize({ allowance: null, alreadyUsed: 3, ...pace })).toBe(0);
  });

  it('com limite: até 5, só com o que sobra depois da confirmação', () => {
    expect(formLinkSweepBatchSize({ allowance: 10, alreadyUsed: 0, ...pace })).toBe(5);
    expect(formLinkSweepBatchSize({ allowance: 3, alreadyUsed: 2, ...pace })).toBe(1);
    expect(formLinkSweepBatchSize({ allowance: 1, alreadyUsed: 2, ...pace })).toBe(0);
  });
});
