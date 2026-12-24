import { beforeEach, describe, expect, it, vi } from 'vitest';

const findEnvelopes = vi.fn();
const queryRaw = vi.fn();
const findUnits = vi.fn();

vi.mock('@documenso/prisma', () => ({
  prisma: {
    envelope: { findMany: findEnvelopes },
    revalleUnit: { findMany: findUnits },
    $queryRaw: queryRaw,
  },
}));

const { parseAdminDocumentParams } = await import('../../../revalle/admin-documents/filters');
const { buildAdminDocumentsWhere, exportAdminDocumentsCsv, findAdminDocuments, getAdminDocumentFilterOptions } =
  await import('./find');

const DATE = new Date('2026-12-10T12:00:00.000Z');

const envelope = (id: string, unitName: string) => ({
  id,
  title: `Documento ${id}`,
  status: 'PENDING',
  deletedAt: null,
  externalId: null,
  user: { name: 'Ana', email: 'ana@empresa.test' },
  team: {
    name: 'Financeiro',
    url: `financeiro-${id}`,
    organisation: { name: unitName, type: 'ORGANISATION', revalleUnit: { organisationId: `org_${id}` } },
  },
  recipients: [],
  revalleInvoice: null,
  revallePatrimonioTermo: null,
  revalleBulkSendQueue: null,
});

const revendaCondition = (value: string) => ({
  team: { organisation: { OR: [{ id: value }, { url: value }] } },
});

/** As condições do primeiro `findMany` (o dos ids), onde vão os filtros. */
const firstWhereConditions = () => findEnvelopes.mock.calls[0][0].where.AND as unknown[];

beforeEach(() => {
  findEnvelopes.mockReset();
  queryRaw.mockReset();
  findUnits.mockReset();

  findEnvelopes.mockImplementation(async (args: { select: Record<string, unknown> }) =>
    'title' in args.select ? [envelope('a', 'Juazeiro')] : [{ id: 'a' }],
  );
  queryRaw.mockResolvedValue([{ id: 'a', date: DATE }]);
});

describe('v.60: filtro "Revenda" em Admin → Documentos', () => {
  it('sem revenda: nenhuma condição de organização', () => {
    const where = buildAdminDocumentsWhere({});

    expect(where?.AND).toHaveLength(1);
    expect(JSON.stringify(where)).not.toContain('organisation');
  });

  it('com revenda: pelo id ou pelo url da organização', () => {
    const where = buildAdminDocumentsWhere({ organisationId: 'juazeiro' });

    expect(where?.AND).toContainEqual(revendaCondition('juazeiro'));
  });

  it('o espaço pessoal continua um valor à parte', () => {
    const where = buildAdminDocumentsWhere({ organisationId: 'pessoal' });

    expect(where?.AND).toContainEqual({
      team: { organisation: { type: 'PERSONAL', revalleUnit: { is: null } } },
    });
    expect(where?.AND).not.toContainEqual(revendaCondition('pessoal'));
  });

  it('a lista e a contagem usam o mesmo filtro', async () => {
    const result = await findAdminDocuments({ filters: { organisationId: 'org_jz' }, page: 1, perPage: 25 });

    expect(firstWhereConditions()).toContainEqual(revendaCondition('org_jz'));
    expect(result.count).toBe(1);
    expect(result.rows.map((row) => row.unitName)).toEqual(['Juazeiro']);
  });

  it('sem revenda, a lista não filtra por unidade', async () => {
    await findAdminDocuments({ filters: {}, page: 1, perPage: 25 });

    expect(JSON.stringify(firstWhereConditions())).not.toContain('organisation');
  });

  it('nada combina: nem consulta a lista', async () => {
    const result = await findAdminDocuments({ filters: { query: 'user:abc' }, page: 1, perPage: 25 });

    expect(result).toMatchObject({ rows: [], count: 0 });
    expect(findEnvelopes).not.toHaveBeenCalled();
  });
});

describe('v.60: a planilha com a revenda', () => {
  it('o `?revenda=` da URL chega ao filtro da planilha', async () => {
    const parsed = parseAdminDocumentParams(new URLSearchParams('revenda=petrolina&situacao=PENDING'));

    expect(parsed.success).toBe(true);

    const csv = await exportAdminDocumentsCsv(parsed.success ? parsed.data : {});

    expect(csv).toContain('Documento a');

    // Uma chamada para contar e outra para montar: as duas com a revenda.
    const calls = findEnvelopes.mock.calls.filter(([args]) => !('title' in args.select));

    expect(calls.length).toBe(2);

    for (const [args] of calls) {
      expect(args.where.AND).toContainEqual(revendaCondition('petrolina'));
    }
  });

  it('o `?unidade=` antigo ainda vale', () => {
    const parsed = parseAdminDocumentParams(new URLSearchParams('unidade=org_1'));

    expect(parsed.success && parsed.data.organisationId).toBe('org_1');
  });

  it('sem revenda, a planilha sai sem filtro de unidade', async () => {
    await exportAdminDocumentsCsv({});

    expect(JSON.stringify(firstWhereConditions())).not.toContain('organisation');
  });
});

describe('v.60: as opções do filtro', () => {
  it('trazem o url e vêm na ordem das 7 unidades', async () => {
    findUnits.mockResolvedValue([
      { organisationId: 'o3', hrUnitName: 'RV-SE', organisation: { name: 'Serrinha', url: 'serrinha', teams: [] } },
      {
        organisationId: 'o1',
        hrUnitName: 'RV-JZ',
        organisation: { name: 'Juazeiro', url: 'juazeiro', teams: [{ name: 'TI' }, { name: 'Financeiro' }] },
      },
      { organisationId: 'o2', hrUnitName: 'RV-PE', organisation: { name: 'Petrolina', url: 'petrolina', teams: [] } },
    ]);

    const { units } = await getAdminDocumentFilterOptions();

    expect(units).toEqual([
      { organisationId: 'o1', name: 'Juazeiro', url: 'juazeiro', teams: ['Financeiro', 'TI'] },
      { organisationId: 'o2', name: 'Petrolina', url: 'petrolina', teams: [] },
      { organisationId: 'o3', name: 'Serrinha', url: 'serrinha', teams: [] },
    ]);
  });
});
