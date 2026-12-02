import { describe, expect, it } from 'vitest';

import { chainHead, nextChainFrontier, normalizeMoveReason, planChainMove } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';

const row = (
  id: string,
  minute: number,
  {
    previous,
    supersededBy,
    teamId = 1,
    deleted = false,
  }: {
    previous?: string;
    supersededBy?: string;
    teamId?: number;
    deleted?: boolean;
  } = {},
) => ({
  id,
  userId: 7,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  teamId,
  deletedAt: deleted ? new Date(Date.UTC(2026, 0, 2)) : null,
  previousEnvelopeId: previous ?? null,
  supersededByEnvelopeId: supersededBy ?? null,
});

describe('nextChainFrontier', () => {
  it('segue a versão anterior e a seguinte que ainda não foram lidas', () => {
    const rows = [row('v2', 20, { previous: 'v1', supersededBy: 'v3' })];

    expect(nextChainFrontier(rows, new Set(['v2'])).sort()).toEqual(['v1', 'v3']);
  });

  it('para quando a cadeia fecha (nada de volta ao que já foi visto)', () => {
    const rows = [row('v1', 10, { supersededBy: 'v2' }), row('v2', 20, { previous: 'v1' })];

    expect(nextChainFrontier(rows, new Set(['v1', 'v2']))).toEqual([]);
  });
});

describe('planChainMove', () => {
  it('leva só as versões fora do time de destino', () => {
    const chain = [row('v1', 10, { teamId: 5 }), row('v2', 20, { teamId: 9 }), row('v3', 30, { teamId: 5 })];

    expect(planChainMove(chain, 9)).toEqual({ moveIds: ['v1', 'v3'], alreadyIds: ['v2'] });
  });

  it('cadeia já toda no destino: nada a levar', () => {
    expect(planChainMove([row('v1', 10, { teamId: 9 })], 9)).toEqual({ moveIds: [], alreadyIds: ['v1'] });
  });
});

describe('chainHead', () => {
  it('a versão mais nova que não foi excluída representa a nota', () => {
    const chain = groupEnvelopeChains([
      row('v1', 10, { supersededBy: 'v2', deleted: true }),
      row('v2', 20, { previous: 'v1', supersededBy: 'v3' }),
      row('v3', 30, { previous: 'v2', deleted: true }),
    ])[0];

    expect(chainHead(chain).id).toBe('v2');
  });

  it('todas excluídas: a mais nova', () => {
    const chain = [row('v1', 10, { deleted: true }), row('v2', 20, { deleted: true })];

    expect(chainHead(chain).id).toBe('v2');
  });
});

describe('normalizeMoveReason', () => {
  it('tira espaços sobrando e vazio vira null', () => {
    expect(normalizeMoveReason('  nota   da  unidade\nnova ')).toBe('nota da unidade nova');
    expect(normalizeMoveReason('   ')).toBeNull();
    expect(normalizeMoveReason(undefined)).toBeNull();
  });
});
