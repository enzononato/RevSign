import { describe, expect, it } from 'vitest';

import { chainEnvelopeWhere, personalEnvelopeWhere, type SystemAccounts } from './organize-by-hr-where';

const system: SystemAccounts = {
  patrimonioUserId: null,
  patrimonioAccountMissing: false,
  representativeEnvelopeIds: ['representante-1'],
};

// v.30, causa da produção: `{ id: { in: cadeia }, ...personalEnvelopeWhere(system) }` perdia a cadeia (o `id` do filtro
// do pessoal, com os documentos do representante, ficava por cima) e o "Organizar pelo RH" levava todo o espaço pessoal
// de todos para o time da primeira cadeia.
describe('chainEnvelopeWhere', () => {
  it('o espalhar antigo perde a lista da cadeia quando há documento do representante', () => {
    const spread = { id: { in: ['nota-1'] }, ...personalEnvelopeWhere(system) };

    expect(spread.id).toEqual({ notIn: ['representante-1'] });
  });

  it('mantém a lista da cadeia e o filtro do pessoal juntos', () => {
    const where = chainEnvelopeWhere(['nota-1', 'nota-2'], personalEnvelopeWhere(system));

    expect(where).toEqual({
      AND: [{ id: { in: ['nota-1', 'nota-2'] } }, expect.objectContaining({ id: { notIn: ['representante-1'] } })],
    });
  });
});
