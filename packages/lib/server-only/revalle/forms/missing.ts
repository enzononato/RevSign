import { prisma } from '@documenso/prisma';

import { foldFormValue, isInAudience } from '../../../revalle/forms/rules';
import { type FormRowScope, isInFormScope } from '../../../revalle/forms/tracking';
import { listActiveHrPeople, type RevalleFormHrPerson, readFormAudience } from './forms';

// REVALLE (v.63): quem falta responder, num lugar só (a aba "Quem falta" e o "Reenviar o link" usam a mesma lista). Os
// filtros da tela e o alcance de quem acompanha (opção B) valem para os dois.

export type RevalleFormFilters = {
  unit?: string | null;
  sector?: string | null;
  position?: string | null;
  search?: string | null;
};

export const matchesFormFilters = (
  row: { name: string; unit: string | null; sector: string | null; position: string | null; protocol?: string },
  filters: RevalleFormFilters,
) => {
  const same = (filter: string | null | undefined, value: string | null) =>
    !filter || foldFormValue(filter) === foldFormValue(value);
  const search = foldFormValue(filters.search);

  return (
    same(filters.unit, row.unit) &&
    same(filters.sector, row.sector) &&
    same(filters.position, row.position) &&
    (!search ||
      foldFormValue(row.name).includes(search) ||
      (row.protocol !== undefined && foldFormValue(row.protocol).includes(search)))
  );
};

/**
 * Quem está no público (ativo no RH hoje), ainda não respondeu e está no alcance de quem pergunta, por nome. `total` e
 * `answeredInScope` sem os filtros da tela; `people` com eles.
 */
export const findMissingPeople = async ({
  form,
  scope,
  filters = {},
}: {
  form: { id: string; audience: unknown };
  scope: FormRowScope;
  filters?: RevalleFormFilters;
}): Promise<{ people: RevalleFormHrPerson[]; total: number; answeredInScope: number }> => {
  const audience = readFormAudience(form.audience);

  const [hrPeople, responded] = await Promise.all([
    listActiveHrPeople(),
    prisma.revalleFormResponse.findMany({ where: { formId: form.id }, select: { cpf: true, unit: true } }),
  ]);

  const answered = new Set(responded.map((response) => response.cpf));
  const answeredInScope = responded.filter((response) => isInFormScope(scope, response.unit)).length;
  const missing = hrPeople
    .filter(
      (person) => !answered.has(person.cpf) && isInAudience(audience, person) && isInFormScope(scope, person.unit),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return {
    people: missing.filter((person) => matchesFormFilters(person, filters)),
    total: missing.length,
    answeredInScope,
  };
};
