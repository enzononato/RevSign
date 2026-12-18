// REVALLE (v.50): a unidade (revenda) de cada nota fiscal, pelo CNPJ da Revalle que aparece na nota como tomadora ou
// destinatária. Puro: o texto do arquivo, os CNPJs de cada unidade e os CNPJs do emitente entram; sai o id da
// organização da unidade, ou nulo (a nota fica com a unidade do time por onde o envio saiu, como antes).
import { findUnitCompany } from '../unit-companies';
import { CNPJ_IN_TEXT } from './invoice-check';

/** Uma unidade do RevSign e os CNPJs (14 números, sem pontuação) das empresas dela. */
export type UnitCnpjs = { organisationId: string; cnpjs: readonly string[] };

const digitsOf = (value: string) => value.replace(/\D/g, '');

/**
 * Os CNPJs de cada unidade, pela tabela das empresas das revendas (`UNIT_COMPANIES`): a unidade do RevSign é ligada à
 * empresa como no contrato em Word (`findUnitCompany`: o código ou o nome da unidade no RH, depois o nome da unidade).
 * Unidade sem empresa achada fica de fora.
 */
export const buildUnitCnpjs = (
  units: ReadonlyArray<{ organisationId: string; hrUnitName: string; name: string }>,
): UnitCnpjs[] =>
  units.flatMap((unit) => {
    const company = findUnitCompany(unit.hrUnitName, unit.name);

    return company ? [{ organisationId: unit.organisationId, cnpjs: [digitsOf(company.cnpj)] }] : [];
  });

/** Os CNPJs (14 números) que aparecem no texto, com ou sem pontuação, sem repetir. */
export const findCnpjsInText = (pages: readonly string[]): Set<string> => {
  const found = new Set<string>();

  for (const page of pages) {
    for (const match of page.matchAll(CNPJ_IN_TEXT)) {
      found.add(digitsOf(match[0]));
    }
  }

  return found;
};

/**
 * A unidade da nota pelo texto dela. O CNPJ completo (14 números) é comparado: Juazeiro e Bonfim têm a mesma raiz (filiais
 * 0001 e 0003). Os CNPJs do emitente (`issuerCnpjs`, da chave de acesso) não contam: numa nota que a própria Revalle
 * emitiu, o CNPJ dela aparece sem ela ser a destinatária. Casou com exatamente uma unidade: o id dela. Nenhuma, ou mais de
 * uma (não dá para saber qual): nulo. Sem texto (escaneado): nulo.
 */
export const detectInvoiceUnit = ({
  pages,
  units,
  issuerCnpjs = [],
}: {
  pages: readonly string[];
  units: readonly UnitCnpjs[];
  issuerCnpjs?: ReadonlyArray<string | null>;
}): string | null => {
  if (pages.length === 0 || units.length === 0) {
    return null;
  }

  const issuers = new Set(issuerCnpjs.filter((cnpj): cnpj is string => Boolean(cnpj)).map(digitsOf));
  const found = findCnpjsInText(pages);

  for (const issuer of issuers) {
    found.delete(issuer);
  }

  const matched = new Set(
    units.filter((unit) => unit.cnpjs.some((cnpj) => found.has(digitsOf(cnpj)))).map((unit) => unit.organisationId),
  );

  return matched.size === 1 ? [...matched][0] : null;
};
