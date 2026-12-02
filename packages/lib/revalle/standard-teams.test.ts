import { describe, expect, it } from 'vitest';

import {
  areStandardTeamsComplete,
  DEFAULT_STANDARD_TEAMS,
  findStandardTeamName,
  hasSingleTeam,
  matchStandardTeams,
  splitStandardTeams,
} from './standard-teams';

const names = ['Logística', 'Vendas'];

describe('times padrão', () => {
  it('a lista de partida tem os 14, sem repetir', () => {
    expect(DEFAULT_STANDARD_TEAMS).toHaveLength(14);
    expect(new Set(DEFAULT_STANDARD_TEAMS.map((name) => name.toLowerCase())).size).toBe(14);
    expect(DEFAULT_STANDARD_TEAMS[0]).toBe('Financeiro');
    expect(DEFAULT_STANDARD_TEAMS.at(-1)).toBe('TI');
  });

  it('acha o nome sem acento, caixa nem espaços a mais', () => {
    expect(findStandardTeamName(' LOGISTICA ', names)).toBe('Logística');
    expect(findStandardTeamName('Logística Reversa', names)).toBeNull();
    expect(findStandardTeamName(null, names)).toBeNull();
    expect(findStandardTeamName('  ', names)).toBeNull();
  });

  it('com dois times do mesmo nome, vale o de menor id; o outro é antigo', () => {
    const teams = [
      { id: 9, name: 'Vendas' },
      { id: 3, name: 'VENDAS' },
      { id: 5, name: 'Compras' },
    ];

    expect(matchStandardTeams(teams, names).map((match) => match.team?.id ?? null)).toEqual([null, 3]);
    expect(splitStandardTeams(teams, names)).toEqual({
      standard: [{ id: 3, name: 'VENDAS' }],
      old: [
        { id: 5, name: 'Compras' },
        { id: 9, name: 'Vendas' },
      ],
    });
  });

  it('completo só com todos os times em todas as unidades', () => {
    const full = {
      teams: [
        { id: 1, name: 'logistica' },
        { id: 2, name: 'Vendas' },
      ],
    };

    expect(areStandardTeamsComplete([full, full], names)).toBe(true);
    expect(areStandardTeamsComplete([full, { teams: [{ id: 3, name: 'Vendas' }] }], names)).toBe(false);
    expect(areStandardTeamsComplete([], names)).toBe(false);
    expect(areStandardTeamsComplete([full], [])).toBe(false);
  });

  it('um time só: no máximo um por unidade, com o mesmo nome em todas', () => {
    expect(hasSingleTeam([['Vendas'], ['VENDAS'], []])).toBe(true);
    expect(hasSingleTeam([])).toBe(true);
    expect(hasSingleTeam([['Vendas', 'Logística']])).toBe(false);
    expect(hasSingleTeam([['Vendas'], ['Logística']])).toBe(false);
  });
});
