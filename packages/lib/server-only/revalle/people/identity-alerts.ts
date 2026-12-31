import { prisma } from '@documenso/prisma';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { pickActiveByEmail } from '../../../revalle/collaborator-rows';
import { normalizeCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { fullNameKey, isClearlyAnotherPerson } from '../../../revalle/same-person-name';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';

/**
 * REVALLE (v.73): contas que o admin precisa conferir. `hrName`: o CPF ligado ou, sem ele, o e-mail da conta é de outra
 * pessoa no RH. `otherEmails`: outras contas ativas com o mesmo CPF ou o mesmo nome completo (a mesma pessoa com duas
 * contas, ou homônimos). Sem CPF: só nome e e-mail.
 */
export type IdentityAlert = { hrName: string | null; otherEmails: string[] };

type Account = { id: number; name: string | null; email: string };
type HrRow = { cpf: string; nome: string; email: string | null; situacao: string | null };

export const buildIdentityAlerts = (
  accounts: Account[],
  links: { email: string; cpf: string }[],
  hrRows: HrRow[],
): Map<number, IdentityAlert> => {
  const cpfByEmail = new Map(links.map((link) => [normalizeEmail(link.email), normalizeCpf(link.cpf)]));
  const hrByCpf = new Map(hrRows.map((row) => [normalizeCpf(row.cpf), row]));
  const hrByEmail = new Map<string, HrRow[]>();

  for (const row of hrRows) {
    if (row.email?.trim()) {
      const email = normalizeEmail(row.email);

      hrByEmail.set(email, [...(hrByEmail.get(email) ?? []), row]);
    }
  }

  const personOf = (account: Account) => {
    const email = normalizeEmail(account.email);
    const cpf = cpfByEmail.get(email);

    return cpf ? hrByCpf.get(cpf) : (pickActiveByEmail(hrByEmail.get(email) ?? []) ?? undefined);
  };

  // A mesma pessoa: o mesmo nome completo, ou o mesmo CPF (uma conta pelo vínculo e outra pelo e-mail da ficha).
  const keysOf = (account: Account): string[] => {
    const name = fullNameKey(account.name);
    const person = personOf(account);

    return [
      ...(name ? [`nome:${name}`] : []),
      ...(person && !isClearlyAnotherPerson(account.name, person.nome) ? [`cpf:${normalizeCpf(person.cpf)}`] : []),
    ];
  };

  const emailsByKey = new Map<string, string[]>();

  for (const account of accounts) {
    for (const key of keysOf(account)) {
      emailsByKey.set(key, [...(emailsByKey.get(key) ?? []), account.email]);
    }
  }

  const alerts = new Map<number, IdentityAlert>();

  for (const account of accounts) {
    const person = personOf(account);
    const hrName = person && isClearlyAnotherPerson(account.name, person.nome) ? person.nome.trim() : null;
    const otherEmails = [...new Set(keysOf(account).flatMap((key) => emailsByKey.get(key) ?? []))].filter(
      (other) => other !== account.email,
    );

    if (hrName || otherEmails.length > 0) {
      alerts.set(account.id, { hrName, otherEmails });
    }
  }

  return alerts;
};

/** Só contas ativas da empresa. RH fora do ar: ficam só os nomes repetidos. */
export const loadIdentityAlerts = async (): Promise<Map<number, IdentityAlert>> => {
  const domains = getAllowedSignupDomains();
  const [accounts, links] = await Promise.all([
    prisma.user.findMany({ where: { disabled: false }, select: { id: true, name: true, email: true } }),
    prisma.revalleEmailLink.findMany({ select: { email: true, cpf: true } }),
  ]);
  let hrRows: HrRow[] = [];

  try {
    hrRows = (await getColaboradoresRepository()?.listAll()) ?? [];
  } catch (error) {
    console.error(`[revalle] Pessoas: conferência de identidade sem o RH (${revalleErrorCode(error)}).`);
  }

  return buildIdentityAlerts(
    accounts.filter((account) => isRevalleCompanyEmail(normalizeEmail(account.email), domains)),
    links,
    hrRows,
  );
};
