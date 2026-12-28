import { formatPath, NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import {
  HELP_AI_AUTHORIZE_PATH,
  HELP_AI_BROWSER_ORIGINS,
  HELP_AI_CONSENT_PATH,
  HELP_AI_MCP_PATH,
  HELP_AI_REVOKE_PATH,
  HELP_AI_SCOPE,
  HELP_AI_TOKEN_PATH,
  packAuthorizeQuery,
} from '@documenso/lib/revalle/help-ai/oauth';
import { rateLimitResponse } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import {
  authorizationServerMetadata,
  helpAiResource,
  helpAiResourceMetadataUrl,
  protectedResourceMetadata,
} from '@documenso/lib/server-only/revalle/help-ai/config';
import {
  helpAiAuthorizeRateLimit,
  helpAiMcpIpRateLimit,
  helpAiMcpUserRateLimit,
  helpAiTokenRateLimit,
} from '@documenso/lib/server-only/revalle/help-ai/rate-limits';
import {
  authenticateHelpAi,
  exchangeHelpAiCode,
  type HelpAiTokens,
  refreshHelpAiTokens,
  revokeHelpAiToken,
} from '@documenso/lib/server-only/revalle/help-ai/tokens';
import { revalleRateLimitIpKey } from '@documenso/lib/server-only/revalle/rate-limit-ip-key';
import { getIpAddress } from '@documenso/lib/universal/get-ip-address';
import { logger } from '@documenso/lib/utils/logger';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { HonoEnv } from '../../router';
import { createHelpMcpServer } from './help-server';

/**
 * REVALLE (v.67): servidor MCP da Ajuda (Streamable HTTP, sem estado) e o OAuth 2.1 dele. Tudo aqui ignora cookie e sessão;
 * só a tela de consentimento (`/conectar-ia`) usa a sessão. Sem CORS: o Claude e o ChatGPT chamam de servidor para servidor.
 * Nunca registre em log o cabeçalho Authorization, o corpo do pedido nem o texto da pergunta.
 */

const ipKey = (c: Context<HonoEnv>): string => {
  try {
    return revalleRateLimitIpKey(getIpAddress(c.req.raw));
  } catch {
    return 'unknown';
  }
};

const METADATA_HEADERS = { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' };
const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

const mcpHandler = createMcpHandler(
  ({ authInfo }) => createHelpMcpServer({ isAdmin: authInfo?.extra?.isAdmin === true }),
  {
    legacy: 'stateless',
    responseMode: 'json',
    maxRequestBodySize: 64 * 1024,
    // As ferramentas não mudam com o servidor no ar: ninguém precisa deixar uma conexão aberta esperando aviso.
    maxSubscriptions: 0,
    // Só o tipo do erro: a mensagem pode trazer pedaço do pedido.
    onerror: (error) => logger.warn({ msg: 'Revalle help MCP request rejected', error: error.name }),
  },
);

const unauthorized = (c: Context<HonoEnv>, hasToken: boolean) => {
  const challenge = [
    ...(hasToken ? ['error="invalid_token"'] : []),
    `resource_metadata="${helpAiResourceMetadataUrl()}"`,
    `scope="${HELP_AI_SCOPE}"`,
  ].join(', ');

  return c.json({ error: hasToken ? 'invalid_token' : 'unauthorized' }, 401, {
    ...NO_STORE,
    'WWW-Authenticate': `Bearer ${challenge}`,
  });
};

const isAllowedOrigin = (origin: string | undefined): boolean =>
  origin === undefined ||
  origin === new URL(NEXT_PUBLIC_WEBAPP_URL()).origin ||
  HELP_AI_BROWSER_ORIGINS.includes(origin);

const oauthError = (c: Context<HonoEnv>, error: string, description: string) =>
  c.json({ error, error_description: description }, 400, NO_STORE);

/** Formulário com cada campo uma vez só, como o OAuth pede. `null`: corpo errado ou campo repetido. */
const readForm = async (c: Context<HonoEnv>): Promise<URLSearchParams | null> => {
  if (!/^application\/x-www-form-urlencoded\b/i.test(c.req.header('Content-Type') ?? '')) {
    return null;
  }

  const form = new URLSearchParams(await c.req.text());
  const names = [...form.keys()];

  return new Set(names).size === names.length ? form : null;
};

const formBodyLimit = bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: 'invalid_request' }, 413, NO_STORE),
});

const tokenResponse = (c: Context<HonoEnv>, tokens: HelpAiTokens | null) =>
  tokens
    ? c.json(
        {
          access_token: tokens.accessToken,
          token_type: 'Bearer',
          expires_in: tokens.expiresIn,
          refresh_token: tokens.refreshToken,
          scope: tokens.scope,
        },
        200,
        NO_STORE,
      )
    : oauthError(c, 'invalid_grant', 'The grant is invalid, expired or revoked');

export const helpMcpRoute = new Hono<HonoEnv>()
  .get('/.well-known/oauth-protected-resource', (c) => c.json(protectedResourceMetadata(), 200, METADATA_HEADERS))
  .get(`/.well-known/oauth-protected-resource${HELP_AI_MCP_PATH}`, (c) =>
    c.json(protectedResourceMetadata(), 200, METADATA_HEADERS),
  )
  .get('/.well-known/oauth-authorization-server', (c) => c.json(authorizationServerMetadata(), 200, METADATA_HEADERS))

  // Só empacota o pedido e manda para a tela, que confere tudo depois do login.
  .get(HELP_AI_AUTHORIZE_PATH, async (c) => {
    const limited = rateLimitResponse(c, await helpAiAuthorizeRateLimit.check({ ip: ipKey(c) }));

    if (limited) {
      return limited;
    }

    const packed = packAuthorizeQuery(new URL(c.req.url).search.slice(1)) ?? '';

    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');

    return c.redirect(`${formatPath(HELP_AI_CONSENT_PATH)}?pedido=${packed}`);
  })

  .post(HELP_AI_TOKEN_PATH, formBodyLimit, async (c) => {
    const limited = rateLimitResponse(c, await helpAiTokenRateLimit.check({ ip: ipKey(c) }));

    if (limited) {
      return limited;
    }

    const form = await readForm(c);
    const clientId = form?.get('client_id');

    if (!form || !clientId) {
      return oauthError(c, 'invalid_request', 'Send client_id and each parameter once, form-urlencoded');
    }

    const grantType = form.get('grant_type');
    const resource = form.get('resource');

    if (resource !== null && resource !== helpAiResource()) {
      return oauthError(c, 'invalid_target', 'Unknown resource');
    }

    if (grantType === 'authorization_code') {
      const code = form.get('code');
      const redirectUri = form.get('redirect_uri');
      const codeVerifier = form.get('code_verifier');

      if (!code || !redirectUri || !codeVerifier) {
        return oauthError(c, 'invalid_request', 'code, redirect_uri and code_verifier are required');
      }

      return tokenResponse(c, await exchangeHelpAiCode({ code, clientId, redirectUri, codeVerifier, resource }));
    }

    if (grantType === 'refresh_token') {
      const refreshToken = form.get('refresh_token');

      if (!refreshToken) {
        return oauthError(c, 'invalid_request', 'refresh_token is required');
      }

      return tokenResponse(c, await refreshHelpAiTokens({ refreshToken, clientId, resource }));
    }

    return oauthError(c, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
  })

  .post(HELP_AI_REVOKE_PATH, formBodyLimit, async (c) => {
    const limited = rateLimitResponse(c, await helpAiTokenRateLimit.check({ ip: ipKey(c) }));

    if (limited) {
      return limited;
    }

    const form = await readForm(c);
    const token = form?.get('token');
    const clientId = form?.get('client_id');

    if (!token || !clientId) {
      return oauthError(c, 'invalid_request', 'token and client_id are required');
    }

    await revokeHelpAiToken({ token, clientId });

    return c.body(null, 200, NO_STORE);
  })

  .all(HELP_AI_MCP_PATH, async (c) => {
    if (!isAllowedOrigin(c.req.header('Origin'))) {
      return c.json({ error: 'forbidden_origin' }, 403, NO_STORE);
    }

    const limited = rateLimitResponse(c, await helpAiMcpIpRateLimit.check({ ip: ipKey(c) }));

    if (limited) {
      return limited;
    }

    const token = /^Bearer ([A-Za-z0-9_-]{1,200})$/i.exec(c.req.header('Authorization')?.trim() ?? '')?.[1];
    const caller = token ? await authenticateHelpAi(token, helpAiResource()) : null;

    if (!caller) {
      return unauthorized(c, c.req.header('Authorization') !== undefined);
    }

    const userLimited = rateLimitResponse(
      c,
      await helpAiMcpUserRateLimit.check({ ip: ipKey(c), identifier: `user:${caller.userId}` }),
    );

    if (userLimited) {
      return userLimited;
    }

    if (c.req.method !== 'POST') {
      return c.json({ error: 'method_not_allowed' }, 405, { ...NO_STORE, Allow: 'POST' });
    }

    const response = await mcpHandler.fetch(c.req.raw, {
      // O token em si não segue adiante: as ferramentas só precisam saber se a pessoa é administradora.
      authInfo: {
        token: '',
        clientId: caller.clientId,
        scopes: [HELP_AI_SCOPE],
        extra: { isAdmin: caller.isAdmin },
      },
    });

    response.headers.set('Cache-Control', 'no-store');

    return response;
  });
