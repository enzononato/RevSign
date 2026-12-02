import { describe, expect, it } from 'vitest';

import { type BringPerson, type BringRow, type BringTeam, planBringDocuments } from './bring-documents-plan';

// Unidade A: 10 antigo, 11 Vendas, 12 Frota. Unidade B: 20 antigo, 21 Vendas. Pessoal: 90 (dono 1), 91 (dono 2). 99: fora.
const teams = new Map<number, BringTeam>([
  [10, { organisationId: 'A', kind: 'UNIT', isStandard: false }],
  [11, { organisationId: 'A', kind: 'UNIT', isStandard: true }],
  [12, { organisationId: 'A', kind: 'UNIT', isStandard: true }],
  [20, { organisationId: 'B', kind: 'UNIT', isStandard: false }],
  [21, { organisationId: 'B', kind: 'UNIT', isStandard: true }],
  [90, { organisationId: 'P1', kind: 'PERSONAL', isStandard: false }],
  [91, { organisationId: 'P2', kind: 'PERSONAL', isStandard: false }],
  [99, { organisationId: 'X', kind: 'OTHER', isStandard: false }],
]);

const person = (overrides: Partial<BringPerson> = {}): BringPerson => ({
  isSystemAdmin: false,
  unitIds: new Set(['A']),
  standardTeamByUnit: new Map([['A', 11]]),
  primaryUnitId: 'A',
  ...overrides,
});

// 1: Vendas em A. 2: Frota em A. 3: sem time padrão.
const people = new Map<number, BringPerson>([
  [1, person()],
  [2, person({ standardTeamByUnit: new Map([['A', 12]]) })],
  [3, person({ standardTeamByUnit: new Map() })],
]);

const row = (id: string, teamId: number, overrides: Partial<BringRow> = {}): BringRow => ({
  id,
  userId: 1,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  previousEnvelopeId: null,
  supersededByEnvelopeId: null,
  teamId,
  deletedAt: null,
  isTemplate: false,
  isInvoice: false,
  ...overrides,
});

const plan = (rows: BringRow[], overrides: Partial<Parameters<typeof planBringDocuments>[0]> = {}) =>
  planBringDocuments({
    rows,
    teams,
    people,
    systemIds: new Set(),
    humanMovedIds: new Set(),
    maybeHumanMovedIds: new Set(),
    ...overrides,
  });

const targets = (result: ReturnType<typeof plan>) =>
  Object.fromEntries(result.chains.flatMap((chain) => chain.moves.map((move) => [move.id, chain.toTeamId])));

describe('planBringDocuments', () => {
  it('vários donos no mesmo time antigo: cada documento só para o time do dono', () => {
    const result = plan([row('a', 10), row('b', 10, { userId: 2 }), row('c', 10, { userId: 3 })]);

    expect(targets(result)).toEqual({ a: 11, b: 12 });
    expect(result.chains.every((chain) => chain.chainIds.length === 1)).toBe(true);
    expect(result.stays).toEqual([{ ownerUserId: 3, reason: 'NO_STANDARD_TEAM', count: 1, envelopeId: 'c' }]);
  });

  it('na unidade em que está: o time dela naquela unidade; fora dela ou no pessoal: a principal', () => {
    const both = new Map([
      [
        1,
        person({
          unitIds: new Set(['A', 'B']),
          standardTeamByUnit: new Map([
            ['A', 11],
            ['B', 21],
          ]),
        }),
      ],
    ]);

    expect(targets(plan([row('em-b', 20)], { people: both }))).toEqual({ 'em-b': 21 });
    expect(targets(plan([row('fora', 20), row('pessoal', 90)]))).toEqual({ fora: 11, pessoal: 11 });
  });

  it('a nota que muda de unidade aparece à parte, uma vez por cadeia', () => {
    const result = plan([
      row('v1', 20, { isInvoice: true, supersededByEnvelopeId: 'v2' }),
      row('v2', 21, { isInvoice: true, previousEnvelopeId: 'v1', createdAt: new Date('2026-12-02') }),
      row('comum', 20),
      row('mesma-unidade', 10, { isInvoice: true }),
      row('do-pessoal', 90, { isInvoice: true }),
    ]);

    expect(result.invoiceUnitChanges).toEqual([
      { envelopeId: 'do-pessoal', ownerUserId: 1, fromOrganisationId: null, toOrganisationId: 'A' },
      { envelopeId: 'v2', ownerUserId: 1, fromOrganisationId: 'B', toOrganisationId: 'A' },
    ]);
    expect(result.chains.find((chain) => chain.chainIds.includes('v1'))?.moves).toHaveLength(2);
  });

  it('fica: mudado à mão para fora, modelo de time padrão, sistema, pessoal do admin, fora das unidades, outro dono', () => {
    const reasonOf = (rows: BringRow[], overrides: Partial<Parameters<typeof planBringDocuments>[0]> = {}) => {
      const result = plan(rows, overrides);

      expect(result.chains).toEqual([]);

      return result.stays[0].reason;
    };
    const admin = new Map([[1, person({ isSystemAdmin: true })]]);

    expect(reasonOf([row('x', 20)], { humanMovedIds: new Set(['x']) })).toBe('HUMAN_MOVED');
    expect(reasonOf([row('x', 20, { isInvoice: true })], { maybeHumanMovedIds: new Set(['x']) })).toBe(
      'MAYBE_HUMAN_MOVED',
    );
    expect(reasonOf([row('x', 12, { isTemplate: true })])).toBe('STANDARD_TEMPLATE');
    expect(reasonOf([row('x', 10)], { systemIds: new Set(['x']) })).toBe('SYSTEM');
    expect(reasonOf([row('x', 90)], { people: admin })).toBe('ADMIN_PERSONAL');
    expect(reasonOf([row('x', 99)])).toBe('OUTSIDE_UNITS');
    expect(
      reasonOf([row('x', 10, { supersededByEnvelopeId: 'y' }), row('y', 10, { previousEnvelopeId: 'x', userId: 2 })]),
    ).toBe('OTHER_OWNER');
    expect(reasonOf([row('x', 90)], { people: new Map([[1, person({ primaryUnitId: null })]]) })).toBe(
      'NO_TEAM_IN_PRIMARY',
    );
    expect(reasonOf([row('x', 20)], { people: new Map([[1, person({ unitIds: new Set(['A', 'B']) })]]) })).toBe(
      'NO_TEAM_IN_UNIT',
    );
  });

  it('a saída antiga do pessoal só segura nota em unidade alheia', () => {
    const maybe = { maybeHumanMovedIds: new Set(['x']) };

    expect(targets(plan([row('x', 20)], maybe))).toEqual({ x: 11 });
    expect(targets(plan([row('x', 10, { isInvoice: true })], maybe))).toEqual({ x: 11 });
  });

  it('a mão do admin dentro de uma unidade dela não segura; uma versão mudada à mão segura a cadeia', () => {
    expect(targets(plan([row('x', 12)], { humanMovedIds: new Set(['x']) }))).toEqual({ x: 11 });
    expect(
      plan(
        [
          row('v1', 20, { supersededByEnvelopeId: 'v2' }),
          row('v2', 10, { previousEnvelopeId: 'v1', createdAt: new Date('2026-12-02') }),
        ],
        { humanMovedIds: new Set(['v1']) },
      ).stays[0].reason,
    ).toBe('HUMAN_MOVED');
  });

  it('modelo de time antigo e os documentos do admin nas unidades vão; rodar de novo não leva nada', () => {
    const rows = [row('modelo', 10, { isTemplate: true }), row('fora', 20), row('pessoal', 90), row('certo', 11)];
    const first = plan(rows);
    const target = targets(first);

    expect(target).toEqual({ modelo: 11, fora: 11, pessoal: 11 });
    expect(plan(rows.map((item) => ({ ...item, teamId: target[item.id] ?? item.teamId }))).chains).toEqual([]);
    expect(targets(plan([row('x', 10)], { people: new Map([[1, person({ isSystemAdmin: true })]]) }))).toEqual({
      x: 11,
    });
  });
});
