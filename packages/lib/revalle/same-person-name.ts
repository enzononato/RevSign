// REVALLE (v.73): comparação de nomes para o aviso "Conferir identidade" da página Pessoas.

const CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

const nameTokens = (name: string | null | undefined): string[] =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !CONNECTORS.has(token));

/**
 * O primeiro nome da conta não aparece no nome do RH, ou só ele aparece ("José Silva" e "José Souza"). Só avisa o admin: o nome da conta é editável e nunca prova quem é.
 */
export const isClearlyAnotherPerson = (
  accountName: string | null | undefined,
  hrName: string | null | undefined,
): boolean => {
  const account = nameTokens(accountName);
  const hr = nameTokens(hrName);

  if (account.length === 0 || hr.length === 0) {
    return false;
  }

  const shared = new Set(account.filter((token) => hr.includes(token))).size;

  return !hr.includes(account[0]) || (account.length >= 2 && hr.length >= 2 && shared < 2);
};

/** Chave para achar contas com o mesmo nome completo (null com menos de dois nomes: não dá para dizer nada). */
export const fullNameKey = (name: string | null | undefined): string | null => {
  const tokens = nameTokens(name);

  return tokens.length >= 2 ? tokens.join(' ') : null;
};
