import { describe, expect, it } from 'vitest';

import {
  buildRedirect,
  isAllowedClientId,
  isAllowedRedirectUri,
  packAuthorizeQuery,
  readAuthorizeRequest,
  readAuthorizeTarget,
  unpackAuthorizeQuery,
} from './oauth';

const RESOURCE = 'https://revsign.example/api/mcp';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

const query = (changes: Record<string, string | null> = {}) => {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLAUDE,
    redirect_uri: CALLBACK,
    code_challenge: 'a'.repeat(43),
    code_challenge_method: 'S256',
    state: 'x y+z/=&é',
    scope: 'ajuda:ler',
    resource: RESOURCE,
  });

  for (const [key, value] of Object.entries(changes)) {
    if (value === null) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }

  return params;
};

describe('cliente', () => {
  it('aceita só o documento do Claude e do ChatGPT', () => {
    expect(isAllowedClientId(CLAUDE)).toBe(true);
    expect(isAllowedClientId('https://chatgpt.com/oauth/client.json')).toBe(true);

    for (const bad of [
      'http://claude.ai/oauth/x',
      'https://claude.ai.evil.com/oauth/x',
      'https://evil.com/oauth/x',
      'https://claude.ai:8443/oauth/x',
      'https://user@claude.ai/oauth/x',
      'https://claude.ai@evil.com/oauth/x',
      'https://claude.ai/oauth/../share/x',
      'https://claude.ai/oauth/%2e%2e/x',
      'https://claude.ai/share/x',
      'https://claude.ai/oauth/x?y=1',
      'https://claude.ai/oauth/x#y',
      'https://127.0.0.1/oauth/x',
      'nada',
    ]) {
      expect(isAllowedClientId(bad), bad).toBe(false);
    }
  });
});

describe('endereço de volta', () => {
  it('exige o endereço exato do documento, em https', () => {
    expect(isAllowedRedirectUri(CALLBACK, [CALLBACK])).toBe(true);

    for (const bad of [
      `${CALLBACK}/`,
      `${CALLBACK}?x=1`,
      `${CALLBACK}#x`,
      'https://claude.ai/api/mcp/outro',
      'https://evil.com/api/mcp/auth_callback',
      'http://claude.ai/api/mcp/auth_callback',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedRedirectUri(bad, [CALLBACK]), bad).toBe(false);
    }

    // Mesmo no documento, endereço de outro site não passa.
    expect(isAllowedRedirectUri('https://evil.com/x', ['https://evil.com/x'])).toBe(false);
  });

  it('no computador da pessoa (loopback), só a porta muda, e só se o documento declarar', () => {
    const registered = ['http://localhost/callback', 'http://127.0.0.1/callback'];

    expect(isAllowedRedirectUri('http://localhost:51234/callback', registered)).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:9/callback', registered)).toBe(true);
    expect(isAllowedRedirectUri('http://localhost:51234/outro', registered)).toBe(false);
    expect(isAllowedRedirectUri('http://[::1]:51234/callback', registered)).toBe(false);
    expect(isAllowedRedirectUri('http://localhost.evil.com/callback', registered)).toBe(false);
    expect(isAllowedRedirectUri('http://localhost:51234/callback', [CALLBACK])).toBe(false);
  });
});

describe('pedido de autorização', () => {
  it('lê o pedido certo', () => {
    expect(readAuthorizeTarget(query())).toMatchObject({ clientId: CLAUDE, redirectUri: CALLBACK });
    expect(readAuthorizeRequest(query(), { resource: RESOURCE })).toMatchObject({
      request: { scope: 'ajuda:ler', resource: RESOURCE, state: 'x y+z/=&é' },
    });
  });

  it('recusa sem PKCE S256, com outro recurso, outro escopo, outro fluxo ou parâmetro repetido', () => {
    const errorOf = (params: URLSearchParams) => {
      const result = readAuthorizeRequest(params, { resource: RESOURCE });

      return 'error' in result ? result.error : null;
    };

    expect(errorOf(query({ code_challenge: null }))).toBe('invalid_request');
    expect(errorOf(query({ code_challenge_method: 'plain' }))).toBe('invalid_request');
    expect(errorOf(query({ code_challenge_method: null }))).toBe('invalid_request');
    expect(errorOf(query({ resource: 'https://revsign.example/api/v2' }))).toBe('invalid_target');
    expect(errorOf(query({ resource: null }))).toBe('invalid_target');
    expect(errorOf(query({ scope: 'documentos:ler' }))).toBe('invalid_scope');
    expect(errorOf(query({ response_type: 'token' }))).toBe('unsupported_response_type');

    const repeated = query();
    repeated.append('scope', 'x');
    expect(errorOf(repeated)).toBe('invalid_request');

    const twoRedirects = query();
    twoRedirects.append('redirect_uri', 'https://evil.com');
    expect(readAuthorizeTarget(twoRedirects)).toBeNull();
  });

  it('atravessa o login sem perder nada, mesmo decodificado de novo', () => {
    const packed = packAuthorizeQuery(query().toString()) ?? '';

    expect(decodeURIComponent(packed)).toBe(packed);
    expect(unpackAuthorizeQuery(packed)?.toString()).toBe(query().toString());
    expect(unpackAuthorizeQuery('a b')).toBeNull();
    expect(unpackAuthorizeQuery('')).toBeNull();
    expect(packAuthorizeQuery('a'.repeat(9000))).toBeNull();
  });

  it('devolve state e iss no sucesso e no erro', () => {
    const base = { redirectUri: CALLBACK, state: 'a&b', issuer: 'https://revsign.example' };
    const ok = new URL(buildRedirect({ ...base, result: { code: 'c' } }));
    const denied = new URL(buildRedirect({ ...base, result: { error: 'access_denied', description: 'd' } }));

    expect(Object.fromEntries(ok.searchParams)).toEqual({ code: 'c', state: 'a&b', iss: 'https://revsign.example' });
    expect(Object.fromEntries(denied.searchParams)).toMatchObject({ error: 'access_denied', state: 'a&b' });
    expect(denied.searchParams.has('code')).toBe(false);
  });
});
