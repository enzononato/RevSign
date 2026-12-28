/**
 * REVALLE (v.67): regras puras do OAuth 2.1 da Ajuda (servidor MCP). Sem banco e sem rede: o que é um pedido de
 * autorização válido, que endereço de volta é aceito e que cliente pode pedir. Ver `revalle/docs/ajuda-e-mcp.md`.
 */

/** Escopo único: ler a Ajuda e as Novidades. */
export const HELP_AI_SCOPE = 'ajuda:ler';

export const HELP_AI_MCP_PATH = '/api/mcp';
export const HELP_AI_AUTHORIZE_PATH = '/api/mcp/oauth/authorize';
export const HELP_AI_TOKEN_PATH = '/api/mcp/oauth/token';
export const HELP_AI_REVOKE_PATH = '/api/mcp/oauth/revoke';

/** A tela de consentimento. */
export const HELP_AI_CONSENT_PATH = '/conectar-ia';

/**
 * Só estes aplicativos conectam. O cliente se identifica pelo endereço do documento dele (Client ID Metadata Document):
 * a lista fecha a porta para um cliente falso com nome conhecido e para o servidor buscar endereço de terceiros.
 */
const CLIENT_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com'];

/** Origens de navegador aceitas no endpoint MCP, além da própria. Claude e ChatGPT chamam de servidor, sem Origin. */
export const HELP_AI_BROWSER_ORIGINS = CLIENT_HOSTS.map((host) => `https://${host}`);

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** `client_id`: https, host da lista, caminho /oauth/..., escrito na forma canônica, sem porta, usuário, busca ou #. */
export const isAllowedClientId = (clientId: string): boolean => {
  if (clientId.length > 300) {
    return false;
  }

  const url = parseUrl(clientId);

  return (
    url !== null &&
    url.href === clientId &&
    url.protocol === 'https:' &&
    CLIENT_HOSTS.includes(url.host) &&
    url.pathname.startsWith('/oauth/') &&
    !url.pathname.includes('%') &&
    !clientId.includes('?') &&
    !clientId.includes('#') &&
    !url.username &&
    !url.password
  );
};

export const isLoopbackRedirect = (redirectUri: string): boolean => {
  const url = parseUrl(redirectUri);

  return url !== null && url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
};

/**
 * O endereço de volta tem de estar no documento do cliente, letra por letra, e ser https num host da lista. Exceção da
 * especificação (RFC 8252) para aplicativo no computador da pessoa, como o Claude Code: loopback http, em que só a porta
 * pode mudar.
 */
export const isAllowedRedirectUri = (redirectUri: string, registered: string[]): boolean => {
  const url = parseUrl(redirectUri);

  if (!url || redirectUri.length > 500 || redirectUri.includes('#') || url.username || url.password) {
    return false;
  }

  if (isLoopbackRedirect(redirectUri)) {
    return registered.some((item) => {
      const candidate = isLoopbackRedirect(item) ? parseUrl(item) : null;

      return (
        candidate !== null &&
        candidate.hostname === url.hostname &&
        candidate.pathname === url.pathname &&
        candidate.search === url.search
      );
    });
  }

  return url.protocol === 'https:' && CLIENT_HOSTS.includes(url.host) && registered.includes(redirectUri);
};

export type AuthorizeRequest = {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scope: string;
  resource: string;
};

export type AuthorizeError = { error: string; description: string };

/** Parâmetro repetido é recusado pela especificação: `getAll` acha a repetição. */
const single = (params: URLSearchParams, name: string): string | null => {
  const values = params.getAll(name);

  return values.length === 1 ? values[0] : null;
};

/**
 * Cliente e endereço de volta vêm antes de tudo: sem os dois confirmados, o erro fica na tela e nunca é mandado a um
 * endereço não conferido.
 */
export const readAuthorizeTarget = (
  params: URLSearchParams,
): { clientId: string; redirectUri: string; state: string | null } | null => {
  const clientId = single(params, 'client_id');
  const redirectUri = single(params, 'redirect_uri');

  if (!clientId || !redirectUri || !isAllowedClientId(clientId)) {
    return null;
  }

  return { clientId, redirectUri, state: single(params, 'state') };
};

/** O resto do pedido, com o cliente e a volta já conferidos. PKCE S256 e `resource` são obrigatórios. */
export const readAuthorizeRequest = (
  params: URLSearchParams,
  { resource }: { resource: string },
): { request: AuthorizeRequest } | AuthorizeError => {
  const names = [...params.keys()];

  if (new Set(names).size !== names.length) {
    return { error: 'invalid_request', description: 'Repeated parameter' };
  }

  if (params.get('response_type') !== 'code') {
    return { error: 'unsupported_response_type', description: 'Only response_type=code is supported' };
  }

  if (
    params.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge') ?? '')
  ) {
    return { error: 'invalid_request', description: 'PKCE with S256 is required' };
  }

  if (params.get('resource') !== resource) {
    return { error: 'invalid_target', description: 'Unknown resource' };
  }

  const scopes = (params.get('scope') ?? '').split(' ').filter(Boolean);

  if (scopes.length > 0 && !scopes.includes(HELP_AI_SCOPE)) {
    return { error: 'invalid_scope', description: `Supported scope: ${HELP_AI_SCOPE}` };
  }

  return {
    request: {
      clientId: params.get('client_id') ?? '',
      redirectUri: params.get('redirect_uri') ?? '',
      codeChallenge: params.get('code_challenge') ?? '',
      state: params.get('state'),
      scope: HELP_AI_SCOPE,
      resource,
    },
  };
};

/** A volta para o aplicativo, no sucesso e no erro, sempre com `state` (se veio) e `iss` (RFC 9207). */
export const buildRedirect = ({
  redirectUri,
  state,
  issuer,
  result,
}: {
  redirectUri: string;
  state: string | null;
  issuer: string;
  result: { code: string } | AuthorizeError;
}): string => {
  const url = new URL(redirectUri);

  if ('code' in result) {
    url.searchParams.set('code', result.code);
  } else {
    url.searchParams.set('error', result.error);
    url.searchParams.set('error_description', result.description);
  }

  if (state !== null) {
    url.searchParams.set('state', state);
  }

  url.searchParams.set('iss', issuer);

  return url.toString();
};

const MAX_PACKED_LENGTH = 6000;

/**
 * O pedido inteiro num só parâmetro (base64url), para atravessar o login (`returnTo`) sem se perder na decodificação. Não
 * é assinado: a tela e o "Autorizar" conferem tudo de novo.
 */
export const packAuthorizeQuery = (query: string): string | null => {
  const packed = btoa(String.fromCharCode(...new TextEncoder().encode(query)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return packed.length <= MAX_PACKED_LENGTH ? packed : null;
};

export const unpackAuthorizeQuery = (packed: string): URLSearchParams | null => {
  if (!packed || packed.length > MAX_PACKED_LENGTH || !/^[A-Za-z0-9_-]+$/.test(packed)) {
    return null;
  }

  try {
    const binary = atob(packed.replace(/-/g, '+').replace(/_/g, '/'));

    return new URLSearchParams(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
  } catch {
    return null;
  }
};
