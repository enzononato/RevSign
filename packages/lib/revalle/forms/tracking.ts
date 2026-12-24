import { foldFormValue } from './rules';

// REVALLE (v.63): "Times que acompanham" um formulário (regras puras; o banco fica em server-only/revalle/forms/access.ts).
// Quem está num time padrão escolhido pelo dono (ou pelo admin) vê o formulário só para ler. Call do Claude (o Enzo não
// escolheu entre A e B): opção B, o time vê só as respostas e o "quem falta" das pessoas cuja revenda no RH é uma das
// revendas onde a pessoa está naquele time. Trocar para A ("todas as revendas") é mudar FORM_TRACKING_SCOPE.

export type FormTrackingScopeMode = 'UNITS' | 'ALL';

/** B = 'UNITS' (só as revendas da pessoa no time); A = 'ALL' (todas). A única chave da regra. */
export const FORM_TRACKING_SCOPE: FormTrackingScopeMode = 'UNITS';

/** A pessoa está no time padrão `standardTeamId` na revenda `unitName` (nome da organização da unidade). */
export type FormTrackingMembership = { standardTeamId: string; unitName: string };

/** O que a pessoa vê das respostas: tudo (dono, admin, ou opção A) ou só as das revendas listadas. */
export type FormRowScope = { all: true } | { all: false; units: string[] };

export const FORM_SCOPE_ALL: FormRowScope = { all: true };

/**
 * O alcance de quem acompanha um formulário: null se nenhum time dela acompanha (não vê o formulário); senão as revendas
 * onde ela está num dos times do formulário (opção B) ou tudo (opção A).
 */
export const formTrackingScope = (
  memberships: FormTrackingMembership[],
  formTeamIds: string[],
  mode: FormTrackingScopeMode = FORM_TRACKING_SCOPE,
): FormRowScope | null => {
  const teams = new Set(formTeamIds);
  const matching = memberships.filter((membership) => teams.has(membership.standardTeamId));

  if (matching.length === 0) {
    return null;
  }

  if (mode === 'ALL') {
    return FORM_SCOPE_ALL;
  }

  const byKey = new Map<string, string>();

  for (const { unitName } of matching) {
    const name = unitName.replace(/\s+/g, ' ').trim();

    if (name && !byKey.has(foldFormValue(name))) {
      byKey.set(foldFormValue(name), name);
    }
  }

  return { all: false, units: [...byKey.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')) };
};

/** A resposta (ou a pessoa do "quem falta") entra no alcance? Sem revenda ligada, fica fora para o time. */
export const isInFormScope = (scope: FormRowScope, unit: string | null | undefined): boolean => {
  if (scope.all) {
    return true;
  }

  const key = foldFormValue(unit);

  return key !== '' && scope.units.some((name) => foldFormValue(name) === key);
};
