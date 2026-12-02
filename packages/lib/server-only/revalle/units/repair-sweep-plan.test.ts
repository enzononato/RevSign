import { describe, expect, it } from 'vitest';

import { type LastMoveEvent, planSweepRepair, type RepairInput, type RepairRow } from './repair-sweep-plan';

// Times: 9 e 19 = espaços pessoais (pessoas 1 e 2); 34 = Juazeiro · Estágio; 50 = Serrinha · ADM; 60 = Bonfim · Compras.
const ORG = new Map<number, string>([
  [9, 'pessoal-1'],
  [19, 'pessoal-2'],
  [34, 'org-jua'],
  [50, 'org-ser'],
  [60, 'org-bon'],
]);

const row = (
  id: string,
  userId: number,
  teamId: number,
  minute: number,
  links: { previous?: string; supersededBy?: string } = {},
): RepairRow => ({
  id,
  userId,
  teamId,
  createdAt: new Date(Date.UTC(2026, 11, 1, 4, minute)),
  deletedAt: null,
  previousEnvelopeId: links.previous ?? null,
  supersededByEnvelopeId: links.supersededBy ?? null,
});

const swept = (envelopeId: string, fromTeamId: number, toTeamId = 34): LastMoveEvent => ({
  envelopeId,
  kind: 'MOVED',
  fromUnitName: null,
  fromTeamId,
  toTeamId,
});

const input = (rows: RepairRow[], events: LastMoveEvent[], overrides: Partial<RepairInput> = {}): RepairInput => ({
  events,
  rows,
  organisationOfTeam: ORG,
  personalTeamIds: new Set([9, 19]),
  primaryOrganisationByUser: new Map([
    [1, 'org-ser'],
    [2, 'org-bon'],
  ]),
  personalTeamsByUser: new Map([
    [1, [9]],
    [2, [19]],
  ]),
  systemIds: new Set(),
  ...overrides,
});

describe('planSweepRepair', () => {
  it('a varrida de 01/12: o que foi para o time de outra pessoa volta ao espaço pessoal de cada dono', () => {
    const plan = planSweepRepair(input([row('a', 1, 34, 1), row('b', 2, 34, 2)], [swept('a', 9), swept('b', 19)]));

    expect(plan.chains).toEqual([
      { ownerUserId: 1, envelopes: [{ id: 'a', teamId: 34 }], toTeamId: 9 },
      { ownerUserId: 2, envelopes: [{ id: 'b', teamId: 34 }], toTeamId: 19 },
    ]);
  });

  it('o que está na unidade principal do dono fica', () => {
    const plan = planSweepRepair(input([row('a', 1, 50, 1)], [swept('a', 9, 50)]));

    expect(plan.chains).toEqual([]);
  });

  it('dono sem time na unidade principal (ou admin do sistema): volta', () => {
    const plan = planSweepRepair(
      input([row('a', 1, 50, 1)], [swept('a', 9, 50)], { primaryOrganisationByUser: new Map([[1, null]]) }),
    );

    expect(plan.chains.map((chain) => chain.toTeamId)).toEqual([9]);
  });

  it('mudado depois à mão, já devolvido, mudado sem evento ou de uso do sistema: fica', () => {
    const human: LastMoveEvent = {
      envelopeId: 'h',
      kind: 'MOVED',
      fromUnitName: 'Serrinha',
      fromTeamId: 50,
      toTeamId: 34,
    };
    const reverted: LastMoveEvent = {
      envelopeId: 'r',
      kind: 'REVERTED',
      fromUnitName: null,
      fromTeamId: 34,
      toTeamId: 9,
    };
    const plan = planSweepRepair(
      input(
        [row('h', 1, 34, 1), row('r', 1, 34, 2), row('m', 1, 60, 3), row('s', 1, 34, 4)],
        [human, reverted, swept('m', 9, 34), swept('s', 9)],
        { systemIds: new Set(['s']) },
      ),
    );

    expect(plan.chains).toEqual([]);
    expect(plan.skipped).toMatchObject({ humanMoved: 1, reverted: 1, movedSince: 1, system: 1 });
  });

  it('a cadeia volta junta; uma versão num lugar certo segura a cadeia', () => {
    const chain = [row('v1', 1, 34, 1, { supersededBy: 'v2' }), row('v2', 1, 34, 2, { previous: 'v1' })];
    const together = planSweepRepair(input(chain, [swept('v1', 9), swept('v2', 9)]));

    expect(together.chains).toEqual([
      {
        ownerUserId: 1,
        envelopes: [
          { id: 'v1', teamId: 34 },
          { id: 'v2', teamId: 34 },
        ],
        toTeamId: 9,
      },
    ]);

    const held = planSweepRepair(
      input([row('v1', 1, 34, 1, { supersededBy: 'v2' }), row('v2', 1, 50, 2, { previous: 'v1' })], [swept('v1', 9)]),
    );

    expect(held.chains).toEqual([]);
    expect(held.skipped.conflict).toBe(1);
  });

  it('time pessoal do evento que não é mais do dono: o espaço pessoal atual dele; sem nenhum, fica', () => {
    const other = planSweepRepair(input([row('a', 1, 34, 1)], [swept('a', 19)]));

    expect(other.chains[0]?.toTeamId).toBe(9);

    const none = planSweepRepair(input([row('a', 1, 34, 1)], [swept('a', 9)], { personalTeamsByUser: new Map() }));

    expect(none.chains).toEqual([]);
    expect(none.skipped.noPersonalTeam).toBe(1);
  });
});
