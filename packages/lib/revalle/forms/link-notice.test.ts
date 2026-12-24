import { describe, expect, it } from 'vitest';

import { exceedsFormEmailLimits, FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS } from './email-code';
import { FORM_LINK_PER_PERSON_LIMITS, formLinkNoticeMessage, isFormLinkRecent, planFormLinkBulk } from './link-notice';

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

  it('o limite por endereço da v.61 continua o mesmo (5 por hora, 10 por dia)', () => {
    const fiveThisHour = [1, 2, 3, 4, 5].map((minutes) => ago(minutes * 60 * 1000));

    expect(exceedsFormEmailLimits([...fiveThisHour, NOW], FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(true);
    expect(exceedsFormEmailLimits([...fiveThisHour.slice(1), NOW], FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(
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
