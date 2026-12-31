import { parseBirthDateInput } from './birth-date';
import { isValidCpf } from './cpf';
import { maskFormEmail } from './forms/email-code';

/** Os dois campos do cadastro estão preenchidos com um CPF válido e uma data dd/mm/aaaa que existe. */
export const isSignupIdentityFormValid = ({ cpf, birthDate }: { cpf: string; birthDate: string }): boolean =>
  isValidCpf(cpf) && parseBirthDateInput(birthDate) !== null;

/**
 * v.73: a pessoa já tem outro e-mail no RevSign ou no RH (cada CPF fica com um e-mail só). `otherEmail` null: o e-mail
 * digitado é que está ligado a outra pessoa.
 */
export const signupConflictMessage = (otherEmail: string | null): string => {
  const masked = maskFormEmail(otherEmail);

  return masked
    ? `Você já está no RevSign ou no RH com o e-mail ${masked}. Use esse e-mail ou, se você mudou de e-mail, fale com o administrador.`
    : 'Este e-mail está ligado ao CPF de outra pessoa. Fale com o administrador.';
};
