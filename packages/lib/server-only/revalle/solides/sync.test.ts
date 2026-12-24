import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Banco falso em memória: só o que a sincronização usa.
type State = {
  id: number;
  lastSuccessAt: Date | null;
  lastAttemptAt: Date | null;
  runningSince: Date | null;
  lastErrorCode: string | null;
  lastErrorAt: Date | null;
  peopleCount: number;
  activeCount: number;
  skippedCount: number;
};

const db: {
  state: State | null;
  people: Record<string, unknown>[];
  personalEmails: Record<string, unknown>[];
  failCreate: boolean;
  failFindState: boolean;
} = {
  state: null,
  people: [],
  personalEmails: [],
  failCreate: false,
  failFindState: false,
};

const newState = (): State => ({
  id: 1,
  lastSuccessAt: null,
  lastAttemptAt: null,
  runningSince: null,
  lastErrorCode: null,
  lastErrorAt: null,
  peopleCount: 0,
  activeCount: 0,
  skippedCount: 0,
});

type DateFilter = null | { lt: Date };
const matchesDate = (value: Date | null, filter: DateFilter) =>
  filter === null ? value === null : value !== null && value < filter.lt;

const matchesWhere = (state: State, where: Record<string, unknown>): boolean => {
  const or = (where.OR as Record<string, DateFilter>[] | undefined) ?? [];
  const and = (where.AND as Record<string, unknown>[] | undefined) ?? [];
  const okOr =
    or.length === 0 ||
    or.some((clause) =>
      Object.entries(clause).every(([key, filter]) => matchesDate(state[key as keyof State] as Date | null, filter)),
    );

  // Igualdade de data (a trava desta rodada: `runningSince` = o início dela).
  const okEquals = Object.entries(where).every(([key, value]) => {
    if (!(value instanceof Date)) {
      return true;
    }

    const current = state[key as keyof State];

    return current instanceof Date && current.getTime() === value.getTime();
  });

  return okOr && okEquals && and.every((clause) => matchesWhere(state, clause));
};

const fakePrisma = {
  revalleHrSyncState: {
    upsert: async () => {
      db.state ??= newState();

      return db.state;
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<State> }) => {
      if (db.state && matchesWhere(db.state, where)) {
        Object.assign(db.state, data);

        return { count: 1 };
      }

      return { count: 0 };
    },
    findUnique: async () => {
      if (db.failFindState) {
        throw new Error('banco fora');
      }

      return db.state ? { ...db.state } : null;
    },
    update: async ({ data }: { data: Partial<State> }) => {
      db.state = { ...(db.state ?? newState()), ...data };

      return db.state;
    },
  },
  revalleHrPerson: {
    deleteMany: async () => {
      db.people = [];
    },
    createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
      if (db.failCreate) {
        throw new Error('boom');
      }

      db.people.push(...data);
    },
  },
  // v.60: o e-mail do Sólides como está, só para o código dos termos.
  revalleHrPersonalEmail: {
    deleteMany: async () => {
      db.personalEmails = [];
    },
    createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
      db.personalEmails.push(...data);
    },
  },
  // Transação: em falha, desfaz o que mudou dentro dela.
  $transaction: async (fn: (tx: unknown) => Promise<void>) => {
    const before = {
      state: db.state ? { ...db.state } : null,
      people: [...db.people],
      personalEmails: [...db.personalEmails],
    };

    try {
      await fn(fakePrisma);
    } catch (error) {
      db.state = before.state;
      db.people = before.people;
      db.personalEmails = before.personalEmails;
      throw error;
    }
  },
};

vi.mock('@documenso/prisma', () => ({ prisma: fakePrisma, sql: {} }));

vi.stubEnv('NEXT_PRIVATE_ENCRYPTION_KEY', 'chave-de-teste-com-pelo-menos-32-caracteres');

const { syncSolides, companyEmailOnly, getSolidesSyncStatus } = await import('./sync');
const { colaboradorBirthDateMatches } = await import('../colaboradores/birth-date-key');
const { hrPersonToColaborador } = await import('../colaboradores/solides-repository');

const CPFS = ['11144477735', '52998224725', '39053344705', '15350946056', '71428793860'];

const person = (index: number, extra: Record<string, unknown> = {}) => ({
  id: index,
  name: `Pessoa ${index}`,
  idNumber: CPFS[index],
  birthDate: '03/02/1991',
  email: index === 0 ? 'pessoa0@empresa.test' : `pessoa${index}@gmail.com`,
  active: true,
  unity: { name: 'Juazeiro' },
  department: { name: '[JUAZEIRO] - Vendas' },
  ...extra,
});

const pages = (people: unknown[]) => async (url: string, _init?: RequestInit) => {
  const page = Number(new URL(url).searchParams.get('page'));

  return new Response(JSON.stringify(page === 1 ? people : []), { status: 200 });
};

const NOW = new Date('2026-12-22T15:00:00Z');

describe('syncSolides', () => {
  beforeEach(() => {
    db.state = null;
    db.people = [];
    db.personalEmails = [];
    db.failCreate = false;
    db.failFindState = false;
    vi.stubEnv('NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN', 'token-de-teste');
    vi.stubEnv('NEXT_PRIVATE_REVALLE_SOLIDES_URL', 'https://solides.test/api/v1');
    vi.stubEnv('NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS', 'empresa.test');
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('sem token não faz nada', async () => {
    vi.stubEnv('NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN', '');

    expect(await syncSolides({ now: NOW })).toEqual({ status: 'SKIPPED', reason: 'NOT_CONFIGURED' });
    expect(db.state).toBeNull();
  });

  it('grava a cópia sem a data de nascimento e só com o e-mail da empresa', async () => {
    const result = await syncSolides({ now: NOW, fetchImpl: pages([0, 1, 2].map((i) => person(i))) });

    expect(result).toEqual({ status: 'OK', people: 3, active: 3, skipped: 0 });
    expect(db.people).toHaveLength(3);
    expect(db.people.map((row) => row.email)).toEqual(['pessoa0@empresa.test', null, null]);
    // v.60: o e-mail pessoal fica só na tabela à parte (o código dos termos), nunca na cópia do RH.
    expect(db.personalEmails.map((row) => [row.cpf, row.email])).toEqual([
      [CPFS[0], 'pessoa0@empresa.test'],
      [CPFS[1], 'pessoa1@gmail.com'],
      [CPFS[2], 'pessoa2@gmail.com'],
    ]);
    expect(JSON.stringify(db.people)).not.toContain('1991');
    expect(db.state).toMatchObject({ runningSince: null, lastSuccessAt: NOW, peopleCount: 3, activeCount: 3 });

    // A data digitada confere pela chave.
    const colaborador = hrPersonToColaborador(db.people[0] as never);

    expect(colaborador.dataNascimento).toBe('');
    expect(colaboradorBirthDateMatches(colaborador, '1991-02-03')).toBe(true);
    expect(colaboradorBirthDateMatches(colaborador, '1991-02-04')).toBe(false);
    expect(colaboradorBirthDateMatches({ ...colaborador, cpf: CPFS[1] }, '1991-02-03')).toBe(false);
  });

  it('falha na leitura: a cópia anterior fica e o erro é gravado', async () => {
    await syncSolides({ now: NOW, fetchImpl: pages([0, 1].map((i) => person(i))) });

    const later = new Date(NOW.getTime() + 3_600_000);
    const result = await syncSolides({
      now: later,
      fetchImpl: async () => new Response('{}', { status: 401 }),
    });

    expect(result).toEqual({ status: 'ERROR', code: 'SOLIDES_TOKEN_REJECTED' });
    expect(db.people).toHaveLength(2);
    expect(db.state).toMatchObject({ lastSuccessAt: NOW, lastErrorCode: 'SOLIDES_TOKEN_REJECTED', runningSince: null });
  });

  it('lista vazia e queda grande de ativos não trocam a cópia', async () => {
    expect(await syncSolides({ now: NOW, fetchImpl: pages([]) })).toEqual({ status: 'ERROR', code: 'SOLIDES_EMPTY' });

    // 5 ativos na cópia; a leitura nova desligaria todos (queda de 5 cabe no limite de 10): aceita.
    await syncSolides({ now: NOW, fetchImpl: pages([0, 1, 2, 3, 4].map((i) => person(i))) });
    expect(db.state?.activeCount).toBe(5);

    db.state = { ...(db.state as State), activeCount: 100 };

    const drop = await syncSolides({
      now: NOW,
      fetchImpl: pages([0, 1, 2, 3, 4].map((i) => person(i, { active: false }))),
    });

    expect(drop).toEqual({ status: 'ERROR', code: 'SOLIDES_SUSPICIOUS_DROP' });
    expect(db.people.every((row) => row.status === 'Ativo')).toBe(true);
  });

  it('falha ao gravar desfaz tudo', async () => {
    await syncSolides({ now: NOW, fetchImpl: pages([0, 1].map((i) => person(i))) });
    db.failCreate = true;

    const result = await syncSolides({ now: NOW, fetchImpl: pages([0, 1, 2].map((i) => person(i))) });

    expect(result).toEqual({ status: 'ERROR', code: 'SOLIDES_SAVE_FAILED' });
    expect(db.people).toHaveLength(2);
    expect(db.state?.peopleCount).toBe(2);
  });

  it('erro inesperado depois de pegar a trava: solta a trava e grava o código', async () => {
    db.failFindState = true;

    const result = await syncSolides({ now: NOW, fetchImpl: pages([person(0)]) });

    expect(result).toEqual({ status: 'ERROR', code: 'SOLIDES_UNEXPECTED' });
    expect(db.state).toMatchObject({ runningSince: null, lastErrorCode: 'SOLIDES_UNEXPECTED' });
  });

  it('trava vencida e pega por outra rodada: esta não grava nem solta a trava da outra', async () => {
    await syncSolides({ now: NOW, fetchImpl: pages([0, 1].map((i) => person(i))) });

    const later = new Date(NOW.getTime() + 3_600_000);
    const other = new Date(later.getTime() + 16 * 60_000);
    const slowPages = async (url: string, init: RequestInit) => {
      // Enquanto esta lê, outra rodada pega a trava vencida.
      if (db.state) {
        db.state.runningSince = other;
      }

      return pages([0, 1, 2].map((i) => person(i)))(url, init);
    };

    const result = await syncSolides({ now: later, fetchImpl: slowPages });

    expect(result).toEqual({ status: 'ERROR', code: 'SOLIDES_SAVE_FAILED' });
    expect(db.people).toHaveLength(2);
    expect(db.state?.runningSince).toEqual(other);
    expect(db.state?.lastSuccessAt).toEqual(NOW);
  });

  it('uma de cada vez, e a pedida por CPF não achado no máximo a cada 10 minutos', async () => {
    db.state = { ...newState(), runningSince: new Date(NOW.getTime() - 60_000) };

    expect(await syncSolides({ now: NOW, fetchImpl: pages([person(0)]) })).toEqual({
      status: 'SKIPPED',
      reason: 'RUNNING',
    });
    expect((await getSolidesSyncStatus(NOW)).running).toBe(true);

    // Trava de 20 minutos atrás: processo morreu, libera.
    db.state = { ...newState(), runningSince: new Date(NOW.getTime() - 20 * 60_000) };
    expect((await syncSolides({ now: NOW, fetchImpl: pages([person(0)]) })).status).toBe('OK');

    const fiveMinutes = new Date(NOW.getTime() + 5 * 60_000);

    expect(await syncSolides({ now: fiveMinutes, minIntervalMs: 10 * 60_000, fetchImpl: pages([person(0)]) })).toEqual({
      status: 'SKIPPED',
      reason: 'TOO_SOON',
    });

    const elevenMinutes = new Date(NOW.getTime() + 11 * 60_000);

    expect(
      (await syncSolides({ now: elevenMinutes, minIntervalMs: 10 * 60_000, fetchImpl: pages([person(0)]) })).status,
    ).toBe('OK');
  });
});

describe('companyEmailOnly', () => {
  it('só e-mail de domínio da empresa; sem domínios configurados, nenhum', () => {
    expect(companyEmailOnly('a@empresa.test', ['empresa.test'])).toBe('a@empresa.test');
    expect(companyEmailOnly('a@gmail.com', ['empresa.test'])).toBeNull();
    expect(companyEmailOnly('a@empresa.test', [])).toBeNull();
    expect(companyEmailOnly(null, ['empresa.test'])).toBeNull();
  });
});
