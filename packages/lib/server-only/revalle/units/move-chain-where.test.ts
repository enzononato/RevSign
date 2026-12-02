import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';

import { moveChainToTeamInTx } from './organize-by-hr';
import { personalEnvelopeWhere } from './organize-by-hr-where';

/**
 * v.32: o uso, não só o ajudante. O mover único grava com a lista da cadeia no filtro, também quando o filtro de quem chama
 * tem `id` (o do espaço pessoal, com um documento do representante gravado: a condição de 01/12).
 */

/** Casa um `where` só com as chaves que o teste usa (AND, id in / notIn); o resto conta como verdadeiro. */
const matches = (where: Prisma.EnvelopeWhereInput, id: string): boolean => {
  const and = where.AND === undefined ? [] : Array.isArray(where.AND) ? where.AND : [where.AND];
  const filter = where.id;

  if (!and.every((part) => matches(part, id))) {
    return false;
  }

  if (typeof filter !== 'object' || filter === null) {
    return true;
  }

  const inList = Array.isArray(filter.in) ? filter.in : null;
  const notIn = Array.isArray(filter.notIn) ? filter.notIn : [];

  return (inList === null || inList.includes(id)) && !notIn.includes(id);
};

describe('moveChainToTeamInTx', () => {
  it('só a cadeia pedida, com o documento do representante gravado', async () => {
    const all = ['da-ana', 'da-bia', 'do-caio', 'representante-1'];
    const found = (where: Prisma.EnvelopeWhereInput) => all.filter((id) => matches(where, id));
    const moved: string[] = [];
    const tx = {
      $queryRaw: vi.fn(),
      team: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 1,
          name: 'Vendas',
          url: 'juazeiro-vendas',
          organisation: { name: 'Juazeiro', type: 'ORGANISATION', revalleUnit: {} },
        }),
      },
      envelope: {
        findMany: vi.fn(({ where }: { where: Prisma.EnvelopeWhereInput }) =>
          Promise.resolve(
            found(where).map((id) => ({
              id,
              folder: null,
              team: { id: 9, name: 'Pessoal', organisation: { name: 'Pessoal', type: 'PERSONAL' } },
            })),
          ),
        ),
        updateMany: vi.fn(({ where }: { where: Prisma.EnvelopeWhereInput }) => {
          moved.push(...found(where));

          return Promise.resolve({ count: found(where).length });
        }),
      },
      documentAuditLog: { createMany: vi.fn() },
    };

    const count = await moveChainToTeamInTx(tx as unknown as Prisma.TransactionClient, {
      envelopeIds: ['da-ana'],
      toTeamId: 1,
      where: personalEnvelopeWhere({
        patrimonioUserId: null,
        patrimonioAccountMissing: false,
        representativeEnvelopeIds: ['representante-1'],
      }),
      actor: { id: 1, name: null, email: 'ti@exemplo.com' },
      requestMetadata: undefined,
      origin: 'ORGANIZE',
    });

    expect(moved).toEqual(['da-ana']);
    expect(count).toBe(1);
  });
});
