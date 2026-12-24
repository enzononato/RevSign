import { describe, expect, it } from 'vitest';

import { findCurrentUnitChoice, findUnitSwitchChoices, unitSwitchDocumentsPath } from './unit-switch';

const team = (id: number, name: string) => ({ id, name, url: `t${id}` });

const organisations = [
  { id: 'pe', name: 'Petrolina', teams: [team(21, 'Vendas'), team(22, 'Financeiro')] },
  { id: 'jz', name: 'Juazeiro', teams: [team(11, 'Financeiro'), team(12, 'TI')] },
  { id: 'se', name: 'Serrinha', teams: [team(31, 'Frota')] },
  { id: 'pessoal', name: 'Espaço pessoal', teams: [team(1, 'Pessoal')] },
];

const allUnitTeams = [11, 12, 21, 22, 31];

describe('v.60: para onde vai quem troca de revenda', () => {
  it('uma escolha por unidade, por nome, sem o espaço pessoal', () => {
    const choices = findUnitSwitchChoices({
      organisations,
      unitTeamIds: allUnitTeams,
      currentTeam: team(11, 'Financeiro'),
    });

    expect(choices.map((choice) => choice.label)).toEqual(['Juazeiro', 'Petrolina', 'Serrinha']);
  });

  it('na unidade atual, o time atual', () => {
    const choices = findUnitSwitchChoices({ organisations, unitTeamIds: allUnitTeams, currentTeam: team(12, 'TI') });

    expect(findCurrentUnitChoice(choices, 12)).toMatchObject({ organisationId: 'jz', teamId: 12, teamUrl: 't12' });
  });

  it('nas outras, o time de mesmo nome', () => {
    const choices = findUnitSwitchChoices({
      organisations,
      unitTeamIds: allUnitTeams,
      currentTeam: team(11, 'Financeiro'),
    });

    expect(choices.find((choice) => choice.organisationId === 'pe')).toMatchObject({ teamId: 22, teamUrl: 't22' });
  });

  it('sem o de mesmo nome, o primeiro time em que a pessoa está', () => {
    const choices = findUnitSwitchChoices({ organisations, unitTeamIds: allUnitTeams, currentTeam: team(12, 'TI') });

    expect(choices.find((choice) => choice.organisationId === 'pe')).toMatchObject({ teamId: 21 });
    expect(choices.find((choice) => choice.organisationId === 'se')).toMatchObject({ teamId: 31 });
  });

  it('só os times de unidade da pessoa: unidade sem nenhum fica de fora', () => {
    const choices = findUnitSwitchChoices({
      organisations,
      unitTeamIds: [11, 22],
      currentTeam: team(11, 'Financeiro'),
    });

    expect(choices.map((choice) => [choice.organisationId, choice.teamId])).toEqual([
      ['jz', 11],
      ['pe', 22],
    ]);
  });

  it('uma unidade só: uma escolha (a tela não mostra o seletor)', () => {
    const choices = findUnitSwitchChoices({ organisations, unitTeamIds: [11], currentTeam: team(11, 'Financeiro') });

    expect(choices).toHaveLength(1);
  });

  it('fora de um time de unidade, nenhuma escolha atual', () => {
    const choices = findUnitSwitchChoices({
      organisations,
      unitTeamIds: allUnitTeams,
      currentTeam: team(1, 'Pessoal'),
    });

    expect(findCurrentUnitChoice(choices, 1)).toBeNull();
  });
});

describe('v.60: o endereço da lista no outro time', () => {
  it('leva a busca, a situação e o período; deixa a página e "Enviado por"', () => {
    expect(unitSwitchDocumentsPath('vendas-pe', '?status=PENDING&period=7d&query=nota&page=3&senderIds=4,5')).toBe(
      '/t/vendas-pe/documents?status=PENDING&period=7d&query=nota',
    );
  });

  it('sem filtros, a lista pura', () => {
    expect(unitSwitchDocumentsPath('vendas-pe')).toBe('/t/vendas-pe/documents');
    expect(unitSwitchDocumentsPath('vendas-pe', '?page=2')).toBe('/t/vendas-pe/documents');
  });
});
