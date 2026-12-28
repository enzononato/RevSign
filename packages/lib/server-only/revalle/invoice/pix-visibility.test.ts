import { beforeEach, describe, expect, it, vi } from 'vitest';

const findEnvelope = vi.fn();
const findUser = vi.fn();
const findFinanceMember = vi.fn();
const findFiles = vi.fn();

vi.mock('@documenso/prisma', () => ({
  prisma: {
    envelope: { findUnique: findEnvelope },
    user: { findUnique: findUser },
    revalleFinanceMember: { findUnique: findFinanceMember },
    revalleInvoiceFile: { findMany: findFiles },
  },
}));

const { withPixKeyVisibility } = await import('./pix-visibility');

const KEY = '11222333000181';
const MASKED = '11.***.***/****-81';

const note = (envelopeItemId: string) => ({
  envelopeItemId,
  payment: { method: 'PIX', pixKey: KEY, pixKeyType: 'CNPJ' },
});

// Um envio com duas notas de revendas diferentes (Alagoinhas e Serrinha), as duas com PIX.
const state = { documents: [note('item-al'), note('item-se'), { envelopeItemId: 'item-boleto', payment: null }] };
const keys = (result: typeof state) => result.documents.map((document) => document.payment?.pixKey ?? null);

const as = ({
  status = 'PENDING',
  roles = ['USER'],
  isFinance = false,
  scopeItemIds = [] as string[],
}: {
  status?: string;
  roles?: string[];
  isFinance?: boolean;
  scopeItemIds?: string[];
}) => {
  findEnvelope.mockResolvedValue({ status });
  findUser.mockResolvedValue({ roles });
  findFinanceMember.mockResolvedValue(isFinance ? { userId: 7 } : null);
  findFiles.mockResolvedValue(scopeItemIds.map((envelopeItemId) => ({ envelopeItemId })));
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('v.62: a chave PIX no estado da nota (revalle.invoice.get)', () => {
  it('rascunho: quem envia vê a chave inteira, como digitou (nada é consultado)', async () => {
    as({ status: 'DRAFT' });

    expect(keys(await withPixKeyVisibility(state, { envelopeId: 'env', userId: 7 }))).toEqual([KEY, KEY, null]);
    expect(findUser).not.toHaveBeenCalled();
  });

  it('depois do envio, o remetente, quem assina e a Contabilidade veem mascarada', async () => {
    as({});

    expect(keys(await withPixKeyVisibility(state, { envelopeId: 'env', userId: 7 }))).toEqual([MASKED, MASKED, null]);
    expect(findFiles).not.toHaveBeenCalled();
  });

  it('o admin vê todas inteiras', async () => {
    as({ roles: ['USER', 'ADMIN'] });

    expect(keys(await withPixKeyVisibility(state, { envelopeId: 'env', userId: 7 }))).toEqual([KEY, KEY, null]);
  });

  it('o Financeiro vê inteira só a nota da revenda dele (o escopo de cada nota)', async () => {
    as({ isFinance: true, scopeItemIds: ['item-al'] });

    expect(keys(await withPixKeyVisibility(state, { envelopeId: 'env', userId: 7 }))).toEqual([KEY, MASKED, null]);

    const where = findFiles.mock.calls[0][0].where;

    expect(where).toMatchObject({ envelopeId: 'env', kind: 'NF' });
    expect(where.OR).toHaveLength(2);
  });

  it('o Financeiro sem nenhuma nota da revenda dele vê todas mascaradas', async () => {
    as({ isFinance: true, scopeItemIds: [] });

    expect(keys(await withPixKeyVisibility(state, { envelopeId: 'env', userId: 7 }))).toEqual([MASKED, MASKED, null]);
  });

  it('sem chave nenhuma, não consulta o banco', async () => {
    const result = await withPixKeyVisibility(
      { documents: [{ envelopeItemId: 'a', payment: null }] },
      {
        envelopeId: 'env',
        userId: 7,
      },
    );

    expect(result.documents[0].payment).toBeNull();
    expect(findEnvelope).not.toHaveBeenCalled();
  });
});

describe('v.65: a chave que veio da chave aprovada do fornecedor', () => {
  const fromSupplier = {
    documents: [
      {
        envelopeItemId: 'item-al',
        payment: { method: 'PIX', pixKey: KEY, pixKeyType: 'CNPJ', pixKeyFromSupplier: true },
      },
      note('item-se'),
    ],
  };

  it('no rascunho, quem envia vê mascarada a chave do fornecedor e inteira a que digitou', async () => {
    as({ status: 'DRAFT' });

    expect(keys(await withPixKeyVisibility(fromSupplier as never, { envelopeId: 'env', userId: 7 }))).toEqual([
      MASKED,
      KEY,
    ]);
  });

  it('no rascunho, o admin vê a chave do fornecedor inteira', async () => {
    as({ status: 'DRAFT', roles: ['USER', 'ADMIN'] });

    expect(keys(await withPixKeyVisibility(fromSupplier as never, { envelopeId: 'env', userId: 7 }))).toEqual([
      KEY,
      KEY,
    ]);
  });
});
