import { describe, expect, it } from 'vitest';

import { type LastMoveEvent, planSweepRepair, type RepairInput, type RepairRow } from './repair-sweep-plan';

// Times: 9 e 19 = espaços pessoais (pessoas 1 e 2); 34 = Juazeiro · Estágio; 35 = Juazeiro · Comercial;
// 50 = Serrinha · ADM; 60 = Bonfim · Compras. Time estrito: pessoa 1 = 50 (Serrinha · ADM); pessoa 2 = 60.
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
  id: `ev-${envelopeId}`,
  envelopeId,
  kind: 'MOVED',
  fromUnitName: null,
  fromTeamId,
  toTeamId,
  isV30: false,
});

const input = (rows: RepairRow[], events: LastMoveEvent[], overrides: Partial<RepairInput> = {}): RepairInput => ({
  events,
  sweptEventIds: new Set(events.map((event) => event.id)),
  rows,
  personalTeamIds: new Set([9, 19]),
  existingTeamIds: new Set([9, 19, 34, 35, 50, 60]),
  primaryTeamByUser: new Map([
    [1, 50],
    [2, 60],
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
      { ownerUserId: 1, chainIds: ['a'], envelopes: [{ id: 'a', teamId: 34 }], toTeamId: 9, staysPersonal: false },
      { ownerUserId: 2, chainIds: ['b'], envelopes: [{ id: 'b', teamId: 34 }], toTeamId: 19, staysPersonal: false },
    ]);
  });

  it('C1: na unidade certa mas no time errado (Juazeiro · Estágio para quem é de Juazeiro · Comercial): volta', () => {
    const plan = planSweepRepair(
      input([row('a', 1, 34, 1)], [swept('a', 9)], { primaryTeamByUser: new Map([[1, 35]]) }),
    );

    expect(plan.chains.map((chain) => chain.envelopes)).toEqual([[{ id: 'a', teamId: 34 }]]);
  });

  it('o que está no time estrito do dono fica', () => {
    const plan = planSweepRepair(input([row('a', 1, 50, 1)], [swept('a', 9, 50)]));

    expect(plan.chains).toEqual([]);
  });

  it('dono sem time na unidade principal (ou admin do sistema): volta e fica no pessoal depois do Organizar', () => {
    const plan = planSweepRepair(
      input([row('a', 1, 50, 1)], [swept('a', 9, 50)], { primaryTeamByUser: new Map([[1, null]]) }),
    );

    expect(plan.chains).toMatchObject([{ toTeamId: 9, staysPersonal: true }]);
  });

  it('C2: fora de um lote da varrida (mover de um dono só) ou gravado pela v.30: fica', () => {
    const single = planSweepRepair(input([row('a', 1, 34, 1)], [swept('a', 9)], { sweptEventIds: new Set() }));

    expect(single.chains).toEqual([]);
    expect(single.skipped.notSweep).toBe(1);

    const v30 = planSweepRepair(input([row('a', 1, 34, 1)], [{ ...swept('a', 9), isV30: true }]));

    expect(v30.chains).toEqual([]);
    expect(v30.skipped.movedSince).toBe(1);
  });

  it('mudado depois à mão, já devolvido, mudado sem evento ou de uso do sistema: fica', () => {
    const human: LastMoveEvent = {
      id: 'ev-h',
      envelopeId: 'h',
      kind: 'MOVED',
      fromUnitName: 'Serrinha',
      fromTeamId: 50,
      toTeamId: 34,
      isV30: true,
    };
    const reverted: LastMoveEvent = {
      id: 'ev-r',
      envelopeId: 'r',
      kind: 'REVERTED',
      fromUnitName: 'Juazeiro',
      fromTeamId: 34,
      toTeamId: 9,
      isV30: true,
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
        chainIds: ['v1', 'v2'],
        envelopes: [
          { id: 'v1', teamId: 34 },
          { id: 'v2', teamId: 34 },
        ],
        toTeamId: 9,
        staysPersonal: false,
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
