import { foldTeamName } from './unit-choice';

/**
 * REVALLE (v.32): os times padrão, os mesmos em todas as unidades. Regras puras (sem banco), usadas no servidor e na tela.
 * O time de uma unidade é "padrão" quando tem o nome de um item da lista central (sem acento nem maiúsculas); havendo dois
 * com o mesmo nome na unidade, vale o de menor id (o outro é um time antigo).
 */

/** A lista de partida, na ordem da tela. Vale até o admin clicar em "Criar os times padrão"; depois, manda a tabela. */
export const DEFAULT_STANDARD_TEAMS = [
  'Financeiro',
  'Contabilidade',
  'Departamento Pessoal',
  'Gente',
  'Segurança',
  'Cultura e Marketing',
  'Distribuição',
  'Armazém',
  'Frota',
  'Logística',
  'Vendas',
  'Controle',
  'Puxada',
  'TI',
] as const;

export const STANDARD_TEAM_NAME_MAX = 60;

export const standardTeamKey = (name: string): string => foldTeamName(name);

/** O nome do time padrão como está na lista central, ou null. */
export const findStandardTeamName = (
  name: string | null | undefined,
  standardNames: readonly string[],
): string | null => {
  const key = name ? standardTeamKey(name) : '';

  return key ? (standardNames.find((item) => standardTeamKey(item) === key) ?? null) : null;
};

/** Para cada nome da lista, o time da unidade com esse nome (o de menor id), ou null. */
export const matchStandardTeams = <T extends { id: number; name: string }>(
  teams: T[],
  standardNames: readonly string[],
): { name: string; team: T | null }[] => {
  const ordered = [...teams].sort((a, b) => a.id - b.id);

  return standardNames.map((name) => ({
    name,
    team: ordered.find((team) => standardTeamKey(team.name) === standardTeamKey(name)) ?? null,
  }));
};

/** Os ids dos times padrão de uma unidade. */
export const standardTeamIds = (teams: { id: number; name: string }[], standardNames: readonly string[]): Set<number> =>
  new Set(matchStandardTeams(teams, standardNames).flatMap((match) => (match.team ? [match.team.id] : [])));

/** Separa os times da unidade: os padrão (na ordem da lista) e os antigos (fora dela, por nome). */
export const splitStandardTeams = <T extends { id: number; name: string }>(
  teams: T[],
  standardNames: readonly string[],
): { standard: T[]; old: T[] } => {
  const ids = standardTeamIds(teams, standardNames);

  return {
    standard: matchStandardTeams(teams, standardNames).flatMap((match) => (match.team ? [match.team] : [])),
    old: teams.filter((team) => !ids.has(team.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  };
};

/** Os times padrão existem em todas as unidades? Sem lista ou sem unidade: não. */
export const areStandardTeamsComplete = (
  units: { teams: { id: number; name: string }[] }[],
  standardNames: readonly string[],
): boolean =>
  standardNames.length > 0 &&
  units.length > 0 &&
  units.every((unit) => matchStandardTeams(unit.teams, standardNames).every((match) => match.team !== null));

/** Um time só: no máximo um por unidade, com o mesmo nome em todas (sem acento nem maiúsculas). */
export const hasSingleTeam = (teamNamesByUnit: string[][]): boolean =>
  teamNamesByUnit.every((names) => names.length <= 1) && new Set(teamNamesByUnit.flat().map(standardTeamKey)).size <= 1;
