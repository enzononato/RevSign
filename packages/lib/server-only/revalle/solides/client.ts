/**
 * REVALLE (v.55): leitura da lista de colaboradores na API de Integração do Sólides Gestão, só leitura.
 *
 * `GET {base}/colaboradores?status=todos&page=N&page_size=100` com `Authorization: Token token=<token>` até vir uma
 * página VAZIA (uma página com menos de 100 não é o fim: a API pode limitar o tamanho). Lê tudo antes de devolver;
 * qualquer falha no meio devolve erro e quem chama não muda nada. Prazo de 20 s até o cabeçalho e 60 s por página
 * (corpo incluído), sem seguir redirecionamento. O token e o conteúdo nunca vão para o log.
 */

export const SOLIDES_DEFAULT_BASE_URL = 'https://app.solides.com/pt-BR/api/v1';

const PAGE_SIZE = 100;
const MAX_PAGES = 200;
const HEADERS_TIMEOUT_MS = 20_000;
const PAGE_TIMEOUT_MS = 60_000;

export type SolidesErrorCode =
  | 'SOLIDES_TOKEN_REJECTED'
  | 'SOLIDES_NETWORK'
  | 'SOLIDES_FORMAT'
  | 'SOLIDES_TOO_MANY_PAGES';

export class SolidesError extends Error {
  constructor(public readonly code: SolidesErrorCode) {
    super(code);
    this.name = 'SolidesError';
  }
}

export type SolidesFetch = (url: string, init: RequestInit) => Promise<Response>;

const pageUrl = (baseUrl: string, page: number) => {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/colaboradores`);

  url.searchParams.set('status', 'todos');
  url.searchParams.set('page', String(page));
  url.searchParams.set('page_size', String(PAGE_SIZE));

  return url.toString();
};

const fetchPage = async (fetchImpl: SolidesFetch, url: string, token: string): Promise<unknown[]> => {
  const controller = new AbortController();
  const pageTimer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
  const headersTimer = setTimeout(() => controller.abort(), HEADERS_TIMEOUT_MS);

  try {
    let response: Response;

    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Token token=${token}`, Accept: 'application/json' },
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      throw new SolidesError('SOLIDES_NETWORK');
    } finally {
      clearTimeout(headersTimer);
    }

    if (response.status === 401 || response.status === 403) {
      throw new SolidesError('SOLIDES_TOKEN_REJECTED');
    }

    if (response.status === 429 || response.status >= 500) {
      throw new SolidesError('SOLIDES_NETWORK');
    }

    if (response.status !== 200) {
      throw new SolidesError('SOLIDES_FORMAT');
    }

    let body: unknown;

    try {
      body = await response.json();
    } catch {
      throw new SolidesError(controller.signal.aborted ? 'SOLIDES_NETWORK' : 'SOLIDES_FORMAT');
    }

    if (!Array.isArray(body)) {
      throw new SolidesError('SOLIDES_FORMAT');
    }

    return body;
  } finally {
    clearTimeout(pageTimer);
    clearTimeout(headersTimer);
  }
};

/** Todas as páginas, na ordem da API. Lança `SolidesError`. */
export const fetchAllSolidesPeople = async ({
  baseUrl,
  token,
  fetchImpl = fetch,
}: {
  baseUrl: string;
  token: string;
  fetchImpl?: SolidesFetch;
}): Promise<unknown[]> => {
  const all: unknown[] = [];

  for (let page = 1; page <= MAX_PAGES; page++) {
    const items = await fetchPage(fetchImpl, pageUrl(baseUrl, page), token);

    if (items.length === 0) {
      return all;
    }

    all.push(...items);
  }

  throw new SolidesError('SOLIDES_TOO_MANY_PAGES');
};
