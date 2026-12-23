/**
 * REVALLE (v.56): o e-mail de quem acabou de criar a conta (ou tentou entrar sem confirmar) fica na aba até a página
 * "Confirme seu e-mail", que já abre com ele preenchido no "Reenviar". Só nesta aba (sessionStorage) e fora do endereço
 * da página (o e-mail não vai para o log de acesso).
 */
const STORAGE_KEY = 'revsign.unverifiedEmail';

export const rememberUnverifiedEmail = (email: unknown): void => {
  if (typeof email !== 'string' || !email.trim() || typeof window === 'undefined') {
    return;
  }

  try {
    window.sessionStorage.setItem(STORAGE_KEY, email.trim().toLowerCase());
  } catch {
    // Navegador sem armazenamento: a pessoa digita o e-mail.
  }
};

export const readUnverifiedEmail = (): string => {
  if (typeof window === 'undefined') {
    return '';
  }

  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
};
