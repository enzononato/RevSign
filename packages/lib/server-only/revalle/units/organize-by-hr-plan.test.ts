import { describe, expect, it } from 'vitest';

import {
  countByOwner,
  decidePlacement,
  decidePrimaryUnit,
  explainLeftPeople,
  findSetorTeam,
  groupEnvelopeChains,
  linkedOutsideIds,
  matchUnitForHr,
  type PersonalEnvelopeRow,
  pickHrRecord,
  pickPrimaryUnitTeamForMove,
  planPersonalMoves,
  type UnitForMatch,
} from './organize-by-hr-plan';

const row = (
  id: string,
  userId: number,
  minute: number,
  links: { previous?: string; supersededBy?: string } = {},
): PersonalEnvelopeRow => ({
  id,
  userId,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  previousEnvelopeId: links.previous ?? null,
  supersededByEnvelopeId: links.supersededBy ?? null,
});

describe('groupEnvelopeChains', () => {
  it('junta a nota e as versões dela, em ordem de criação', () => {
    const rows = [
      row('v3', 1, 30, { previous: 'v2' }),
      row('solta', 2, 5),
      row('v1', 1, 10, { supersededBy: 'v2' }),
      row('v2', 1, 20, { previous: 'v1', supersededBy: 'v3' }),
    ];

    expect(groupEnvelopeChains(rows).map((chain) => chain.map((item) => item.id))).toEqual([
      ['solta'],
      ['v1', 'v2', 'v3'],
    ]);
  });

  it('ignora a ligação para um envelope que não está na lista', () => {
    const rows = [row('v2', 1, 20, { previous: 'ja-levada' }), row('outra', 1, 25)];

    expect(groupEnvelopeChains(rows).map((chain) => chain.map((item) => item.id))).toEqual([['v2'], ['outra']]);
  });

  it('a ligação só de um lado já basta', () => {
    const rows = [row('v1', 1, 10), row('v2', 1, 20, { previous: 'v1' })];

    expect(groupEnvelopeChains(rows)).toHaveLength(1);
  });
});

describe('planPersonalMoves', () => {
  it('leva para o time da unidade principal do dono e deixa quem não tem', () => {
    const rows = [
      row('a1', 1, 10, { supersededBy: 'a2' }),
      row('a2', 1, 20, { previous: 'a1' }),
      row('modelo', 1, 22),
      row('b1', 2, 15),
    ];
    const plan = planPersonalMoves(
      rows,
      new Map([
        [1, 42],
        [2, null],
      ]),
    );

    expect(plan.moves).toEqual([
      { envelopeIds: ['a1', 'a2'], ownerUserId: 1, toTeamId: 42 },
      { envelopeIds: ['modelo'], ownerUserId: 1, toTeamId: 42 },
    ]);
    expect(plan.stays).toEqual([{ envelopeIds: ['b1'], ownerUserId: 2 }]);
  });

  it('a cadeia inteira vai para o time do dono da primeira versão', () => {
    const rows = [row('v1', 1, 10, { supersededBy: 'v2' }), row('v2', 3, 20, { previous: 'v1' })];
    const plan = planPersonalMoves(
      rows,
      new Map([
        [1, 7],
        [3, 9],
      ]),
    );

    expect(plan.moves).toEqual([{ envelopeIds: ['v1', 'v2'], ownerUserId: 1, toTeamId: 7 }]);
  });

  it('versão ligada já num time da unidade principal: a cadeia vai para esse time', () => {
    const rows = [
      row('v2', 1, 20, { previous: 'v1-levada', supersededBy: 'v3' }),
      row('v3', 1, 30, { previous: 'v2' }),
    ];

    expect(linkedOutsideIds(groupEnvelopeChains(rows)[0])).toEqual(['v1-levada']);

    const sameUnit = new Map([
      [7, 'org-ser'],
      [9, 'org-ser'],
    ]);
    const plan = planPersonalMoves(rows, new Map([[1, 7]]), new Map([['v1-levada', 9]]), sameUnit);

    expect(plan.moves).toEqual([{ envelopeIds: ['v2', 'v3'], ownerUserId: 1, toTeamId: 9 }]);
  });

  // v.30: a versão ligada nunca puxa a cadeia para fora da unidade principal do dono, nem sem destino.
  it('versão ligada em outra unidade, ou dono sem time na principal: a cadeia não sai', () => {
    const rows = [row('v2', 1, 20, { previous: 'v1-levada' })];
    const otherUnit = new Map([
      [7, 'org-ser'],
      [34, 'org-jua'],
    ]);
    const plan = planPersonalMoves(rows, new Map([[1, 7]]), new Map([['v1-levada', 34]]), otherUnit);

    expect(plan.moves).toEqual([]);
    expect(plan.conflicts).toEqual([{ envelopeIds: ['v2'], ownerUserId: 1 }]);

    const noTarget = planPersonalMoves(rows, new Map([[1, null]]), new Map([['v1-levada', 34]]), otherUnit);

    expect(noTarget.moves).toEqual([]);
    expect(noTarget.stays).toEqual([{ envelopeIds: ['v2'], ownerUserId: 1 }]);
  });

  it('versão ligada fora da lista sem time de unidade: vale o time do dono', () => {
    const rows = [row('v2', 1, 20, { previous: 'v1-comum' })];

    expect(planPersonalMoves(rows, new Map([[1, 7]]), new Map([['v1-comum', null]])).moves[0]?.toTeamId).toBe(7);
  });

  it('versões ligadas em times de unidade diferentes: a cadeia fica e é conflito', () => {
    const rows = [row('v2', 1, 20, { previous: 'v1', supersededBy: 'v3' })];
    const plan = planPersonalMoves(
      rows,
      new Map([[1, 7]]),
      new Map([
        ['v1', 9],
        ['v3', 10],
      ]),
    );

    expect(plan.moves).toEqual([]);
    expect(plan.stays).toEqual([]);
    expect(plan.conflicts).toEqual([{ envelopeIds: ['v2'], ownerUserId: 1 }]);
  });

  it('dono sem entrada no mapa fica', () => {
    expect(planPersonalMoves([row('x', 5, 1)], new Map()).stays).toHaveLength(1);
  });
});

describe('countByOwner', () => {
  it('conta os envelopes de cada dono, mais envelopes primeiro', () => {
    expect(
      countByOwner([
        { envelopeIds: ['a'], ownerUserId: 2 },
        { envelopeIds: ['b', 'c'], ownerUserId: 1 },
        { envelopeIds: ['d'], ownerUserId: 2 },
        { envelopeIds: ['e'], ownerUserId: 3 },
      ]),
    ).toEqual([
      { userId: 1, count: 2 },
      { userId: 2, count: 2 },
      { userId: 3, count: 1 },
    ]);
  });
});

const units: UnitForMatch[] = [
  {
    organisationId: 'org-jua',
    hrUnitName: 'Juazeiro',
    teams: [
      { id: 12, name: 'Recursos  Humanos', url: 'juazeiro-rh' },
      { id: 11, name: 'Administrativo', url: 'juazeiro-administrativo' },
    ],
  },
  {
    organisationId: 'org-bon',
    hrUnitName: 'Bonfim',
    teams: [{ id: 21, name: 'Comercial', url: 'bonfim-comercial' }],
  },
];

describe('pickHrRecord', () => {
  it('prefere a linha ativa com unidade; sem ativa, a primeira com unidade', () => {
    const fired = { unidade: 'Juazeiro', setor: 'Administrativo', situacao: 'Desligado' };
    const active = { unidade: 'Bonfim', setor: 'Comercial', situacao: 'Ativo' };

    expect(pickHrRecord([fired, active])).toBe(active);
    expect(pickHrRecord([fired])).toBe(fired);
    expect(pickHrRecord([{ unidade: ' ', setor: 'X', situacao: 'Ativo' }])).toBeNull();
    expect(pickHrRecord([])).toBeNull();
  });
});

describe('matchUnitForHr e findSetorTeam', () => {
  it('casa a unidade pelo nome da v.26 e o time pelo nome do setor', () => {
    expect(matchUnitForHr('Senhor do Bonfim', units)?.organisationId).toBe('org-bon');
    expect(matchUnitForHr('JUAZEIRO', units)?.organisationId).toBe('org-jua');
    expect(matchUnitForHr('Juazeiro do Norte', units)).toBeNull();
    expect(findSetorTeam('recursos humanos', units[0].teams)?.id).toBe(12);
    expect(findSetorTeam('Logística', units[0].teams)).toBeNull();
  });

  it('o nome igual vence o que só termina com o nome', () => {
    const both = [
      { hrUnitName: 'Bonfim', id: 1 },
      { hrUnitName: 'Senhor do Bonfim', id: 2 },
    ];

    expect(matchUnitForHr('Senhor do Bonfim', both)?.id).toBe(2);
  });

  it('o time "Contratos para colaboradores" nunca conta', () => {
    expect(
      findSetorTeam('Contratos para colaboradores', [
        { id: 1, name: 'Contratos para colaboradores', url: 'contratos-colab-9' },
      ]),
    ).toBeNull();
  });
});

const STANDARD = ['Financeiro', 'Armazém', 'Vendas'];

describe('decidePlacement', () => {
  const withStandard: UnitForMatch[] = [
    { ...units[0], teams: [...units[0].teams, { id: 13, name: 'VENDAS', url: 'juazeiro-vendas' }] },
    units[1],
  ];
  const decide = (input: Partial<Parameters<typeof decidePlacement>[0]>) =>
    decidePlacement({
      hasCpfLink: true,
      hrAvailable: true,
      records: [{ unidade: 'Juazeiro', setor: 'Vendas', situacao: 'ativo' }],
      units: withStandard,
      standardNames: STANDARD,
      ...input,
    });

  it('põe na unidade do RH; o time só quando o setor tem o nome de um time padrão (v.32)', () => {
    expect(decide({})).toEqual({ status: 'PLACE', organisationId: 'org-jua', teamId: 13, setor: 'Vendas' });

    // Há um time "Administrativo" na unidade, mas não é padrão: só a unidade.
    for (const setor of ['Administrativo', 'Logística', null]) {
      expect(decide({ records: [{ unidade: 'Juazeiro', setor, situacao: null }] }), String(setor)).toEqual({
        status: 'PLACE',
        organisationId: 'org-jua',
        teamId: null,
        setor: null,
      });
    }

    // O time padrão que a unidade ainda não tem: só a unidade.
    expect(decide({ records: [{ unidade: 'Bonfim', setor: 'Vendas', situacao: null }] })).toEqual({
      status: 'PLACE',
      organisationId: 'org-bon',
      teamId: null,
      setor: null,
    });
  });

  it('dá o motivo de quem fica', () => {
    expect(decide({ hasCpfLink: false, hrAvailable: false })).toEqual({ status: 'LEFT', reason: 'NO_CPF_LINK' });
    expect(decide({ hrAvailable: false })).toEqual({ status: 'LEFT', reason: 'HR_UNAVAILABLE' });
    expect(decide({ records: [] })).toEqual({ status: 'LEFT', reason: 'HR_UNIT_NOT_FOUND' });
    expect(decide({ records: [{ unidade: 'Recife', setor: 'Vendas', situacao: null }] })).toEqual({
      status: 'LEFT',
      reason: 'HR_UNIT_NOT_FOUND',
    });
  });
});

describe('decidePlacement pelo código do RH (v.28)', () => {
  const coded: UnitForMatch[] = [
    {
      organisationId: 'org-jz',
      hrUnitName: 'RV-JZ',
      teams: [
        { id: 31, name: 'Vendas', url: 'juazeiro-vendas' },
        { id: 32, name: 'ARMAZEM', url: 'juazeiro-armazem' },
      ],
    },
  ];

  it('casa a unidade pelo código e o setor com sufixo vira o nome do time (gravado ajustado)', () => {
    expect(
      decidePlacement({
        hasCpfLink: true,
        hrAvailable: true,
        records: [{ unidade: 'RV-JZ', setor: 'VENDAS - JZ', situacao: 'ativo' }],
        units: coded,
        standardNames: STANDARD,
      }),
    ).toEqual({ status: 'PLACE', organisationId: 'org-jz', teamId: 31, setor: 'Vendas' });

    // Time feito à mão em maiúsculas: casa sem renomear; o setor gravado é o nome ajustado.
    expect(
      decidePlacement({
        hasCpfLink: true,
        hrAvailable: true,
        records: [{ unidade: 'RV-JZ', setor: 'ARMAZEM - JZ', situacao: 'ativo' }],
        units: coded,
        standardNames: STANDARD,
      }),
    ).toEqual({ status: 'PLACE', organisationId: 'org-jz', teamId: 32, setor: 'Armazém' });
  });

  it('findSetorTeam tira o sufixo do código dos dois lados', () => {
    const teams = [{ id: 5, name: 'Cobranca - JZ', url: 'jz-cobranca' }];

    expect(findSetorTeam('COBRANÇA', teams, 'RV-JZ')?.id).toBe(5);
    expect(findSetorTeam('COBRANCA - RV-JZ', teams, 'RV-JZ')?.id).toBe(5);
    expect(findSetorTeam('COBRANCA - PE', teams, 'RV-JZ')).toBeNull();
  });
});

describe('decidePrimaryUnit', () => {
  const base = { hasCpfLink: true, hrAvailable: true, hrOrganisationId: null };

  it('numa unidade só, é ela (mesmo com o RH fora do ar)', () => {
    expect(decidePrimaryUnit({ ...base, organisationIds: ['a'], hrAvailable: false })).toEqual({
      status: 'PRIMARY',
      organisationId: 'a',
    });
  });

  it('em várias: a do RH se estiver entre elas; senão, a primeira', () => {
    expect(decidePrimaryUnit({ ...base, organisationIds: ['a', 'b'], hrOrganisationId: 'b' })).toEqual({
      status: 'PRIMARY',
      organisationId: 'b',
    });
    expect(decidePrimaryUnit({ ...base, organisationIds: ['a', 'b'], hrOrganisationId: 'c' })).toEqual({
      status: 'PRIMARY',
      organisationId: 'a',
    });
    expect(decidePrimaryUnit({ ...base, organisationIds: ['a', 'b'], hasCpfLink: false })).toEqual({
      status: 'PRIMARY',
      organisationId: 'a',
    });
  });

  it('em várias, com vínculo e o RH fora do ar: fica para a próxima', () => {
    expect(decidePrimaryUnit({ ...base, organisationIds: ['a', 'b'], hrAvailable: false })).toEqual({
      status: 'LEFT',
      reason: 'HR_UNAVAILABLE',
    });
  });

  it('sem unidade: nada a decidir', () => {
    expect(decidePrimaryUnit({ ...base, organisationIds: [] })).toBeNull();
  });
});

describe('pickPrimaryUnitTeamForMove (a regra de getPrimaryUnitTeamForMove)', () => {
  const teams = [
    { teamId: 30, organisationId: 'org-jua', name: 'Recursos Humanos' },
    { teamId: 10, organisationId: 'org-bon', name: 'Comercial' },
    { teamId: 20, organisationId: 'org-jua', name: 'Administrativo' },
  ];

  it('o time do setor na unidade principal vence o de menor id', () => {
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-jua', setor: ' recursos HUMANOS', teams })).toBe(
      30,
    );
  });

  it('sem o setor: o de menor id na unidade principal', () => {
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-jua', setor: null, teams })).toBe(20);
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-jua', setor: 'Logística', teams })).toBe(20);
  });

  // v.30 (produção: notas levadas para Juazeiro · Estágio com a principal em Serrinha): nunca outra unidade.
  it('sem time na unidade principal: null, nunca o primeiro time de outra unidade', () => {
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-pet', setor: null, teams })).toBeNull();
  });

  it('o setor com o nome de um time de outra unidade não leva para lá', () => {
    const mixed = [
      { teamId: 34, organisationId: 'org-jua', name: 'Estágio' },
      { teamId: 50, organisationId: 'org-ser', name: 'ADM' },
    ];

    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-ser', setor: 'Estágio', teams: mixed })).toBe(50);
    expect(
      pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-ser', setor: 'ADM', teams: mixed.slice(0, 1) }),
    ).toBeNull();
  });

  it('setor gravado com o sufixo do código da unidade principal (v.28)', () => {
    const coded = [
      { teamId: 40, organisationId: 'org-jz', name: 'Armazém' },
      { teamId: 41, organisationId: 'org-jz', name: 'Estágio' },
    ];

    expect(
      pickPrimaryUnitTeamForMove({
        primaryOrganisationId: 'org-jz',
        setor: 'ESTAGIO - JZ',
        teams: coded,
        hrUnitName: 'RV-JZ',
      }),
    ).toBe(41);
    // Sem a unidade do RH, o sufixo não sai: o de menor id.
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-jz', setor: 'ESTAGIO - JZ', teams: coded })).toBe(
      40,
    );
  });

  it('sem unidade principal, ou sem time de unidade nenhum: fica', () => {
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: null, setor: null, teams })).toBeNull();
    expect(pickPrimaryUnitTeamForMove({ primaryOrganisationId: 'org-jua', setor: 'X', teams: [] })).toBeNull();
  });
});

describe('explainLeftPeople', () => {
  it('todo dono de envelope que fica aparece com um motivo', () => {
    const plan = {
      stays: [
        { envelopeIds: ['a'], ownerUserId: 1 },
        { envelopeIds: ['b', 'c'], ownerUserId: 2 },
        { envelopeIds: ['d'], ownerUserId: 3 },
      ],
      conflicts: [
        { envelopeIds: ['e'], ownerUserId: 4 },
        { envelopeIds: ['f'], ownerUserId: 1 },
      ],
    };

    expect(
      explainLeftPeople(
        [
          { userId: 1, reason: 'NO_CPF_LINK' },
          { userId: 5, reason: 'HR_UNIT_NOT_FOUND' },
        ],
        plan,
        new Map([[2, null]]),
      ),
    ).toEqual([
      { userId: 2, reason: 'NO_TEAM_IN_PRIMARY', count: 2 },
      { userId: 1, reason: 'NO_CPF_LINK', count: 2 },
      { userId: 4, reason: 'VERSIONS_IN_DIFFERENT_TEAMS', count: 1 },
      { userId: 3, reason: 'NO_PRIMARY_UNIT', count: 1 },
      { userId: 5, reason: 'HR_UNIT_NOT_FOUND', count: 0 },
    ]);
  });
});
