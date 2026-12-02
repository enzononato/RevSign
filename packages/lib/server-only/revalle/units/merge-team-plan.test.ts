import { describe, expect, it } from 'vitest';

import { decideMergePerson, planMergeEnvelopes } from './merge-team-plan';
import type { InvoiceChainRow } from './move-invoice-unit-plan';

const row = (id: string, teamId: number, overrides: Partial<InvoiceChainRow> = {}): InvoiceChainRow => ({
  id,
  userId: 1,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  previousEnvelopeId: null,
  supersededByEnvelopeId: null,
  teamId,
  deletedAt: null,
  ...overrides,
});

describe('decideMergePerson', () => {
  it('sem time padrão: o escolhido, com o papel dela', () => {
    expect(decideMergePerson({ standardHere: null, standardElsewhere: null }, 'Vendas')).toEqual({
      teamName: 'Vendas',
      keepsOldRole: true,
      hasStandardTeam: false,
    });
  });

  it('o time padrão que ela já tem vence; o papel antigo não vai para ele', () => {
    expect(decideMergePerson({ standardHere: 'Frota', standardElsewhere: null }, 'Vendas')).toEqual({
      teamName: 'Frota',
      keepsOldRole: false,
      hasStandardTeam: true,
    });
    expect(decideMergePerson({ standardHere: null, standardElsewhere: 'Frota' }, 'Vendas')).toEqual({
      teamName: 'Frota',
      keepsOldRole: false,
      hasStandardTeam: true,
    });
    expect(decideMergePerson({ standardHere: 'Vendas', standardElsewhere: null }, 'Vendas').keepsOldRole).toBe(false);
    // Acabou de escolher na tela: a escolha vale, mesmo antes de ela entrar no time.
    expect(decideMergePerson({ standardHere: null, standardElsewhere: null, chosen: 'Frota' }, 'Vendas')).toMatchObject(
      { teamName: 'Frota', keepsOldRole: false },
    );
    expect(
      decideMergePerson({ standardHere: null, standardElsewhere: null, chosen: 'Vendas' }, 'Vendas').keepsOldRole,
    ).toBe(false);
  });
});

describe('planMergeEnvelopes', () => {
  // 10: antigo; 11 e 12: padrão da unidade; 20: outra unidade.
  const plan = (rows: InvoiceChainRow[]) =>
    planMergeEnvelopes({ rows, fromTeamId: 10, toTeamId: 11, standardTeamIds: new Set([11, 12]) });

  it('só o que está no time antigo, com o dono de cada um', () => {
    expect(plan([row('a', 10), row('b', 10, { userId: 2 }), row('c', 20)])).toEqual([
      { chainIds: ['a'], toTeamId: 11, moves: [{ id: 'a', userId: 1 }] },
      { chainIds: ['b'], toTeamId: 11, moves: [{ id: 'b', userId: 2 }] },
    ]);
  });

  it('a versão que já acompanhou a pessoa puxa as outras para o mesmo time', () => {
    const [chain] = plan([
      row('v1', 10, { supersededByEnvelopeId: 'v2' }),
      row('v2', 12, { previousEnvelopeId: 'v1', createdAt: new Date('2026-12-02') }),
    ]);

    expect(chain).toEqual({ chainIds: ['v1', 'v2'], toTeamId: 12, moves: [{ id: 'v1', userId: 1 }] });
  });
});
