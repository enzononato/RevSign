import { describe, expect, it } from 'vitest';

import type { InvoiceChainRow } from './move-invoice-unit-plan';
import { planFollowPerson } from './person-documents-plan';

const row = (id: string, overrides: Partial<InvoiceChainRow> = {}): InvoiceChainRow => ({
  id,
  userId: 1,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  previousEnvelopeId: null,
  supersededByEnvelopeId: null,
  teamId: 10,
  deletedAt: null,
  ...overrides,
});

// Unidade A: times 10 (antigo), 11 (novo) e 12; unidade B: 20.
const plan = (rows: InvoiceChainRow[]) =>
  planFollowPerson({ rows, ownerUserId: 1, toTeamId: 11, unitTeamIds: new Set([10, 11, 12]) });

describe('planFollowPerson', () => {
  it('uma cadeia por documento, com o time de onde sai', () => {
    expect(plan([row('a'), row('b')]).chains).toEqual([
      { chainIds: ['a'], ownerUserId: 1, toTeamId: 11, moves: [{ id: 'a', fromTeamId: 10 }] },
      { chainIds: ['b'], ownerUserId: 1, toTeamId: 11, moves: [{ id: 'b', fromTeamId: 10 }] },
    ]);
  });

  it('leva a cadeia inteira dentro da unidade e nunca entre unidades', () => {
    const { chains } = plan([
      row('v1', { supersededByEnvelopeId: 'v2', teamId: 12 }),
      row('v2', { previousEnvelopeId: 'v1', supersededByEnvelopeId: 'v3', createdAt: new Date('2026-12-02') }),
      row('v3', { previousEnvelopeId: 'v2', teamId: 20, createdAt: new Date('2026-12-03') }),
    ]);

    expect(chains).toHaveLength(1);
    expect(chains[0].chainIds).toEqual(['v1', 'v2', 'v3']);
    expect(chains[0].moves).toEqual([
      { id: 'v1', fromTeamId: 12 },
      { id: 'v2', fromTeamId: 10 },
    ]);
  });

  it('cadeia com versão de outra pessoa não sai; o que já está no destino não conta', () => {
    const result = plan([
      row('v1', { supersededByEnvelopeId: 'v2' }),
      row('v2', { previousEnvelopeId: 'v1', userId: 2 }),
      row('certo', { teamId: 11 }),
    ]);

    expect(result.chains).toEqual([]);
    expect(result.otherOwnerCount).toBe(1);
  });
});
