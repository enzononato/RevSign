import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const findUser = vi.fn();
const findTeamGroup = vi.fn();
const countEnvelopes = vi.fn();

vi.mock('@documenso/prisma', () => ({
  prisma: {
    user: { findUnique: findUser },
    teamGroup: { findFirst: findTeamGroup, findMany: vi.fn(async () => Promise.resolve([])) },
    envelope: { count: countEnvelopes },
  },
  sql: {},
}));

const { getRevalleEnvelopeAccess, getRevalleOwnOnlyScope, revalleOwnOnlyPrismaWhere } = await import('./own-only');

const OWNERS = 'NEXT_PRIVATE_REVALLE_CONTENT_OWNERS';

const account = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  email: 'admin@empresa.test',
  disabled: false,
  roles: ['USER', 'ADMIN'],
  revalleContentGrant: null,
  revalleFinanceMember: null,
  revalleAccountingMember: null,
  ...overrides,
});

const target = { userId: 7, envelopeId: 'envelope_1', teamId: 3 };

describe('v.33: a exceção do admin do sistema', () => {
  beforeEach(() => {
    findTeamGroup.mockResolvedValue(null);
    countEnvelopes.mockResolvedValue(0);
    findUser.mockResolvedValue(account());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('variável vazia: o admin não é limitado, nem com a conta sem a permissão', async () => {
    vi.stubEnv(OWNERS, '');

    expect(await getRevalleOwnOnlyScope(7, 3)).toBeNull();
    expect(await getRevalleEnvelopeAccess(target)).toBe('REGULAR');
  });

  it('variável preenchida: sem a permissão segue o papel no time', async () => {
    vi.stubEnv(OWNERS, 'dono@empresa.test');

    expect(await getRevalleOwnOnlyScope(7, 3)).toMatchObject({ isRestrictedAdmin: true });
    expect(await getRevalleEnvelopeAccess(target)).toBe('DENIED');

    // O que enviou, recebeu, nota ou contrato (o filtro achou), ou Gerente do time: como sempre.
    countEnvelopes.mockResolvedValue(1);
    expect(await getRevalleEnvelopeAccess(target)).toBe('REGULAR');
    countEnvelopes.mockResolvedValue(0);
    findTeamGroup.mockResolvedValue({ id: 'tg' });
    expect(await getRevalleEnvelopeAccess(target)).toBe('REGULAR');
  });

  it('dono e quem recebeu a permissão: passam, marcados para o registro', async () => {
    vi.stubEnv(OWNERS, 'dono@empresa.test');

    for (const user of [account({ email: 'Dono@empresa.test' }), account({ revalleContentGrant: { userId: 7 } })]) {
      findUser.mockResolvedValue(user);

      expect(await getRevalleOwnOnlyScope(7, 3)).toBeNull();
      expect(await getRevalleEnvelopeAccess(target)).toBe('PERMISSION');
    }
  });

  it('quem não é admin não ganha nada com a permissão gravada', async () => {
    vi.stubEnv(OWNERS, 'admin@empresa.test');
    findUser.mockResolvedValue(account({ roles: ['USER'], revalleContentGrant: { userId: 7 } }));

    expect(await getRevalleOwnOnlyScope(7, 3)).toMatchObject({ isRestrictedAdmin: false });
    expect(await getRevalleEnvelopeAccess(target)).toBe('DENIED');
  });

  it('só o filtro do admin limitado inclui notas fiscais e contratos', () => {
    const scope = { userId: 7, email: 'a@empresa.test', hasInvoiceProfile: false };
    const limited = JSON.stringify(revalleOwnOnlyPrismaWhere({ ...scope, isRestrictedAdmin: true }));
    const member = JSON.stringify(revalleOwnOnlyPrismaWhere({ ...scope, isRestrictedAdmin: false }));

    expect(limited).toContain('revalleInvoice');
    expect(limited).toContain('revalleBulkSendQueue');
    expect(member).not.toContain('revalleInvoice');
    expect(member).not.toContain('revalleBulkSendQueue');
  });
});
