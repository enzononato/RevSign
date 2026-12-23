import { describe, expect, it } from 'vitest';

import { isEmailDomainAllowedForSignup } from '../../constants/auth';
import { FORM_SIGNER_EMAIL_DOMAIN, formSignerSyntheticEmail, isFormSignerSyntheticEmail } from './signer-email';

describe('e-mail sintético do termo de formulário', () => {
  it('é por resposta, no domínio reservado .invalid', () => {
    const email = formSignerSyntheticEmail('CLX123abc');

    expect(email).toBe(`resposta-clx123abc@${FORM_SIGNER_EMAIL_DOMAIN}`);
    expect(email.endsWith('.invalid')).toBe(true);
    expect(isFormSignerSyntheticEmail(email)).toBe(true);
  });

  it('reconhece sem diferença de maiúsculas e com subdomínio; não confunde com outros', () => {
    expect(isFormSignerSyntheticEmail(' X@Formularios.RevSign.Invalid ')).toBe(true);
    expect(isFormSignerSyntheticEmail(`x@a.${FORM_SIGNER_EMAIL_DOMAIN}`)).toBe(true);
    expect(isFormSignerSyntheticEmail('x@revsign.invalid')).toBe(false);
    expect(isFormSignerSyntheticEmail('x@formularios.revsign.invalid.com')).toBe(false);
    expect(isFormSignerSyntheticEmail('maria@revalle.com.br')).toBe(false);
    expect(isFormSignerSyntheticEmail(null)).toBe(false);
  });

  it('o cadastro recusa o domínio reservado', () => {
    expect(isEmailDomainAllowedForSignup(formSignerSyntheticEmail('abc'))).toBe(false);
  });
});
