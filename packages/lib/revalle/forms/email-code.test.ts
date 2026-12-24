import { describe, expect, it } from 'vitest';

import {
  checkFormEmailCode,
  decideFormEmail,
  exceedsFormEmailLimits,
  FORM_EMAIL_CODE_MAX_TRIES,
  FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS,
  FORM_EMAIL_SENDS_PER_CPF_LIMITS,
  FORM_EMAIL_WRONG_CODE_LIMITS,
  formEmailResendWait,
  formEmailResendWaitForCpf,
  formSignedNoticeRecipients,
  maskFormEmail,
  normalizeFormEmailAddress,
  normalizeFormEmailCode,
} from './email-code';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe('maskFormEmail (v.63 e v.64: dá para reconhecer, nome curto mostra menos)', () => {
  it('9 ou mais letras: as 3 primeiras, as 2 últimas e um * por letra escondida', () => {
    expect(maskFormEmail('enzononato10@gmail.com')).toBe('enz*******10@gmail.com');
    expect(maskFormEmail('joaovicto@x.com')).toBe('joa****to@x.com');
  });

  it('no máximo 8 asteriscos', () => {
    expect(maskFormEmail('Joana.Silva.Santos@Gmail.com')).toBe('joa********os@gmail.com');
    expect(maskFormEmail('exemplo.pessoa@gmail.com')).toBe('exe********oa@gmail.com');
  });

  it('de 7 a 8 letras: as 2 primeiras e a última', () => {
    expect(maskFormEmail('joaovic@x.com')).toBe('jo****c@x.com');
    expect(maskFormEmail('joaovict@x.com')).toBe('jo*****t@x.com');
  });

  it('de 4 a 6 letras: as 2 primeiras e nada no fim', () => {
    expect(maskFormEmail('maria@gmail.com')).toBe('ma***@gmail.com');
    expect(maskFormEmail('joao@x.com')).toBe('jo**@x.com');
    expect(maskFormEmail('marcos@x.com')).toBe('ma****@x.com');
  });

  it('até 3 letras: a primeira e ** fixo; o domínio sempre inteiro', () => {
    expect(maskFormEmail('ana@x.com')).toBe('a**@x.com');
    expect(maskFormEmail('al@empresa.com.br')).toBe('a**@empresa.com.br');
    expect(maskFormEmail('a@x.com')).toBe('a**@x.com');
  });

  it('sempre esconde ao menos 2 letras', () => {
    for (let length = 1; length <= 20; length += 1) {
      const masked = maskFormEmail(`${'x'.repeat(length)}@x.com`) ?? '';

      expect(masked.split('@')[0].split('*').length - 1).toBeGreaterThanOrEqual(2);
    }
  });

  it('nada que não seja e-mail sai', () => {
    expect(maskFormEmail('sem-arroba')).toBeNull();
    expect(maskFormEmail('@gmail.com')).toBeNull();
    expect(maskFormEmail('nome@')).toBeNull();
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

describe('reforço da v.61', () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms);
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;

  it('códigos errados: o 10º em 24 h passa, o 11º não; o que passou de 24 h não conta', () => {
    const ten = Array.from({ length: 10 }, (_, index) => ago(index * HOUR));

    expect(exceedsFormEmailLimits(ten, FORM_EMAIL_WRONG_CODE_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...ten, NOW], FORM_EMAIL_WRONG_CODE_LIMITS, NOW)).toBe(true);
    expect(exceedsFormEmailLimits([...ten, ago(25 * HOUR)], FORM_EMAIL_WRONG_CODE_LIMITS, NOW)).toBe(false);
  });

  it('envios por CPF: 15 por 24 h', () => {
    const fifteen = Array.from({ length: 15 }, (_, index) => ago(index * HOUR));

    expect(exceedsFormEmailLimits(fifteen, FORM_EMAIL_SENDS_PER_CPF_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...fifteen, NOW], FORM_EMAIL_SENDS_PER_CPF_LIMITS, NOW)).toBe(true);
  });

  it('envios por endereço: 5 por hora e 10 por dia, em janela móvel', () => {
    const fiveInHour = Array.from({ length: 5 }, (_, index) => ago(index * 10 * MINUTE));

    expect(exceedsFormEmailLimits(fiveInHour, FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...fiveInHour, NOW], FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(true);

    // Um por hora: a hora nunca enche, o dia enche no 11º.
    const hourly = Array.from({ length: 10 }, (_, index) => ago(index * HOUR + MINUTE));

    expect(exceedsFormEmailLimits(hourly, FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(false);
    expect(exceedsFormEmailLimits([...hourly, NOW], FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(true);

    // A janela é móvel: 5 há 61 minutos não seguram o de agora.
    const old = Array.from({ length: 5 }, () => ago(61 * MINUTE));

    expect(exceedsFormEmailLimits([...old, NOW], FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS, NOW)).toBe(false);
  });

  it('o endereço da chave não muda com maiúsculas nem espaços', () => {
    expect(normalizeFormEmailAddress('  Joana.Silva@Gmail.COM ')).toBe('joana.silva@gmail.com');
  });

  it('a espera de 60 s vale para o CPF em qualquer formulário', () => {
    expect(formEmailResendWaitForCpf([], NOW)).toBe(0);
    expect(formEmailResendWaitForCpf([null, ago(90 * 1000)], NOW)).toBe(0);
    expect(formEmailResendWaitForCpf([ago(50 * 1000), ago(20 * 1000), null], NOW)).toBe(40);
  });
});
