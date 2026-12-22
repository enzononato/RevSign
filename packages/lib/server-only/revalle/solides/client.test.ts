import { describe, expect, it } from 'vitest';

import { fetchAllSolidesPeople, SolidesError, type SolidesFetch } from './client';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const pagesFetch =
  (pages: unknown[][], calls: { url: string; init: RequestInit }[] = []): SolidesFetch =>
  async (url, init) => {
    calls.push({ url, init });
    const page = Number(new URL(url).searchParams.get('page'));

    return json(pages[page - 1] ?? []);
  };

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof SolidesError ? error.code : 'OTHER';
  }

  return 'NO_ERROR';
};

describe('fetchAllSolidesPeople', () => {
  it('lê até a página vazia, mesmo depois de uma página curta', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const people = await fetchAllSolidesPeople({
      baseUrl: 'https://sol.test/pt-BR/api/v1/',
      token: 'tok',
      fetchImpl: pagesFetch([[{ id: 1 }, { id: 2 }], [{ id: 3 }], [{ id: 4 }]], calls),
    });

    expect(people).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    expect(calls).toHaveLength(4);

    const first = new URL(calls[0].url);

    expect(first.origin + first.pathname).toBe('https://sol.test/pt-BR/api/v1/colaboradores');
    expect(first.searchParams.get('status')).toBe('todos');
    expect(first.searchParams.get('page_size')).toBe('100');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Token token=tok');
    expect(calls[0].init.redirect).toBe('manual');
  });

  it('401 e 403: token recusado', async () => {
    for (const status of [401, 403]) {
      expect(
        await codeOf(
          fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl: async () => json({}, status) }),
        ),
      ).toBe('SOLIDES_TOKEN_REJECTED');
    }
  });

  it('429, 5xx e falha de rede: rede', async () => {
    for (const status of [429, 500, 503]) {
      expect(
        await codeOf(
          fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl: async () => json({}, status) }),
        ),
      ).toBe('SOLIDES_NETWORK');
    }

    expect(
      await codeOf(
        fetchAllSolidesPeople({
          baseUrl: 'https://s',
          token: 't',
          fetchImpl: async () => {
            throw new TypeError('fetch failed');
          },
        }),
      ),
    ).toBe('SOLIDES_NETWORK');
  });

  it('redirecionamento, outro status ou corpo que não é lista: formato', async () => {
    expect(
      await codeOf(
        fetchAllSolidesPeople({
          baseUrl: 'https://s',
          token: 't',
          fetchImpl: async () => new Response(null, { status: 302, headers: { Location: 'https://x' } }),
        }),
      ),
    ).toBe('SOLIDES_FORMAT');
    expect(
      await codeOf(fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl: async () => json({ a: 1 }) })),
    ).toBe('SOLIDES_FORMAT');
    expect(
      await codeOf(
        fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl: async () => new Response('<html>') }),
      ),
    ).toBe('SOLIDES_FORMAT');
  });

  it('falha numa página do meio: erro, nada parcial', async () => {
    let call = 0;
    const fetchImpl: SolidesFetch = async () => {
      call += 1;

      return call === 2 ? json({}, 500) : json([{ id: call }]);
    };

    expect(await codeOf(fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl }))).toBe(
      'SOLIDES_NETWORK',
    );
  });

  it('páginas sem fim: para em 200', async () => {
    expect(
      await codeOf(
        fetchAllSolidesPeople({ baseUrl: 'https://s', token: 't', fetchImpl: async () => json([{ id: 1 }]) }),
      ),
    ).toBe('SOLIDES_TOO_MANY_PAGES');
  });
});
