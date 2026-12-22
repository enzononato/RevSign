import { describe, expect, it } from 'vitest';

import { findUnitsMissingSetor, isUnitChoiceExemptPath, matchSetor } from './unit-choice';

describe('isUnitChoiceExemptPath', () => {
  it('deixa abertas a Caixa de entrada e a própria tela, também no pedido de dados', () => {
    for (const path of ['/inbox', '/inbox.data', '/suas-unidades', '/suas-unidades.data', '/inbox/']) {
      expect(isUnitChoiceExemptPath(path, { isAdmin: false }), path).toBe(true);
    }
  });

  it('v.52: deixa aberta a tela "Confirme seus dados" (vem antes)', () => {
    expect(isUnitChoiceExemptPath('/confirme-seus-dados', { isAdmin: false })).toBe(true);
    expect(isUnitChoiceExemptPath('/confirme-seus-dados.data', { isAdmin: false })).toBe(true);
  });

  it('bloqueia o resto, inclusive caminhos que só começam parecido', () => {
    for (const path of ['/', '/_root.data', '/settings/profile', '/t/juazeiro/documents.data', '/inboxes', '/admin']) {
      expect(isUnitChoiceExemptPath(path, { isAdmin: false }), path).toBe(false);
    }
  });

  it('o admin do sistema nunca fica sem o /admin', () => {
    expect(isUnitChoiceExemptPath('/admin/pessoas', { isAdmin: true })).toBe(true);
    expect(isUnitChoiceExemptPath('/admin.data', { isAdmin: true })).toBe(true);
    expect(isUnitChoiceExemptPath('/administracao', { isAdmin: true })).toBe(false);
    expect(isUnitChoiceExemptPath('/settings/profile', { isAdmin: true })).toBe(false);
  });
});

describe('findUnitsMissingSetor', () => {
  const units = [
    {
      organisationId: 'jua',
      name: 'Juazeiro',
      teamNames: ['Recursos Humanos', 'Compras'],
      inTeam: false,
      isMember: false,
    },
    { organisationId: 'pet', name: 'Petrolina', teamNames: ['Compras'], inTeam: false, isMember: false },
    { organisationId: 'bon', name: 'Bonfim', teamNames: ['Financeiro'], inTeam: true, isMember: true },
    { organisationId: 'ser', name: 'Serrinha', teamNames: ['Vendas'], inTeam: false, isMember: true },
  ];

  it('v.32: com os times padrão, o time vale em todas as marcadas, sem exceção (`everyUnit`)', () => {
    const missing = findUnitsMissingSetor({
      units,
      organisationIds: ['jua', 'bon', 'ser'],
      primaryOrganisationId: 'jua',
      setor: 'compras',
      noTeam: false,
      everyUnit: true,
    });

    expect(missing.map((unit) => unit.organisationId)).toEqual(['bon', 'ser']);
  });

  it('acusa só as unidades marcadas sem o time do setor (sem acento nem maiúsculas)', () => {
    const missing = findUnitsMissingSetor({
      units,
      organisationIds: ['jua', 'pet'],
      primaryOrganisationId: 'jua',
      setor: 'recursos  HUMANOS',
      noTeam: false,
    });

    expect(missing.map((unit) => unit.organisationId)).toEqual(['pet']);
  });

  it('quem já está num time da unidade não precisa do setor lá; "Meu setor não aparece" não acusa nada', () => {
    expect(
      findUnitsMissingSetor({
        units,
        organisationIds: ['bon'],
        primaryOrganisationId: 'bon',
        setor: 'Compras',
        noTeam: false,
      }),
    ).toEqual([]);
    expect(
      findUnitsMissingSetor({
        units,
        organisationIds: ['pet'],
        primaryOrganisationId: 'pet',
        setor: null,
        noTeam: true,
      }),
    ).toEqual([]);
  });

  it('outra unidade em que a pessoa já é da organização sem time não trava; como principal, conta', () => {
    const base = { units, organisationIds: ['jua', 'ser'], setor: 'Recursos Humanos', noTeam: false };

    expect(findUnitsMissingSetor({ ...base, primaryOrganisationId: 'jua' })).toEqual([]);
    expect(findUnitsMissingSetor({ ...base, primaryOrganisationId: 'ser' }).map((unit) => unit.organisationId)).toEqual(
      ['ser'],
    );
  });

  it('sem setor (e sem "Meu setor não aparece"), toda unidade nova falta', () => {
    expect(
      findUnitsMissingSetor({
        units,
        organisationIds: ['jua', 'bon'],
        primaryOrganisationId: 'jua',
        setor: null,
        noTeam: false,
      }).map((unit) => unit.organisationId),
    ).toEqual(['jua']);
  });
});

describe('matchSetor', () => {
  it('devolve a grafia da lista, ou null fora dela', () => {
    expect(matchSetor('compras', ['Compras', 'Recursos Humanos'])).toBe('Compras');
    expect(matchSetor('Logística', ['Compras'])).toBeNull();
    expect(matchSetor(null, ['Compras'])).toBeNull();
  });
});
