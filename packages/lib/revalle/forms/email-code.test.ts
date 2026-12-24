import { describe, expect, it } from 'vitest';

import {
  checkFormEmailCode,
  decideFormEmail,
  FORM_EMAIL_CODE_MAX_TRIES,
  formEmailResendWait,
  formSignedNoticeRecipients,
  maskFormEmail,
  normalizeFormEmailCode,
} from './email-code';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe('maskFormEmail', () => {
  it('mostra 2 letras e o domínio, e nada que não seja e-mail', () => {
    expect(maskFormEmail('Joana.Silva@Gmail.com')).toBe('jo****@gmail.com');
    expect(maskFormEmail('ana@x.com')).toBe('a****@x.com');
    expect(maskFormEmail('sem-arroba')).toBeNull();
    expect(maskFormEmail('@gmail.com')).toBeNull();
    expect(maskFormEmail(null)).toBeNull();
  });
});

describe('decideFormEmail (opção A)', () => {
  it('"é meu" usa o do Sólides; sem e-mail no Sólides recusa', () => {
    expect(decideFormEmail('Maria@Gmail.com', { target: 'SOLIDES' })).toEqual({
      ok: true,
      email: 'maria@gmail.com',
      source: 'SOLIDES',
      alertSolides: false,
    });
    expect(decideFormEmail(null, { target: 'SOLIDES' })).toEqual({ ok: false, reason: 'NO_SOLIDES_EMAIL' });
  });

  it('"não é meu" marca INFORMED e avisa o do Sólides; o mesmo e-mail digitado não é troca', () => {
    expect(decideFormEmail('maria@gmail.com', { target: 'OTHER', email: ' Outra@Mail.com ' })).toEqual({
      ok: true,
      email: 'outra@mail.com',
      source: 'INFORMED',
      alertSolides: true,
    });
    expect(decideFormEmail(null, { target: 'OTHER', email: 'outra@mail.com' })).toMatchObject({
      source: 'INFORMED',
      alertSolides: false,
    });
    expect(decideFormEmail('maria@gmail.com', { target: 'OTHER', email: 'MARIA@gmail.com' })).toMatchObject({
      source: 'SOLIDES',
      alertSolides: false,
    });
  });
});

describe('checkFormEmailCode', () => {
  const state = { expiresAt: later(60_000), attempts: 0, hasCode: true };

  it('aceita o certo e recusa o errado', () => {
    expect(checkFormEmailCode(state, () => true, NOW)).toBe('OK');
    expect(checkFormEmailCode(state, () => false, NOW)).toBe('WRONG');
  });

  it('vencido, sem código e tentativas esgotadas não chegam a comparar', () => {
    const never = () => {
      throw new Error('não devia comparar');
    };

    expect(checkFormEmailCode({ ...state, expiresAt: NOW }, never, NOW)).toBe('EXPIRED');
    expect(checkFormEmailCode({ ...state, hasCode: false }, never, NOW)).toBe('NO_CODE');
    expect(checkFormEmailCode({ ...state, attempts: FORM_EMAIL_CODE_MAX_TRIES }, never, NOW)).toBe('TOO_MANY');
  });
});

describe('reenvio, entrada e avisos', () => {
  it('reenvia só depois de 60 s', () => {
    expect(formEmailResendWait(null, NOW)).toBe(0);
    expect(formEmailResendWait(NOW, later(1_000))).toBe(59);
    expect(formEmailResendWait(NOW, later(60_000))).toBe(0);
  });

  it('o código são 6 dígitos (espaços e traços saem)', () => {
    expect(normalizeFormEmailCode(' 123 456 ')).toBe('123456');
    expect(normalizeFormEmailCode('12345')).toBeNull();
    expect(normalizeFormEmailCode('1234567')).toBeNull();
  });

  it('o aviso de assinatura vai aos dois e-mails, sem repetir', () => {
    expect(formSignedNoticeRecipients('outra@mail.com', 'Maria@gmail.com')).toEqual([
      'outra@mail.com',
      'maria@gmail.com',
    ]);
    expect(formSignedNoticeRecipients('maria@gmail.com', 'MARIA@gmail.com')).toEqual(['maria@gmail.com']);
    expect(formSignedNoticeRecipients(null, null)).toEqual([]);
  });
});
