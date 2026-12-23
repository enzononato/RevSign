import { prisma } from '@documenso/prisma';

import { formSectorLabel } from '../../../revalle/forms/hr-labels';
import { NO_UNIT_LABEL, resolveSignedUnitName } from '../collaborator-contract/signed-files';

// REVALLE (v.57): unidade e setor do RH como aparecem nos formulários. A unidade é a do RevSign ligada à unidade do RH
// ("Unidade no RH"; "RV-AL" → "Alagoinhas"), senão a revenda pelo código ou pela cidade, senão como vem do RH; o setor,
// sem a unidade e com o nome dos times padrão (`formSectorLabel`). O público escolhido e a conferência usam os mesmos
// nomes, então "Alagoinhas" pega quem vem do RH como "RV-AL" ou como "Alagoinhas".

export type FormHrUnitLink = { name: string; hrUnitName: string };

export type FormHrLabels = { unit: string | null; sector: string | null };

/** A unidade do RH pelo nome da unidade do RevSign (pura: recebe as unidades ligadas). Null quando vazia. */
export const formUnitLabel = (hrUnit: string | null | undefined, units: FormHrUnitLink[]): string | null => {
  const label = resolveSignedUnitName(hrUnit, units);

  return label === NO_UNIT_LABEL ? null : label;
};

export const formHrLabels = (
  person: { unidade: string | null; setor: string | null },
  units: FormHrUnitLink[],
): FormHrLabels => ({
  unit: formUnitLabel(person.unidade, units),
  sector: formSectorLabel(person.setor, person.unidade),
});

/** As unidades do RevSign ligadas a uma unidade do RH (uma consulta; use a mesma lista para várias pessoas). */
export const loadFormUnitLinks = async (): Promise<FormHrUnitLink[]> => {
  const units = await prisma.revalleUnit.findMany({
    select: { hrUnitName: true, organisation: { select: { name: true } } },
  });

  return units.map((unit) => ({ hrUnitName: unit.hrUnitName, name: unit.organisation.name }));
};
