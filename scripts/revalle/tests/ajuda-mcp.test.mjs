// v.67: Ajuda e servidor MCP. Roda contra a stack local. Confere:
//   - a página Ajuda: qualquer conta; artigo de Admin só para administrador, também no servidor (nem no JavaScript);
//   - os metadados do OAuth, o 401 e a tela de consentimento (sessão, portões, clickjacking, cliente e volta conferidos);
//   - o OAuth sob ataque: sem PKCE, redirect trocado, código e refresh reusados, token de outro uso, sem acesso;
//   - o acesso: administrador sempre; os outros pelo perfil; tirar o perfil, desativar a conta ou marcar "E-mail mudou de
//     dono" corta na hora;
//   - as quatro ferramentas, só leitura e com a visibilidade da pessoa;
//   - uma conexão completa com o cliente oficial do SDK do MCP, se REVSIGN_MCP_SDK_DIR apontar para uma pasta com
//     `@modelcontextprotocol/client` instalado (fora do repositório: ele mudaria a versão de biblioteca da produção).
//
// O app busca os documentos públicos dos clientes (claude.ai e chatgpt.com): precisa de internet. Sessões: REVSIGN_ADMIN_*.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { ensureTestAccount, signInAs } from './account-helpers.mjs';
import { appLogs, BASE_URL, db, hasPlaywrightImage, runBrowserScript, signIn, trpcAs } from './helpers.mjs';

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ORIGIN = new URL(BASE_URL).origin;
const RESOURCE = `${BASE_URL}/api/mcp`;

const CLAUDE = {
  id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  redirect: 'https://claude.ai/api/mcp/auth_callback',
};
const CHATGPT = {
  id: 'https://chatgpt.com/oauth/client.json',
  redirect: 'https://chatgpt.com/connector_platform_oauth_redirect',
};
const CLAUDE_CODE = {
  id: 'https://claude.ai/oauth/claude-code-client-metadata',
  redirect: 'http://localhost:51999/callback',
};

const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
const idOf = (email) => Number(db(`select id from "User" where email = ${sql(email)}`));
const json = (res) => res.body?.result?.data?.json;
const issued = [];

const newPkce = () => {
  const verifier = randomBytes(32).toString('base64url');

  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

const authorizeQuery = ({ client = CLAUDE, challenge, ...changes } = {}) => {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: client.id,
    redirect_uri: client.redirect,
    code_challenge: challenge ?? newPkce().challenge,
    code_challenge_method: 'S256',
    state: `st+/=& ${RUN}`,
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

  return params.toString();
};

/** O aplicativo abre o endereço de autorização; devolve o `pedido` da tela. */
const openAuthorize = async (query) => {
  const res = await fetch(`${BASE_URL}/api/mcp/oauth/authorize?${query}`, { redirect: 'manual' });

  assert.equal(res.status, 302);

  const location = new URL(res.headers.get('location'), BASE_URL);

  assert.equal(location.origin, ORIGIN);
  assert.equal(location.pathname, '/conectar-ia');

  return location.searchParams.get('pedido');
};

const consentPage = async (cookie, pedido) => {
  const res = await fetch(`${BASE_URL}/conectar-ia?pedido=${pedido}`, {
    headers: cookie ? { Cookie: cookie } : {},
    redirect: 'manual',
  });

  return { status: res.status, location: res.headers.get('location'), headers: res.headers, html: await res.text() };
};

const answer = async (cookie, pedido, approve = true, headers = {}) =>
  await trpcAs(cookie, 'mutation', 'revalle.helpAi.answerConsent', { pedido, approve }, headers);

const post = async (route, fields, headers = {}) => {
  const res = await fetch(`${BASE_URL}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString(),
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  for (const key of ['access_token', 'refresh_token']) {
    if (body?.[key]) {
      issued.push(body[key]);
    }
  }

  return { status: res.status, body, headers: res.headers };
};

const token = (fields) => post('/api/mcp/oauth/token', fields);

/** Autoriza e devolve o código com o que é preciso para trocar. */
const getCode = async (cookie, client = CLAUDE) => {
  const { verifier, challenge } = newPkce();
  const res = await answer(cookie, await openAuthorize(authorizeQuery({ client, challenge })));

  assert.equal(res.status, 200, res.text);

  const location = new URL(json(res).location);

  assert.equal(`${location.origin}${location.pathname}`, client.redirect);
  assert.equal(location.searchParams.get('state'), `st+/=& ${RUN}`);
  assert.equal(location.searchParams.get('iss'), BASE_URL);

  const code = location.searchParams.get('code');

  issued.push(code);

  return {
    grant_type: 'authorization_code',
    code,
    client_id: client.id,
    redirect_uri: client.redirect,
    code_verifier: verifier,
    resource: RESOURCE,
  };
};

const connect = async (cookie, client = CLAUDE) => {
  const res = await token(await getCode(cookie, client));

  assert.equal(res.status, 200, JSON.stringify(res.body?.error));

  return { access: res.body.access_token, refresh: res.body.refresh_token, body: res.body, headers: res.headers };
};

const refresh = (refreshToken, client = CLAUDE) =>
  token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.id });

/** Uma chamada ao MCP como os clientes de 2025 (sem estado). */
const mcp = async (accessToken, method, params, headers = {}) => {
  const res = await fetch(RESOURCE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-11-25',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  const data = text.match(/^data: (.+)$/m)?.[1] ?? text;
  let body = null;

  try {
    body = JSON.parse(data);
  } catch {
    // resposta sem JSON
  }

  return { status: res.status, headers: res.headers, body, text };
};

const callTool = async (accessToken, name, args = {}) => {
  const res = await mcp(accessToken, 'tools/call', { name, arguments: args });

  assert.equal(res.status, 200, res.text);

  return {
    text: res.body.result?.content?.[0]?.text ?? '',
    isError: res.body.result?.isError === true,
    body: res.body,
  };
};

const works = async (accessToken) => (await mcp(accessToken, 'tools/list', {})).status === 200;

const fx = {};

before(async () => {
  assert.ok(process.env.REVSIGN_ADMIN_EMAIL && process.env.REVSIGN_ADMIN_PASSWORD, 'defina REVSIGN_ADMIN_*');

  fx.admin = await signIn(process.env.REVSIGN_ADMIN_EMAIL, process.env.REVSIGN_ADMIN_PASSWORD);

  for (const key of ['member', 'gone', 'moved']) {
    const email = `v67-${key}-${RUN}@revalle.com.br`;

    ensureTestAccount(email, `Teste ${key}`);
    fx[key] = { email, id: idOf(email), cookie: await signInAs(email) };
  }
});

// Os limites valem de verdade no app: cada teste começa com o contador zerado (só no banco de teste).
beforeEach(() => {
  db(`delete from "RateLimit" where action like 'revalle.help-ai.%'`);
});

after(() => {
  db(`delete from "User" where email like 'v67-%-${RUN}@revalle.com.br'`);
  db(`delete from "RevalleMcpConnection" where "userId" = ${idOf(process.env.REVSIGN_ADMIN_EMAIL)}`);
});

const setProfile = async (userId, enabled, cookie = fx.admin) =>
  await trpcAs(cookie, 'mutation', 'revalle.helpAi.setUser', { userId, enabled });

test('Ajuda: qualquer conta abre; artigo de Admin só para administrador', async () => {
  const get = async (route, cookie) => {
    const res = await fetch(`${BASE_URL}${route}`, { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' });

    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  };

  assert.equal((await get('/ajuda')).location, '/signin');

  const member = await get('/ajuda', fx.member.cookie);

  assert.equal(member.status, 200);
  assert.match(member.html, /Enviar uma nota fiscal/);
  assert.doesNotMatch(member.html, /admin-farol-mensal|admin-pessoas/);
  assert.doesNotMatch(member.html, /help-ai-section/);

  const admin = await get('/ajuda', fx.admin);

  assert.match(admin.html, /admin-farol-mensal/);
  assert.match(admin.html, /help-ai-section/);
  assert.ok(admin.html.includes(RESOURCE));

  assert.equal((await get('/ajuda/enviar-nota-fiscal', fx.member.cookie)).status, 200);
  assert.equal((await get('/ajuda/admin-pessoas', fx.admin)).status, 200);

  const hidden = await get('/ajuda/admin-pessoas', fx.member.cookie);
  const missing = await get('/ajuda/nao-existe', fx.member.cookie);

  assert.equal(hidden.status, 404);
  assert.equal(missing.status, 404);
  assert.doesNotMatch(hidden.html, /Contas sem confirmar/);

  const single = await get('/ajuda/admin-pessoas.data', fx.member.cookie);

  assert.doesNotMatch(single.html, /Contas sem confirmar/);

  // Nenhum arquivo do navegador traz os artigos (sairiam os de Admin para todo mundo).
  const scripts = [...member.html.matchAll(/\/assets\/[\w.$-]*ajuda[\w.$-]*\.js/g)].map((match) => match[0]);

  assert.ok(scripts.length > 0);

  for (const script of new Set(scripts)) {
    assert.doesNotMatch(await (await fetch(`${BASE_URL}${script}`)).text(), /admin-farol-mensal/);
  }
});

test('metadados do OAuth e 401 com o caminho para se autorizar', async () => {
  for (const suffix of ['', '/api/mcp']) {
    const res = await fetch(`${BASE_URL}/.well-known/oauth-protected-resource${suffix}`);
    const body = await res.json();

    assert.equal(body.resource, RESOURCE);
    assert.deepEqual(body.authorization_servers, [BASE_URL]);
    assert.deepEqual(body.scopes_supported, ['ajuda:ler']);
  }

  const server = await (await fetch(`${BASE_URL}/.well-known/oauth-authorization-server`)).json();

  assert.equal(server.issuer, BASE_URL);
  assert.equal(server.client_id_metadata_document_supported, true);
  assert.equal(server.authorization_response_iss_parameter_supported, true);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(server.token_endpoint_auth_methods_supported, ['none']);
  assert.equal(server.registration_endpoint, undefined);

  const anonymous = await mcp(null, 'tools/list', {});

  assert.equal(anonymous.status, 401);
  assert.match(
    anonymous.headers.get('www-authenticate'),
    /^Bearer resource_metadata="[^"]+\/api\/mcp", scope="ajuda:ler"$/,
  );
  assert.equal(anonymous.headers.get('access-control-allow-origin'), null);
});

test('consentimento: login com volta, portões, sem moldura, e sem acesso não autoriza', async () => {
  const pedido = await openAuthorize(authorizeQuery());
  const signedOut = await consentPage(null, pedido);

  assert.equal(signedOut.status, 302);
  assert.equal(signedOut.location, `/signin?returnTo=${encodeURIComponent(`/conectar-ia?pedido=${pedido}`)}`);

  // Depois do login a volta chega inteira.
  const back = await fetch(`${BASE_URL}${signedOut.location}`, { headers: { Cookie: fx.admin }, redirect: 'manual' });

  assert.equal(back.headers.get('location'), `/conectar-ia?pedido=${pedido}`);

  const page = await consentPage(fx.admin, pedido);

  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.html, /Claude/);
  assert.match(page.html, /claude\.ai/);

  // Sem o perfil: a tela explica, e o "Autorizar" chamado por fora é recusado.
  assert.match((await consentPage(fx.member.cookie, pedido)).html, /Você ainda não pode conectar/);
  assert.equal((await answer(fx.member.cookie, pedido)).status, 403);

  // CSRF: outra origem, e sem sessão.
  assert.equal((await answer(fx.admin, pedido, true, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await answer('', pedido)).status, 401);

  // Token de API não autoriza no lugar da pessoa.
  if (process.env.REVSIGN_SENDER_API_TOKEN) {
    const withApiToken = await answer('', pedido, true, { Authorization: process.env.REVSIGN_SENDER_API_TOKEN });

    assert.equal(withApiToken.status, 401);
  }

  // "Suas unidades" pendente: nem a tela nem a chamada direta passam.
  await setProfile(fx.member.id, true);
  db(
    `update "RevalleUnitChoice" set "confirmedAt" = null, "standardTeamChosenAt" = null where "userId" = ${fx.member.id}`,
  );
  assert.equal((await consentPage(fx.member.cookie, pedido)).location, '/suas-unidades');
  assert.equal((await answer(fx.member.cookie, pedido)).status, 403);
  db(
    `update "RevalleUnitChoice" set "confirmedAt" = now(), "standardTeamChosenAt" = now() where "userId" = ${fx.member.id}`,
  );

  // Sessão de embed (só assina dentro de outra página) conta como não entrou.
  db(`update "Session" set "isEmbed" = true where "userId" = ${fx.member.id}`);
  assert.match((await consentPage(fx.member.cookie, pedido)).location, /^\/signin/);
  assert.ok((await answer(fx.member.cookie, pedido)).status >= 400);
  db(`update "Session" set "isEmbed" = false where "userId" = ${fx.member.id}`);

  // "Cancelar" volta com o erro, sem código.
  const denied = new URL(json(await answer(fx.admin, pedido, false)).location);

  assert.equal(denied.searchParams.get('error'), 'access_denied');
  assert.equal(denied.searchParams.get('code'), null);
  assert.equal(denied.searchParams.get('iss'), BASE_URL);
});

test('pedido errado: cliente ou volta não conferidos ficam na tela; o resto volta com o erro', async () => {
  const invalid = [
    { client_id: 'https://evil.example/oauth/x' },
    { client_id: 'https://claude.ai.evil.example/oauth/x' },
    { client_id: 'https://169.254.169.254/oauth/x' },
    { client_id: 'http://claude.ai/oauth/mcp-oauth-client-metadata' },
    { client_id: 'https://claude.ai/oauth/nao-existe' },
    { redirect_uri: 'https://evil.example/callback' },
    { redirect_uri: `${CLAUDE.redirect}/outro` },
    { redirect_uri: `${CLAUDE.redirect}?x=1` },
    { redirect_uri: 'http://localhost:51999/callback' },
    { client_id: null },
  ];

  for (const changes of invalid) {
    const pedido = await openAuthorize(authorizeQuery(changes));
    const page = await consentPage(fx.admin, pedido);

    assert.equal(page.status, 200, JSON.stringify(changes));
    assert.match(page.html, /Pedido de conexão inválido/, JSON.stringify(changes));
    assert.equal((await answer(fx.admin, pedido)).status, 403, JSON.stringify(changes));
  }

  const redirected = [
    [{ code_challenge: null }, 'invalid_request'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ resource: `${BASE_URL}/api/v2` }, 'invalid_target'],
    [{ scope: 'tudo' }, 'invalid_scope'],
    [{ response_type: 'token' }, 'unsupported_response_type'],
  ];

  for (const [changes, error] of redirected) {
    const pedido = await openAuthorize(authorizeQuery(changes));
    const location = new URL((await consentPage(fx.admin, pedido)).location);

    assert.equal(`${location.origin}${location.pathname}`, CLAUDE.redirect);
    assert.equal(location.searchParams.get('error'), error);
    assert.equal(location.searchParams.get('iss'), BASE_URL);

    // A chamada direta também não gera código.
    assert.equal(new URL(json(await answer(fx.admin, pedido)).location).searchParams.get('code'), null);
  }
});

test('limite: muitos pedidos de autorização da mesma pessoa param de responder', async () => {
  const pedido = await openAuthorize(authorizeQuery());
  const statuses = [];

  for (let index = 0; index < 42; index += 1) {
    statuses.push((await answer(fx.admin, pedido, false)).status);
  }

  assert.equal(statuses[0], 200);
  assert.equal(statuses.at(-1), 429);
});

test('código: PKCE, cliente e volta amarrados, prazo, uso único, e o reuso corta o que ele gerou', async () => {
  const fails = async (changes) => {
    const grant = { ...(await getCode(fx.admin)), ...changes };
    const res = await token(grant);

    assert.equal(res.status, 400, JSON.stringify(changes));

    return res.body.error;
  };

  assert.equal(await fails({ code_verifier: newPkce().verifier }), 'invalid_grant');
  assert.equal(await fails({ code_verifier: '' }), 'invalid_request');
  assert.equal(await fails({ redirect_uri: CHATGPT.redirect }), 'invalid_grant');
  assert.equal(await fails({ client_id: CHATGPT.id }), 'invalid_grant');
  assert.equal(await fails({ resource: `${BASE_URL}/api/v2` }), 'invalid_target');
  assert.equal(await fails({ grant_type: 'password' }), 'unsupported_grant_type');

  // Código queimado por uma tentativa errada não serve nem com os dados certos.
  const burned = await getCode(fx.admin);

  assert.equal((await token({ ...burned, code_verifier: newPkce().verifier })).status, 400);
  assert.equal((await token(burned)).body.error, 'invalid_grant');

  // Vencido.
  const expired = await getCode(fx.admin);

  db(
    `update "RevalleMcpAuthCode" set "expiresAt" = now() - interval '1 second' where "codeHash" = '${createHash('sha256').update(expired.code).digest('hex')}'`,
  );
  assert.equal((await token(expired)).body.error, 'invalid_grant');

  // Reuso.
  const grant = await getCode(fx.admin);
  const first = await token(grant);

  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(await works(first.body.access_token), true);
  assert.equal((await token(grant)).body.error, 'invalid_grant');
  assert.equal(await works(first.body.access_token), false);
  assert.equal((await refresh(first.body.refresh_token)).body.error, 'invalid_grant');

  // Dois pedidos ao mesmo tempo: no máximo um recebe, e a ligação dele é cortada pelo reuso.
  const raced = await getCode(fx.admin);
  const results = await Promise.all([token(raced), token(raced), token(raced)]);
  const winners = results.filter((res) => res.status === 200);

  assert.equal(winners.length, 1);
  assert.equal(await works(winners[0].body.access_token), false);
});

test('refresh: troca a cada uso, e o reuso corta a ligação inteira', async () => {
  const connection = await connect(fx.admin);

  assert.equal(connection.body.token_type, 'Bearer');
  assert.equal(connection.body.scope, 'ajuda:ler');
  assert.ok(connection.body.expires_in <= 1800);

  // De outro cliente não vale, e não gasta o token.
  assert.equal((await refresh(connection.refresh, CHATGPT)).body.error, 'invalid_grant');
  // O de acesso não serve de refresh, nem o contrário.
  assert.equal((await refresh(connection.access)).body.error, 'invalid_grant');
  assert.equal(await works(connection.refresh), false);

  const second = await refresh(connection.refresh);

  assert.equal(second.status, 200);
  assert.notEqual(second.body.refresh_token, connection.refresh);
  assert.equal(await works(second.body.access_token), true);

  assert.equal((await refresh(connection.refresh)).body.error, 'invalid_grant');
  assert.equal(await works(second.body.access_token), false);
  assert.equal((await refresh(second.body.refresh_token)).body.error, 'invalid_grant');
});

test('o token só vale no MCP, e nada do RevSign vale no MCP', async () => {
  const { access } = await connect(fx.admin);
  const auth = { Authorization: `Bearer ${access}` };

  for (const route of ['/api/v1/documents', '/api/v2/envelope', '/api/v2/document']) {
    const res = await fetch(`${BASE_URL}${route}`, { headers: auth });

    assert.ok(res.status >= 400, `${route}: ${res.status}`);
  }

  const session = await fetch(`${BASE_URL}/api/trpc/revalle.helpAi.connections?input=%7B%7D`, { headers: auth });

  assert.equal(session.status, 401);

  // Cookie de sessão e token de API não entram no MCP.
  assert.equal((await mcp(null, 'tools/list', {}, { Cookie: fx.admin })).status, 401);

  for (const value of [process.env.REVSIGN_API_TOKEN, process.env.REVSIGN_SENDER_API_TOKEN].filter(Boolean)) {
    assert.equal((await mcp(value, 'tools/list', {})).status, 401);
  }

  // Audiência: token de outro recurso não vale; no endereço também não.
  db(`update "RevalleMcpConnection" set resource = 'https://outro.example/api/mcp' where "revokedAt" is null`);
  assert.equal(await works(access), false);
  db(`update "RevalleMcpConnection" set resource = ${sql(RESOURCE)} where "revokedAt" is null`);
  assert.equal(await works(access), true);
  assert.equal((await fetch(`${RESOURCE}?access_token=${access}`, { method: 'POST' })).status, 401);

  // Token vencido.
  const hash = createHash('sha256').update(access).digest('hex');

  db(`update "RevalleMcpToken" set "expiresAt" = now() - interval '1 second' where "tokenHash" = '${hash}'`);

  const expired = await mcp(access, 'tools/list', {});

  assert.equal(expired.status, 401);
  assert.match(expired.headers.get('www-authenticate'), /error="invalid_token"/);
});

test('endpoint: origem de navegador, método e tamanho', async () => {
  const { access } = await connect(fx.admin);

  assert.equal((await mcp(access, 'tools/list', {}, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await mcp(access, 'tools/list', {}, { Origin: 'https://claude.ai' })).status, 200);

  for (const method of ['GET', 'DELETE']) {
    const res = await fetch(RESOURCE, { method, headers: { Authorization: `Bearer ${access}` } });

    assert.equal(res.status, 405, method);
  }

  assert.equal((await mcp(access, 'tools/call', { name: 'x', arguments: { a: 'x'.repeat(80_000) } })).status, 413);
});

test('acesso: perfil, conta desativada e e-mail que mudou de dono', async () => {
  // Só o administrador dá o perfil.
  assert.equal((await setProfile(fx.gone.id, true, fx.gone.cookie)).status, 403);

  for (const key of ['member', 'gone', 'moved']) {
    assert.equal((await setProfile(fx[key].id, true)).status, 200);
    fx[key].tokens = await connect(fx[key].cookie);
    assert.equal(await works(fx[key].tokens.access), true);
  }

  // Tirar o perfil corta na hora; dar de novo não ressuscita a ligação.
  await setProfile(fx.member.id, false);
  assert.equal(await works(fx.member.tokens.access), false);
  assert.equal((await refresh(fx.member.tokens.refresh)).body.error, 'invalid_grant');
  await setProfile(fx.member.id, true);
  assert.equal(await works(fx.member.tokens.access), false);

  // Mesmo tirado direto do banco (sem passar pela tela), a próxima chamada é recusada.
  const direct = await connect(fx.member.cookie);

  db(`delete from "RevalleHelpAiUser" where "userId" = ${fx.member.id}`);
  assert.equal((await refresh(direct.refresh)).body.error, 'invalid_grant');
  assert.equal(await works(direct.access), false);

  // Código pedido antes de perder o acesso não vira token.
  await setProfile(fx.member.id, true);
  const pending = await getCode(fx.member.cookie);

  await setProfile(fx.member.id, false);
  assert.equal((await token(pending)).body.error, 'invalid_grant');

  // Conta desativada pelo administrador.
  const disabled = await trpcAs(fx.admin, 'mutation', 'admin.user.disable', { id: fx.gone.id });

  assert.equal(disabled.status, 200, disabled.text);
  assert.equal(await works(fx.gone.tokens.access), false);
  assert.equal((await refresh(fx.gone.tokens.refresh)).body.error, 'invalid_grant');
  assert.equal(
    db(`select "revokedReason" from "RevalleMcpConnection" where "userId" = ${fx.gone.id} and "revokedAt" is not null`),
    'ACCESS',
  );

  // "E-mail mudou de dono": corta e a pessoa nova não herda o perfil.
  const flagged = await trpcAs(fx.admin, 'mutation', 'revalle.ownerCheck.flag', { userId: fx.moved.id });

  assert.equal(flagged.status, 200, flagged.text);
  assert.equal(await works(fx.moved.tokens.access), false);
  assert.equal(db(`select count(*) from "RevalleHelpAiUser" where "userId" = ${fx.moved.id}`), '0');
});

test('ferramentas: só leitura, e artigo de Admin só para administrador', async () => {
  await setProfile(fx.member.id, true);
  const member = (await connect(fx.member.cookie, CHATGPT)).access;
  const admin = (await connect(fx.admin)).access;

  const { tools } = (await mcp(admin, 'tools/list', {})).body.result;

  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'abrir_artigo',
    'buscar_na_ajuda',
    'listar_areas',
    'ver_novidades',
  ]);
  assert.ok(
    tools.every((tool) => tool.annotations.readOnlyHint === true && tool.annotations.destructiveHint === false),
  );

  const found = await callTool(member, 'buscar_na_ajuda', { pergunta: 'um time inteiro pode criar formularios?' });

  assert.match(found.text, /criar-formulario/);
  assert.ok(found.text.includes(`${BASE_URL}/ajuda/`));

  const article = await callTool(member, 'abrir_artigo', { id: 'enviar-nota-fiscal' });

  assert.match(article.text, /## Passo a passo\n1\. /);
  assert.match(article.text, /## O que não dá para fazer/);

  const hidden = await callTool(member, 'abrir_artigo', { id: 'admin-pessoas' });
  const missing = await callTool(member, 'abrir_artigo', { id: 'nao-existe' });

  assert.equal(hidden.isError, true);
  assert.equal(hidden.text, missing.text);
  assert.doesNotMatch((await callTool(member, 'listar_areas')).text, /admin-/);
  assert.doesNotMatch(
    (await callTool(member, 'buscar_na_ajuda', { pergunta: 'farol mensal pessoas admin' })).text,
    /admin-/,
  );
  assert.match((await callTool(admin, 'listar_areas')).text, /admin-pessoas/);
  assert.equal((await callTool(admin, 'abrir_artigo', { id: 'admin-pessoas' })).isError, false);
  assert.match((await callTool(member, 'ver_novidades', { quantidade: 1 })).text, /v\.\d+/);

  // Argumento inválido não derruba nada.
  const bad = await mcp(member, 'tools/call', { name: 'buscar_na_ajuda', arguments: { pergunta: 'x'.repeat(400) } });

  assert.ok(bad.body.error || bad.body.result?.isError);

  // Limite por pessoa.
  db(
    `insert into "RateLimit" (key, action, bucket, count) values ('id:user:${fx.member.id}', 'revalle.help-ai.mcp-user', date_trunc('minute', now() at time zone 'utc'), 1000), ('id:user:${fx.member.id}', 'revalle.help-ai.mcp-user', date_trunc('minute', now() at time zone 'utc') + interval '1 minute', 1000) on conflict (key, action, bucket) do update set count = 1000`,
  );
  assert.equal((await mcp(member, 'tools/list', {})).status, 429);
  db(`delete from "RateLimit" where action = 'revalle.help-ai.mcp-user'`);
});

test('conexões: cada um vê e desliga as suas; o aplicativo também desliga', async () => {
  const list = async (cookie) => json(await trpcAs(cookie, 'query', 'revalle.helpAi.connections', undefined));
  const mine = await list(fx.member.cookie);

  assert.equal(mine.length, 1);
  assert.equal(mine[0].clientName, 'ChatGPT');

  const adminId = (await list(fx.admin))[0].id;

  // A de outra pessoa responde como inexistente e continua valendo.
  assert.equal((await trpcAs(fx.member.cookie, 'mutation', 'revalle.helpAi.disconnect', { id: adminId })).status, 404);
  assert.ok((await list(fx.admin)).some((item) => item.id === adminId));

  assert.equal(
    (await trpcAs(fx.member.cookie, 'mutation', 'revalle.helpAi.disconnect', { id: mine[0].id })).status,
    200,
  );
  assert.deepEqual(await list(fx.member.cookie), []);
  assert.equal(db(`select "revokedReason" from "RevalleMcpConnection" where id = ${sql(mine[0].id)}`), 'USER');

  const { access, refresh: refreshToken } = await connect(fx.admin);

  assert.equal((await post('/api/mcp/oauth/revoke', { token: refreshToken, client_id: CHATGPT.id })).status, 200);
  assert.equal(await works(access), true, 'outro cliente não revoga');
  assert.equal((await post('/api/mcp/oauth/revoke', { token: refreshToken, client_id: CLAUDE.id })).status, 200);
  assert.equal(await works(access), false);
});

test('cliente oficial do MCP (SDK), da descoberta à resposta, como o Claude Code', async (t) => {
  const sdkDir = process.env.REVSIGN_MCP_SDK_DIR;

  if (!sdkDir) {
    t.skip('defina REVSIGN_MCP_SDK_DIR');
    return;
  }

  const { Client, StreamableHTTPClientTransport, UnauthorizedError } = await import(
    pathToFileURL(path.join(sdkDir, 'node_modules/@modelcontextprotocol/client/dist/index.mjs')).href
  );

  for (const versionNegotiation of [undefined, { mode: 'auto' }]) {
    const saved = {};
    const provider = {
      redirectUrl: CLAUDE_CODE.redirect,
      clientMetadataUrl: CLAUDE_CODE.id,
      clientMetadata: { client_name: 'Teste', redirect_uris: [CLAUDE_CODE.redirect] },
      state: () => 'estado-sdk',
      clientInformation: () => saved.client,
      saveClientInformation: (value) => {
        saved.client = value;
      },
      tokens: () => saved.tokens,
      saveTokens: (value) => {
        saved.tokens = value;
        issued.push(value.access_token, value.refresh_token);
      },
      redirectToAuthorization: (url) => {
        saved.url = url;
      },
      saveCodeVerifier: (value) => {
        saved.verifier = value;
      },
      codeVerifier: () => saved.verifier,
      saveDiscoveryState: (value) => {
        saved.discovery = value;
      },
      discoveryState: () => saved.discovery,
    };
    const newClient = () =>
      new Client({ name: 'teste', version: '1' }, versionNegotiation ? { versionNegotiation } : {});
    const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), { authProvider: provider });

    await assert.rejects(newClient().connect(transport), (error) => error instanceof UnauthorizedError);
    assert.equal(saved.client.client_id, CLAUDE_CODE.id);
    assert.equal(saved.url.searchParams.get('resource'), RESOURCE);

    const pedido = await openAuthorize(saved.url.search.slice(1));

    assert.match((await consentPage(fx.admin, pedido)).html, /help-ai-consent-loopback/);

    const location = new URL(json(await answer(fx.admin, pedido)).location);

    assert.equal(location.port, '51999');
    await transport.finishAuth(location.searchParams);

    const client = newClient();

    await client.connect(new StreamableHTTPClientTransport(new URL(RESOURCE), { authProvider: provider }));

    const { tools } = await client.listTools();
    const result = await client.callTool({ name: 'buscar_na_ajuda', arguments: { pergunta: 'esqueci a senha' } });

    assert.equal(tools.length, 4);
    assert.match(result.content[0].text, /entrar-e-esqueci-a-senha/);

    // O SDK renova sozinho quando o acesso vence.
    db(
      `update "RevalleMcpToken" set "expiresAt" = now() - interval '1 second' where "tokenHash" = '${createHash('sha256').update(saved.tokens.access_token).digest('hex')}'`,
    );
    const before = saved.tokens.access_token;

    assert.equal((await client.listTools()).tools.length, 4);
    assert.notEqual(saved.tokens.access_token, before);
    t.diagnostic(`versão do protocolo: ${client.getNegotiatedProtocolVersion?.() ?? 'n/d'}`);
    await client.close();
  }
});

test('navegador: Ajuda, artigo, consentimento e conexões (1280 e 390 px)', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('sem a imagem do Playwright');
    return;
  }

  const shotDir = process.env.SHOT_DIR;

  if (shotDir) {
    mkdirSync(shotDir, { recursive: true });
  }

  const pedidos = [];

  for (let index = 0; index < 2; index += 1) {
    pedidos.push(await openAuthorize(authorizeQuery({ client: index === 0 ? CLAUDE : CLAUDE_CODE })));
  }

  const result = await runBrowserScript({
    script: 'ajuda-mcp.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      admin: fx.admin,
      member: fx.member.cookie,
      memberEmail: fx.member.email,
      pedidos,
      login: { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD },
    },
    shotDir,
  });

  t.diagnostic(result.stdout);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  if (shotDir) {
    assert.ok(readdirSync(shotDir).some((name) => name.startsWith('v67-')));
  }
});

test('nenhum código ou token no log do app nem em claro no banco', () => {
  const logs = appLogs();

  assert.ok(issued.length > 10);
  assert.ok(
    issued.every((secret) => !logs.includes(secret)),
    'segredo no log',
  );
  assert.ok(!logs.includes('um time inteiro pode criar formularios'), 'pergunta no log');
  assert.equal(db(`select count(*) from "RevalleMcpToken" where "tokenHash" !~ '^[0-9a-f]{64}$'`), '0');
});
