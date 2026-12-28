// Ajudantes dos testes de integração do RevSign (rodam contra a stack local; Node 24+, sem dependências).
// Variáveis: REVSIGN_URL (padrão http://localhost:3000), REVSIGN_API_TOKEN (token de API do time).
// As funções de API aceitam `apiToken` para agir com outro token (ex.: o do remetente no aceite da Fase 4).
// Uso: node --test --test-concurrency=1 scripts/revalle/tests/*.test.mjs (ver revalle/docs/testes.md)

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

export const BASE_URL = (process.env.REVSIGN_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE_URL}/api/v2-beta`;
const MAILPIT = 'http://localhost:8025/api/v1';
const authHeaders = (apiToken = process.env.REVSIGN_API_TOKEN) => ({ Authorization: `Bearer ${apiToken}` });

// O app fecha conexões ociosas (keep-alive). Depois de uma espera longa (selagem, reselagem, poppler), o fetch pode
// reaproveitar um socket que o servidor já fechou: EPIPE/ECONNRESET ao escrever ou UND_ERR_SOCKET ("other side
// closed") ao ler. Repetir UMA vez é seguro para pedidos idempotentes (GET/HEAD), mesmo que o servidor tenha
// chegado a processar o primeiro.
// POST NÃO é idempotente. A única exceção é a criação de documento (`retryCreateOnStaleSocket`), que repete nos
// mesmos três erros: na prática o UND_ERR_SOCKET aparece justamente no POST da criação (socket ocioso fechado pelo
// servidor), então restringir a EPIPE/ECONNRESET deixaria o teste instável. Risco aceito: se o servidor já tiver
// criado o documento quando a conexão caiu, a repetição cria outro e o primeiro fica como envelope de teste órfão
// (inofensivo na stack local descartável; o teste segue com o segundo). Nenhum outro POST é repetido.
const STALE_SOCKET_CODES = new Set(['EPIPE', 'ECONNRESET', 'UND_ERR_SOCKET']);

export const isStaleSocketError = (error) =>
  STALE_SOCKET_CODES.has(error?.cause?.code) || STALE_SOCKET_CODES.has(error?.code);

// Executa `fn` e, se falhar por socket velho, executa de novo uma única vez. `fn` deve fazer o pedido E ler o corpo.
// Só para pedidos idempotentes; para criar documento use `retryCreateOnStaleSocket` (ver o risco acima).
export const retryOnStaleSocket = async (fn) => {
  try {
    return await fn();
  } catch (error) {
    if (!isStaleSocketError(error)) {
      throw error;
    }

    return fn();
  }
};

// Criação de documento (POST): repete uma vez em socket velho, aceitando o risco de um envelope órfão (ver acima).
export const retryCreateOnStaleSocket = (fn) => retryOnStaleSocket(fn);

// fetch para GET/HEAD com a repetição acima; `read(res)` lê o corpo dentro da repetição (padrão: parse).
export const fetchIdempotent = (url, init = {}, read = parse) => {
  const method = (init.method ?? 'GET').toUpperCase();

  if (method !== 'GET' && method !== 'HEAD') {
    throw new Error(`fetchIdempotent só repete GET/HEAD (recebeu ${method})`);
  }

  return retryOnStaleSocket(async () => read(await fetch(url, init)));
};

const parse = async (res) => {
  const text = await res.text();

  try {
    return { status: res.status, ok: res.ok, body: JSON.parse(text), text };
  } catch {
    return { status: res.status, ok: res.ok, body: undefined, text };
  }
};

// API v2 com token. Devolve { status, ok, body, text } (não lança em erro HTTP). GET repete em socket velho.
export const api = async (method, route, body, { apiToken } = {}) => {
  if (method === 'GET' && !body) {
    return fetchIdempotent(`${API}${route}`, { headers: authHeaders(apiToken) });
  }

  return parse(
    await fetch(`${API}${route}`, {
      method,
      headers: body ? { ...authHeaders(apiToken), 'Content-Type': 'application/json' } : authHeaders(apiToken),
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
};

// Baixa um item do envelope (`version`: original, signed ou pending) como Buffer; lança se o status não for 200.
export const downloadItem = (itemId, version, { apiToken } = {}) =>
  fetchIdempotent(
    `${API}/envelope/item/${itemId}/download?version=${version}`,
    { headers: authHeaders(apiToken) },
    async (res) => {
      if (res.status !== 200) {
        throw new Error(`download ${version}: HTTP ${res.status} ${await res.text()}`);
      }

      return Buffer.from(await res.arrayBuffer());
    },
  );

// Rota tRPC pública (POST), como a página de assinatura chama. O IP vem do proxy em produção; aqui é simulado.
export const trpc = async (procedure, input, headers = {}) =>
  parse(
    await fetch(`${BASE_URL}/api/trpc/${procedure}`, {
      method: 'POST',
      headers: {
        Origin: new URL(BASE_URL).origin,
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.7',
        'User-Agent': 'revsign-gate-test',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );

// Cria um envelope (DOCUMENT por padrão) com um campo de assinatura por destinatário. Devolve { status, ok, body, text, id, envelope }.
export const createEnvelope = async ({
  recipients,
  pdf = 'assets/example.pdf',
  title,
  meta,
  type = 'DOCUMENT',
  apiToken,
} = {}) => {
  const form = new FormData();

  form.append(
    'payload',
    JSON.stringify({
      title: title ?? `[TESTE] ${new Date().toISOString()}`,
      type,
      meta: { distributionMethod: 'NONE', ...meta },
      recipients: recipients.map((r) => ({
        role: 'SIGNER',
        name: 'Teste',
        fields: [{ type: 'SIGNATURE', page: 1, positionX: 10, positionY: 80, width: 30, height: 8 }],
        ...r,
      })),
    }),
  );
  form.append('files', new File([readFileSync(pdf)], path.basename(pdf), { type: 'application/pdf' }));

  const res = await parse(
    await fetch(`${API}/envelope/create`, { method: 'POST', headers: authHeaders(apiToken), body: form }),
  );
  const id = res.body?.id;

  return { ...res, id, envelope: id ? (await api('GET', `/envelope/${id}`, undefined, { apiToken })).body : undefined };
};

// Envia o envelope e devolve os destinatários (com token).
export const distribute = async (id, { apiToken } = {}) =>
  (await api('POST', '/envelope/distribute', { envelopeId: id }, { apiToken })).body.recipients;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// O relógio da máquina pode saltar. No WSL2, com a hora do Windows atrasada, ele volta de 9 a 12 s e adianta de novo a
// cada 32 s (ver revalle/docs/testes.md), e app, banco, Mailpit e testes dividem esse relógio. Por isso, nos testes: prazo
// com `performance.now()`, e "o que veio depois" pela identidade (ID do e-mail, xmin da linha), nunca pela data.

const mailpitJson = (url) => fetchIdempotent(url, {}, (res) => res.json());

export const mailsTo = async (to) =>
  (await mailpitJson(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}`)).messages ?? [];

export const mailById = (id) => mailpitJson(`${MAILPIT}/message/${id}`);

// O e-mail do topo da lista de `to` (ou undefined). Só serve para endereço novo, com um e-mail só (ver `mailIdsTo`).
export const latestMail = async (to) => {
  const [first] = await mailsTo(to);

  return first ? await mailById(first.ID) : undefined;
};

// IDs dos e-mails que `to` já recebeu: guarde antes da ação e passe a `waitNewMail`. O Mailpit ordena pela data de
// chegada no relógio da máquina, então "o primeiro da lista" não é o mais novo depois de um salto para trás.
export const mailIdsTo = async (to) => new Set((await mailsTo(to)).map((message) => message.ID));

// Primeiro e-mail completo que chegou a `to` depois do retrato `seen` e passa em `matches`. Lança se não vier no prazo.
export const waitNewMail = async (to, seen, { matches = () => true, what = 'e-mail', timeoutMs = 60_000 } = {}) => {
  const checked = new Set(seen);
  const deadline = performance.now() + timeoutMs;

  do {
    for (const { ID } of await mailsTo(to)) {
      if (!checked.has(ID)) {
        checked.add(ID);

        const mail = await mailById(ID);

        if (matches(mail)) {
          return mail;
        }
      }
    }

    await sleep(200);
  } while (performance.now() < deadline);

  throw new Error(`${what} não chegou a ${to} em ${timeoutMs / 1000} s`);
};

// O código fica sozinho numa linha. Procurar 6 dígitos em qualquer lugar pegaria um número do título do documento,
// que vem antes no texto.
export const emailCodeOf = (mail) => mail.Text?.match(/^\s*(\d{6})\s*$/m)?.[1];

// Pede o código como a tela faz e o lê do e-mail que este pedido gerou. Devolve { requested, code }; se o pedido foi
// recusado, só { requested }.
export const requestEmailCode = async ({ token, email, headers = {} }) => {
  const seen = await mailIdsTo(email);
  const requested = await trpc('document.accessAuth.request2FAEmail', { token }, headers);

  if (!requested.ok) {
    return { requested };
  }

  const mail = await waitNewMail(email, seen, { matches: emailCodeOf, what: 'E-mail com o código' });

  return { requested, code: emailCodeOf(mail) };
};

// O código vale do período de 30 s atual para trás, nunca para a frente. Se o relógio volta entre gerar e conferir,
// passando para o período anterior, o código certo é recusado até o relógio chegar de novo aonde estava. Confere, com a
// chave do app, se é esse o caso (o código é o do período atual ou o do próximo): se for, espera ele valer e devolve true.
// Qualquer outro código é uma recusa de verdade e devolve false.
const waitUntilCodeIsValid = async ({ token, code }) => {
  const [email, envelopeId] = db(`select email || '|' || "envelopeId" from "Recipient" where token = '${token}'`).split(
    '|',
  );
  const codeOfPeriod = (periodsAgo) => computeEmailCode({ email, envelopeId, periodsAgo });

  if (codeOfPeriod(0) !== code && codeOfPeriod(-1) !== code) {
    return false;
  }

  const deadline = performance.now() + 45_000;

  while (codeOfPeriod(0) !== code && performance.now() < deadline) {
    await sleep(1000);
  }

  return true;
};

// Conclui com um código pedido em `requestEmailCode` (`extra` entra no corpo, ex.: nextSigner). Devolve a resposta.
export const completeWithSentCode = async ({ token, documentId, code, extra = {}, headers = {} }) => {
  const complete = () =>
    trpc(
      'recipient.completeDocumentWithToken',
      { token, documentId, accessAuthOptions: { type: 'TWO_FACTOR_AUTH', method: 'email', token: code }, ...extra },
      headers,
    );
  const first = await complete();

  if (first.text.includes('TWO_FACTOR_AUTH_FAILED') && (await waitUntilCodeIsValid({ token, code }))) {
    return complete();
  }

  return first;
};

// Conclui o documento como a tela faz: pede o código por e-mail, lê no Mailpit e conclui com ele.
// `extra` entra no corpo da conclusão (ex.: nextSigner). Devolve a resposta da conclusão.
export const completeWithCode = async ({ token, documentId, email, extra = {}, headers = {} }) => {
  const { requested, code } = await requestEmailCode({ token, email, headers });

  if (!requested.ok) {
    return requested;
  }

  return completeWithSentCode({ token, documentId, code, extra, headers });
};

// Código de 6 dígitos do e-mail calculado DENTRO do container do app (a chave não sai de lá; só o código volta).
// `periodsAgo`: quantos períodos de 30 s atrás (a conclusão aceita até 9 atrás, 5 minutos). O padrão é 1: o período atual
// viraria um código "futuro" se o relógio voltasse antes da conferência (ver `waitUntilCodeIsValid`), e um período atrás
// não.
export const computeEmailCode = ({ email, envelopeId, periodsAgo = 1 }) => {
  const script = `
    const crypto = require('node:crypto');
    const [email, envelopeId, periodsAgo] = process.argv.slice(1);
    const secret = crypto.createHmac('sha256', process.env.NEXT_PRIVATE_ENCRYPTION_KEY)
      .update('email-2fa|v1|email:' + email + '|id:' + envelopeId).digest();
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) - Number(periodsAgo)));
    const h = crypto.createHmac('sha1', secret).update(counter).digest();
    const o = h[h.length - 1] & 0xf;
    process.stdout.write(String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'));
  `;

  return execFileSync(
    'docker',
    ['exec', 'revsign-hml-documenso-1', 'node', '-e', script, email, envelopeId, String(periodsAgo)],
    { encoding: 'utf8' },
  ).trim();
};

// Consulta SQL no banco da stack local (psql -At).
export const db = (sql) =>
  execFileSync(
    'docker',
    ['exec', 'revsign-hml-database-1', 'psql', '-U', 'documenso', '-d', 'documenso', '-At', '-c', sql],
    { encoding: 'utf8' },
  ).trim();

// v.69: o banco recusa apagar documento assinado e as provas dele. A LIMPEZA dos testes desliga o gatilho só dentro da
// própria transação (o psql roda um `-c` com vários comandos numa transação só: se algo falha, tudo volta, inclusive o
// gatilho). É o procedimento da TI no revalle/docs/deploy.md. Nunca use para fazer um teste passar.
const PROOF_LOCK_TABLES = [
  'Envelope',
  'Recipient',
  'EnvelopeItem',
  'DocumentAuditLog',
  'Signature',
  'RevalleSignatureProof',
];

export const dbWithoutProofLock = (sql) => {
  const triggers = (action) =>
    PROOF_LOCK_TABLES.map((table) => `alter table "${table}" ${action} trigger "revalle_protect_signed"`).join('; ');

  return db(`${triggers('disable')}; ${sql}; ${triggers('enable')}`);
};

// Cookie de sessão por e-mail e senha (fluxo da tela de login: CSRF + authorize). Devolve o valor para o header Cookie.
// v.27: toda sessão de teste de conta da empresa entra com "Suas unidades" já confirmada (só no banco de teste), para as
// suítes que não testam essa tela. As que testam (unit-choice, organize-by-hr, people-admin, personal-locked) chamam
// `disableAutoUnitChoice()`.
let autoUnitChoice = true;

export const disableAutoUnitChoice = () => {
  autoUnitChoice = false;
};

export const confirmUnitChoiceForTest = (email) => {
  if (autoUnitChoice) {
    // v.32: também o time padrão já escolhido. A linha que existe sem confirmação (posta pelo RH ou pelo TI) fica como está.
    db(
      `insert into "RevalleUnitChoice" as c ("userId", source, "confirmedAt", "standardTeamChosenAt", "updatedAt") select id, 'SELF', now(), now(), now() from "User" where lower(email) = lower('${String(email).replaceAll("'", "''")}') on conflict ("userId") do update set "standardTeamChosenAt" = now() where c."confirmedAt" is not null and c."standardTeamChosenAt" is null`,
    );
  }
};

export const signIn = async (email, password) => {
  confirmUnitChoiceForTest(email);

  const origin = new URL(BASE_URL).origin;
  const jar = new Map();

  const collect = (res) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');

      jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
  };

  const { csrfToken } = await fetchIdempotent(`${BASE_URL}/api/auth/csrf`, { headers: { Origin: origin } }, (res) => {
    collect(res);

    return res.json();
  });
  const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ');

  const authorize = () =>
    fetch(`${BASE_URL}/api/auth/email-password/authorize`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie() },
      body: JSON.stringify({ email, password, csrfToken }),
    });
  let res = await authorize();

  // Uma rodada longa de suítes bate no limite de login. Só no banco de teste: zera o contador e tenta de novo.
  if (res.status === 429) {
    db(`delete from "RateLimit" where action = 'auth.login'`);
    res = await authorize();
  }

  collect(res);

  if (!res.ok) {
    throw new Error(`login falhou (${res.status})`);
  }

  return cookie();
};

// Colaboradora fictícia dos cadastros de teste (revalle/colaboradores/dev-seed.sql, "Teste Cadastro"). Sem e-mail na base.
export const SIGNUP_COLABORADOR = { cpf: '11144477735', birthDate: '03/02/1991' };

// IP de teste (faixa TEST-NET-3) sorteado a cada cadastro: `auth.signup` conta por IP (30 por hora), então um IP
// fixo esgotaria o limite no meio da suíte. Com 250 endereços, nenhum chega perto do teto.
const randomTestIp = () => `203.0.113.${Math.floor(Math.random() * 250) + 1}`;

// POST do cadastro, como a tela faz (Fase 7: CPF e data de nascimento). Devolve a Response do `fetch`, sem lançar.
// `revalleCpf` e `revalleBirthDate` entram no corpo só quando informados (para testar o cadastro sem eles).
const fetchSignup = ({ name, email, password, revalleCpf, revalleBirthDate, headers = {} }) =>
  fetch(`${BASE_URL}/api/auth/email-password/signup`, {
    method: 'POST',
    headers: {
      Origin: new URL(BASE_URL).origin,
      'Content-Type': 'application/json',
      'X-Forwarded-For': randomTestIp(),
      ...headers,
    },
    body: JSON.stringify({ name, email, password, revalleCpf, revalleBirthDate }),
  });

// Igual a `fetchSignup`, mas já lida: { status, ok, body, text }.
export const postSignup = async (input) => parse(await fetchSignup(input));

// Cria uma conta de teste como colaboradora "Teste Cadastro". O vínculo e-mail ↔ CPF é único e nasce quando a conta
// confirma o e-mail, então a conta anterior do mesmo CPF seguraria o vínculo e a próxima receberia
// SIGNUP_IDENTITY_CONFLICT: por isso solta o vínculo desse CPF antes de cadastrar. Também zera a trava de 10 conferências
// por CPF a cada 24 horas (`revalle.signup-identity`): todas as contas de teste usam o mesmo CPF e passariam do limite.
// Devolve a Response do `fetch` (como os testes antigos já usavam: `created.ok`, `await created.text()`).
export const signupColaborador = ({ name, email, password, headers }) => {
  db(`delete from "RevalleEmailLink" where cpf = '${SIGNUP_COLABORADOR.cpf}'`);
  db(`delete from "RateLimit" where action = 'revalle.signup-identity'`);

  return fetchSignup({
    name,
    email,
    password,
    revalleCpf: SIGNUP_COLABORADOR.cpf,
    revalleBirthDate: SIGNUP_COLABORADOR.birthDate,
    headers,
  });
};

// Conta nova e pronta: cadastro como colaboradora "Teste Cadastro" (ver `signupColaborador`), confirmação pelo link do
// Mailpit e login. Devolve { email, name, id, cookie }.
// v.27: a conta da empresa precisa confirmar "Suas unidades" antes de abrir as páginas. As suítes que não testam essa tela
// recebem a confirmação pronta (só no teste); `unitChoice: false` deixa a conta sem escolha (unit-choice, organize-by-hr).
export const createConfirmedAccount = async ({ email, name, password, unitChoice = true }) => {
  const seen = await mailIdsTo(email);
  const created = await signupColaborador({ name, email, password });

  if (!created.ok) {
    throw new Error(`cadastro de ${email} falhou (${created.status}): ${await created.text()}`);
  }

  const mail = await waitNewMail(email, seen, { what: 'E-mail de confirmação da conta' });
  const token = mail.HTML?.match(/\/verify-email\/([A-Za-z0-9_-]+)/)?.[1];

  if (!token) {
    throw new Error(`e-mail de confirmação de ${email} sem o link`);
  }

  const verify = () =>
    fetch(`${BASE_URL}/api/auth/email-password/verify-email`, {
      method: 'POST',
      headers: { Origin: new URL(BASE_URL).origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
  let verified = await verify();

  // As suítes criam muitas contas seguidas e batem no limite global de confirmação (20 a cada 15 min). Só no banco de
  // teste: zera esse contador e tenta de novo, como outras suítes já fazem com os limites delas.
  if (verified.status === 429) {
    db(`delete from "RateLimit" where action = 'auth.verify-email'`);
    verified = await verify();
  }

  if (verified.status !== 200) {
    throw new Error(`confirmação de ${email} falhou (${verified.status}): ${await verified.text()}`);
  }

  const id = Number(db(`select id from "User" where email = '${email}'`));

  if (unitChoice) {
    db(
      `insert into "RevalleUnitChoice" ("userId", source, "confirmedAt", "standardTeamChosenAt", "updatedAt") values (${id}, 'SELF', now(), now(), now()) on conflict ("userId") do nothing`,
    );
  }

  return { email, name, id, cookie: await signIn(email, password) };
};

// tRPC autenticado por sessão. `kind`: 'query' (GET com input na URL) ou 'mutation' (POST). `extraHeaders` (ex.: x-team-id).
// v.65: a chave PIX padrão dos testes (`TEST_PIX_KEY`, um CNPJ fixo) é de outro CNPJ que o emitente das notas fictícias,
// então aprovar (ou corrigir, que aprova) pede "Conferi o titular da chave PIX". As suítes de antes da v.65 aprovam como
// se tivessem marcado; quem testa a conferência manda `pixHolderChecked` (true ou false) de propósito.
// v.66: só a aprovação e a correção. Na troca da forma (`revalle.invoice.setPayment`) o teste diz se marcou a caixa.
const PIX_HOLDER_CHECKED_PROCEDURES = new Set(['revalle.finance.approve', 'revalle.finance.correct']);

const withPixHolderChecked = (procedure, input) =>
  PIX_HOLDER_CHECKED_PROCEDURES.has(procedure) && input && typeof input === 'object' && !('pixHolderChecked' in input)
    ? { ...input, pixHolderChecked: true }
    : input;

export const trpcAs = async (cookie, kind, procedure, rawInput, extraHeaders = {}) => {
  const input = kind === 'mutation' ? withPixHolderChecked(procedure, rawInput) : rawInput;
  const origin = new URL(BASE_URL).origin;
  const headers = { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', ...extraHeaders };

  if (kind === 'query') {
    return fetchIdempotent(
      `${BASE_URL}/api/trpc/${procedure}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`,
      { headers },
    );
  }

  const response = parse(
    await fetch(`${BASE_URL}/api/trpc/${procedure}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ json: input }),
    }),
  );

  return grantLegacyUnitScope(procedure, input, await response);
};

// v.32: as 7 unidades e os times padrão em TODAS as unidades do banco (idempotente; `bootstrap-creds.mjs` já deixa assim, mas
// as suítes que marcam uma unidade nova por SQL a deixam sem os times). Devolve o resultado de `standardTeams.create`.
export const ensureStandardTeams = async (adminCookie) => {
  const units = await trpcAs(adminCookie, 'mutation', 'revalle.units.createDefaults', undefined);

  if (units.status !== 200) {
    throw new Error(`Criar as 7 unidades falhou (${units.status}): ${units.text}`);
  }

  for (let attempt = 0; attempt < 30; attempt++) {
    const res = await trpcAs(adminCookie, 'mutation', 'revalle.units.standardTeams.create', undefined);
    const result = res.body?.result?.data?.json;

    if (res.status !== 200) {
      throw new Error(`Criar os times padrão falhou (${res.status}): ${res.text}`);
    }

    if (!result.busy) {
      if (result.failedUnits.length > 0) {
        throw new Error(`times padrão não criados em: ${result.failedUnits.join(', ')}`);
      }

      return result;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error('Criar os times padrão: a trava não soltou');
};

// O time padrão `teamName` da unidade (pela chave do RH): { organisationId, teamId, teamUrl }.
export const standardTeamOf = (hrUnitName, teamName) => {
  const row = db(
    `select t."organisationId" || '|' || t.id || '|' || t.url from "Team" t join "RevalleUnit" u on u."organisationId" = t."organisationId" where u."hrUnitName" = '${hrUnitName.replaceAll("'", "''")}' and t.name = '${teamName.replaceAll("'", "''")}' order by t.id limit 1`,
  );

  if (!row) {
    throw new Error(`time padrão ${teamName} ausente em ${hrUnitName} (rode ensureStandardTeams)`);
  }

  const [organisationId, teamId, teamUrl] = row.split('|');

  return { organisationId, teamId: Number(teamId), teamUrl };
};

// v.32: um time antigo (fora da lista dos padrão) numa unidade. O painel não cria mais time avulso: nasce pela rota do
// upstream, como dono da unidade (o admin que a criou).
export const createOldTeam = async (adminCookie, organisationId, teamName, teamUrl) => {
  const url = teamUrl ?? `antigo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const created = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId,
    teamName,
    teamUrl: url,
    inheritMembers: false,
  });

  if (created.status !== 200) {
    throw new Error(`time ${teamName} não criado (${created.status}): ${created.text}`);
  }

  return { teamId: Number(db(`select id from "Team" where url = '${url}'`)), teamUrl: url };
};

// v.26: Financeiro e Contabilidade só veem as notas das unidades escolhidas (`RevalleUnitScope`). As suítes anteriores
// marcam o perfil e esperam ver toda nota; para elas, marcar o perfil também dá a pessoa todas as unidades (só no teste).
// As suítes de unidade (`units-*`) chamam `disableLegacyUnitScope()` e montam o escopo elas mesmas.
let legacyUnitScope = true;

export const disableLegacyUnitScope = () => {
  legacyUnitScope = false;
};

const LEGACY_SCOPE_PROCEDURES = new Set(['revalle.finance.adminSetMember', 'revalle.accounting.adminSetMember']);

const grantLegacyUnitScope = (procedure, input, response) => {
  const granted = input?.member === true || input?.isMember === true;

  if (legacyUnitScope && granted && response.status === 200 && LEGACY_SCOPE_PROCEDURES.has(procedure)) {
    db(
      `insert into "RevalleUnitScope" ("userId", "organisationId") select ${Number(input.userId)}, "organisationId" from "RevalleUnit" on conflict do nothing`,
    );
  }

  return response;
};

// O bloco "Conta e centro de custo" de um arquivo do rascunho, como o editor põe (com o time do envelope na sessão).
// Página a partir de 1; posição e tamanho em % da página. Só onde há bloco, numa nota, a selagem escreve a conta e o centro.
export const ANNOTATION_BOX_RECT = { page: 1, positionX: 10, positionY: 40, width: 45, height: 6 };

export const setAnnotationBox = ({ cookie, envelopeId, envelopeItemId, rect = ANNOTATION_BOX_RECT }) =>
  trpcAs(
    cookie,
    'mutation',
    'revalle.invoice.annotationBox.set',
    { envelopeId, envelopeItemId, rect },
    { 'x-team-id': db(`select "teamId" from "Envelope" where id = '${envelopeId}'`) },
  );

// Envio de antes do bloco (a migração `20261117100000_revalle_annotation_box` marca): a selagem escreve a conta e o
// centro sozinha, acima da primeira assinatura de cada nota. Só para os testes que reproduzem um envio antigo.
export const markAutoAnnotation = (envelopeId) => {
  const updated = db(
    `update "RevalleInvoiceClassification" set "autoAnnotation" = true where "envelopeId" = '${envelopeId}'`,
  );

  if (updated !== 'UPDATE 1') {
    throw new Error(`envio ${envelopeId} sem linha da nota para marcar como antigo (${updated})`);
  }
};

// v.61: chave PIX de teste (um CNPJ válido) da forma de pagamento padrão dos testes.
export const TEST_PIX_KEY = '11222333000181';

// v.61: a forma de pagamento de TODAS as notas do rascunho, como a tela faz: a forma para todas (sem `envelopeItemId`) e,
// nota por nota, a chave PIX ou o vencimento (AAAA-MM-DD). Padrão: PIX com `TEST_PIX_KEY`. Devolve a resposta da primeira
// etapa que falhou ou a da última.
export const payInvoices = async ({
  cookie,
  envelopeId,
  payment = { method: 'PIX', pixKey: TEST_PIX_KEY },
  headers = {},
}) => {
  let last = await trpcAs(
    cookie,
    'mutation',
    'revalle.invoice.setPayment',
    { envelopeId, method: payment.method },
    headers,
  );

  if (!last.ok) {
    return last;
  }

  const notes = (last.body?.result?.data?.json?.documents ?? []).filter((doc) => doc.kind === 'NF');

  for (const note of notes) {
    const detail =
      payment.method === 'PIX' ? { pixKey: payment.pixKey ?? TEST_PIX_KEY } : { dueDate: payment.dueDate ?? null };

    last = await trpcAs(
      cookie,
      'mutation',
      'revalle.invoice.setPayment',
      { envelopeId, envelopeItemId: note.envelopeItemId, method: payment.method, ...detail },
      headers,
    );

    if (!last.ok) {
      return last;
    }
  }

  return last;
};

// Escolhe a conta contábil e o centro de custo de uma NF em rascunho, como a tela faz (duas rotas). NF só é enviada com
// os dois (Fase 7): todo teste que envia NF passa por aqui. `code` ou `costCenter` nulo pula a etapa (para testar o
// envio com só um dos dois). Devolve a resposta da primeira etapa que falhou ou, se todas passaram, a da última.
// v.61: e a forma de pagamento (`payInvoices`, padrão PIX); `payment` nulo pula (para testar o envio sem ela). A forma vai
// antes da conta: as notas de um envio só com documentos comuns não têm forma, e a rota recusa (o teste segue).
export const chooseInvoice = async ({
  cookie,
  envelopeId,
  code = '2.1.03',
  costCenter = '101',
  payment = { method: 'PIX', pixKey: TEST_PIX_KEY },
  headers = {},
}) => {
  let last;

  if (payment !== null) {
    await payInvoices({ cookie, envelopeId, payment, headers });
  }

  if (code !== null) {
    last = await trpcAs(cookie, 'mutation', 'revalle.invoice.setChoice', { envelopeId, choice: { code } }, headers);

    if (!last.ok) {
      return last;
    }
  }

  if (costCenter !== null) {
    last = await trpcAs(cookie, 'mutation', 'revalle.invoice.setCostCenter', { envelopeId, code: costCenter }, headers);
  }

  return last;
};

// Os dois e-mails de fluxo que saíram na Fase 7 (assunto antigo) e os jobs que os mandavam.
export const WORKFLOW_SUBJECT = /^Nota fiscal (assinada|aguardando aprovação do Financeiro): /;
const WORKFLOW_JOBS = ['send.revalle.invoice.accounting.email', 'send.revalle.finance.approval.email'];

// E-mails de fluxo de uma NF na caixa inteira (o assunto antigo leva o título único): têm de ser zero.
export const workflowMails = async (doc) =>
  ((await mailpitJson(`${MAILPIT}/search?query=${encodeURIComponent(`subject:"${doc.title}"`)}`)).messages ?? [])
    .filter((message) => WORKFLOW_SUBJECT.test(message.Subject))
    .map((message) => `${message.Subject} -> ${message.To.map((to) => to.Address)}`);

export const workflowJobs = (envelopeId) =>
  Number(
    db(
      `select count(*) from "BackgroundJob" where "jobId" in (${WORKFLOW_JOBS.map((job) => `'${job}'`).join(', ')}) and payload->>'envelopeId' = '${envelopeId}'`,
    ),
  );

// Imagem com as ferramentas do poppler (scripts/revalle/tests/poppler.Dockerfile). Construída uma vez, se faltar:
// antes cada chamada rodava `apk add` num alpine, o que falhava de vez em quando por rede ou disco.
const POPPLER_IMAGE = 'revsign-test-poppler:local';
let popplerImageReady = false;

const ensurePopplerImage = () => {
  if (popplerImageReady) {
    return;
  }

  try {
    execFileSync('docker', ['image', 'inspect', POPPLER_IMAGE], { stdio: 'ignore' });
  } catch {
    // Dockerfile pela entrada padrão: sem enviar a pasta de testes como contexto.
    execFileSync('docker', ['build', '-q', '-t', POPPLER_IMAGE, '-'], {
      input: readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'poppler.Dockerfile')),
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  }

  popplerImageReady = true;
};

// Roda ferramentas do poppler (pdftotext, pdfinfo, pdfimages...) num container com `dir` montado em /pdf.
export const poppler = (dir, script) => {
  ensurePopplerImage();

  return execFileSync('docker', ['run', '--rm', '-v', `${dir}:/pdf:ro`, POPPLER_IMAGE, 'sh', '-c', script], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
};

// Imagem do navegador (a mesma do `mobile-check`). O WSL não abre o Chromium.
export const PLAYWRIGHT_IMAGE = process.env.MOBILE_CHECK_IMAGE ?? 'mcr.microsoft.com/playwright:v1.56.1-noble';

export const hasPlaywrightImage = () =>
  spawnSync('docker', ['image', 'inspect', PLAYWRIGHT_IMAGE], { stdio: 'ignore' }).status === 0;

// Roda um script de `tests/browser/` na imagem do Playwright. `payload` (com as sessões) vai pelo ambiente, para não
// aparecer na linha de comando. `shotDir` (pasta já criada) recebe os prints. Devolve { status, stdout, stderr }.
// Assíncrono de propósito: um `spawnSync` longo trava o processo, o `fetch` não vê o app fechar a conexão ociosa e o
// próximo POST cai nesse socket morto ("other side closed").
// v.61: num git worktree, o node_modules é feito de links para o do checkout principal (caminhos absolutos). Montado só o
// worktree, o container não acha o Playwright; então o node_modules de verdade também é montado, no mesmo caminho.
const linkedNodeModulesMount = (repo) => {
  try {
    const real = path.dirname(realpathSync(path.join(repo, 'node_modules', 'playwright')));

    return real.startsWith(`${repo}${path.sep}`) ? [] : ['-v', `${real}:${real}:ro`];
  } catch {
    return [];
  }
};

export const runBrowserScript = ({ script, payload, shotDir, timeout = 300_000 }) =>
  new Promise((resolve, reject) => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const child = spawn(
      'docker',
      [
        'run',
        '--rm',
        '--network',
        'host',
        '--ipc',
        'host',
        '-u',
        `${process.getuid()}:${process.getgid()}`,
        '-e',
        'HOME=/tmp',
        '-e',
        'BROWSER_PAYLOAD',
        ...(shotDir ? ['-e', 'SHOT_DIR=/shots', '-v', `${path.resolve(shotDir)}:/shots`] : []),
        '-v',
        `${repo}:/repo:ro`,
        ...linkedNodeModulesMount(repo),
        '-w',
        '/repo',
        PLAYWRIGHT_IMAGE,
        'node',
        `scripts/revalle/tests/browser/${script}`,
      ],
      {
        env: { ...process.env, BROWSER_PAYLOAD: JSON.stringify(payload) },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout,
      },
    );
    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });

// dd/MM/yyyy HH:mm no fuso de Brasília (America/Bahia), como o carimbo, o certificado e o /verificar.
export const brasilia = (date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Bahia',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(date))
      .map((part) => [part.type, part.value]),
  );

  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
};

// PNG 60×20 com um traço, como data URL (um "desenho" pequeno de verdade, sem depender de arquivo).
export const drawingPng = () => {
  const width = 60;
  const height = 20;
  const rows = [];

  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 4, 0);

    for (let x = 0; x < width; x += 1) {
      const isInk = Math.abs(y - Math.round((x * (height - 1)) / (width - 1))) <= 1;

      row.writeUInt32BE(isInk ? 0x000000ff : 0x00000000, 1 + x * 4);
    }

    rows.push(row);
  }

  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    const body = Buffer.concat([Buffer.from(type), data]);

    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));

    return Buffer.concat([length, body, crc]);
  };

  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);

  return `data:image/png;base64,${png.toString('base64')}`;
};

// ---------------------------------------------------------------------------------------------------------------
// Guarda contra chamadas pagas ao Gemini (Fase 5). As suítes de nota fiscal e o aceite da Fase 5 criam NFs, e cada NF
// pede uma sugestão: com uma chave de verdade no app e o endereço do Google, isso custa dinheiro. Só seguem quando o
// app aponta para o servidor falso (compose.test.yml) ou quando não tem chave. A perna real opcional
// (REVALLE_TEST_GEMINI_API_KEY) passa pelo proxy do servidor falso, então também exige o compose.test.yml.
// ---------------------------------------------------------------------------------------------------------------

export const APP_CONTAINER = 'revsign-hml-documenso-1';
export const FAKE_GEMINI_BASE_URL = 'http://fake-gemini:8787/v1beta';

// Log do app até agora, stdout e stderr juntos. Para ler só o que veio depois de um ponto, guarde `.length` e use `slice`:
// `docker logs --since` compara com a data de cada linha, e um salto do relógio deixa linhas novas de fora.
export const appLogs = () =>
  execFileSync('sh', ['-c', `docker logs ${APP_CONTAINER} 2>&1`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// Variável de ambiente do container do app ('' quando não existe). Nunca imprima o valor de uma chave.
export const appContainerEnv = (name) =>
  execFileSync('docker', ['exec', APP_CONTAINER, 'sh', '-c', `printf %s "$${name}"`], { encoding: 'utf8' });

// Puro: a mensagem de parada, ou null quando pode seguir. Nunca inclui a chave.
// REVALLE_TEST_GEMINI_API_KEY não afrouxa esta guarda: a perna real passa pelo proxy do servidor falso.
export const paidGeminiGuardMessage = ({ apiKey, baseUrl }) => {
  if (!apiKey?.trim() || baseUrl?.trim() === FAKE_GEMINI_BASE_URL) {
    return null;
  }

  return [
    'Parado: o app tem GEMINI_API_KEY e não aponta para o servidor falso',
    `(NEXT_PRIVATE_REVALLE_GEMINI_BASE_URL = "${baseUrl?.trim() ?? ''}", esperado "${FAKE_GEMINI_BASE_URL}").`,
    'Estes testes criariam notas fiscais e chamariam o Gemini de verdade (pago).',
    'Suba a stack com compose.test.yml (servidor falso) ou sem a chave; para chamar o Gemini de propósito, defina',
    'REVALLE_TEST_GEMINI_API_KEY. Ver revalle/docs/testes.md.',
  ].join(' ');
};

// v.29: a conferência da nota consulta o CNPJ do emitente (BrasilAPI) ao classificar qualquer NF. Nos testes, só o
// servidor falso (a mesma imagem do fake-gemini) ou a consulta desligada.
export const FAKE_CNPJ_LOOKUP_URL = 'http://fake-gemini:8787/cnpj/v1';

// Puro: a mensagem de parada, ou null quando pode seguir.
export const realCnpjLookupGuardMessage = ({ lookup, url }) => {
  if (lookup?.trim().toLowerCase() === 'disabled' || url?.trim().replace(/\/+$/, '') === FAKE_CNPJ_LOOKUP_URL) {
    return null;
  }

  return [
    'Parado: a conferência da nota (v.29) consultaria a BrasilAPI de verdade',
    `(NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL = "${url?.trim() ?? ''}", esperado "${FAKE_CNPJ_LOOKUP_URL}";`,
    `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP = "${lookup?.trim() ?? ''}").`,
    'No compose.test.yml, ponha NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL apontando para o servidor falso (ou',
    'NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP=disabled). Ver revalle/docs/notas-fiscais.md ("Conferência da nota").',
  ].join(' ');
};

export const assertNoRealCnpjLookup = () => {
  const message = realCnpjLookupGuardMessage({
    lookup: appContainerEnv('NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP'),
    url: appContainerEnv('NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL'),
  });

  if (message) {
    throw new Error(message);
  }
};

// Chamada no topo de cada suíte que cria NFs: lança (e a suíte inteira para) antes de qualquer documento. v.29: também
// para se a conferência da nota consultaria a BrasilAPI de verdade.
export const assertNoPaidGeminiCalls = () => {
  const message = paidGeminiGuardMessage({
    apiKey: appContainerEnv('GEMINI_API_KEY'),
    baseUrl: appContainerEnv('NEXT_PRIVATE_REVALLE_GEMINI_BASE_URL'),
  });

  if (message) {
    throw new Error(message);
  }

  assertNoRealCnpjLookup();
};

// PDF mínimo (uma página A4, Helvetica, texto em WinAnsi) com as linhas dadas. Sem dependências.
// `before`: operadores desenhados antes do texto (ex.: uma faixa que aparece no pdftoppm, que não tem a Helvetica).
export const textPdfBuffer = (lines, { before = '' } = {}) => {
  const escapePdfText = (text) => text.replace(/[\\()]/g, (char) => `\\${char}`);
  const content = [
    before,
    ...lines.map((line, i) => `BT /F1 11 Tf 40 ${800 - i * 18} Td (${escapePdfText(line)}) Tj ET`),
  ]
    .filter(Boolean)
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];

  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xref = Buffer.byteLength(pdf, 'latin1');

  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
};

// DANFE fictício (é detectado como nota fiscal pelo texto). `variant` muda o arquivo (outra SHA-256, sem cache da
// sugestão). Devolve o caminho do arquivo, numa pasta temporária.
export const danfePdfFile = (variant) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'revsign-danfe-'));
  const file = path.join(dir, `danfe-${variant}.pdf`);

  writeFileSync(
    file,
    textPdfBuffer([
      'DANFE - Documento Auxiliar da Nota Fiscal Eletronica',
      'No 000.012.345   Serie 001',
      'Chave de Acesso',
      '2924 1012 3456 7800 0195 5500 1000 0123 4511 2345 6784',
      'Natureza da Operacao: Venda de mercadoria adquirida de terceiros',
      'Emitente: Distribuidora Ficticia de Ferragens Ltda   CNPJ 12.345.678/0001-95',
      `Referencia do teste: ${variant}`,
      'Valor Total da Nota: R$ 150,00',
    ]),
  );

  return file;
};

// Garante uma lista de contas contábeis com a conta padrão de `chooseInvoice` (2.1.03) ativa. Só importa (pela sessão
// de um admin) quando ela não está ativa: a importação substitui a lista dos outros testes, que importam a deles.
export const ensureInvoiceAccounts = async (adminCookie) => {
  if (
    db(`select coalesce((select active::text from "RevalleAccountingAccount" where code = '2.1.03'), 'f')`) === 'true'
  ) {
    return;
  }

  const csv = [
    'numero;nome;descricao;tipo',
    '2.1.03;Fornecedores;Compra de mercadorias e insumos a prazo;pagar',
    '3.1.01;Serviços de terceiros;Serviços tomados de pessoa jurídica;pagar',
  ].join('\n');
  const imported = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.adminImportAccounts', { csv });

  if (imported.status !== 200) {
    throw new Error(`importação da lista de contas: HTTP ${imported.status} ${imported.text}`);
  }
};

// Fase 9: roda de novo o backfill da migração `20261116100000_revalle_invoice_files` (o bloco entre as linhas
// `-- backfill:inicio` e `-- backfill:fim`) no banco da stack local, como a subida rodou. Idempotente.
const INVOICE_FILES_MIGRATION = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/prisma/migrations/20261116100000_revalle_invoice_files/migration.sql',
);

export const runInvoiceFilesBackfill = () => {
  const block = execFileSync('sed', ['-n', '/^-- backfill:inicio$/,/^-- backfill:fim$/p', INVOICE_FILES_MIGRATION], {
    encoding: 'utf8',
  });

  if (!block.includes('INSERT INTO "RevalleInvoiceFile"')) {
    throw new Error('bloco do backfill não achado na migração 20261116100000_revalle_invoice_files');
  }

  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'revsign-hml-database-1',
      'psql',
      '-U',
      'documenso',
      '-d',
      'documenso',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
    ],
    { input: block, encoding: 'utf8' },
  ).trim();
};

// Fase 9: força colunas "da nota" num teste, nas duas tabelas: `perNfSet` (SQL do SET) vale nas linhas NF do envio
// (`RevalleInvoiceFile`) e na linha do envio (`RevalleInvoiceClassification`, o espelho); `envelopeOnlySet` só na linha do
// envio (o que é do envio: `financeStatus`, versão). Só para os testes que forçam estado direto no banco. Uma chamada do
// psql só (uma transação): `now()` dá o mesmo instante nas duas tabelas.
export const forceInvoiceColumns = (envelopeId, perNfSet, envelopeOnlySet) =>
  db(
    [
      `update "RevalleInvoiceFile" set ${perNfSet} where "envelopeId" = '${envelopeId}' and kind = 'NF';`,
      `update "RevalleInvoiceClassification" set ${perNfSet}${envelopeOnlySet ? `, ${envelopeOnlySet}` : ''} where "envelopeId" = '${envelopeId}';`,
    ].join('\n'),
  );

const cnpjCheckDigit = (digits) => {
  let weight = digits.length - 7;
  let sum = 0;

  for (const digit of digits) {
    sum += digit * weight;
    weight = weight === 2 ? 9 : weight - 1;
  }

  const rest = sum % 11;

  return rest < 2 ? 0 : 11 - rest;
};

const randomDigits = (length) =>
  Array.from({ length }, () => Math.floor(Math.random() * 10))
    .join('')
    .replace(/^0/, '7');

// Fase 9: chave de acesso válida (UF 29, mês 10/2024, dígitos certos) e nova a cada chamada. `cnpj` (14 dígitos, válido)
// fixa o emitente; sem ele, um CNPJ novo. `model` '55' (NF-e) ou '57' (CT-e).
export const makeAccessKey = ({ cnpj, model = '55' } = {}) => {
  let issuer = cnpj;

  if (!issuer) {
    const base = `${randomDigits(8)}0001`;
    const first = [...base].map(Number);
    const d1 = cnpjCheckDigit(first);

    issuer = `${base}${d1}${cnpjCheckDigit([...first, d1])}`;
  }

  const first43 = `292410${issuer}${model}001${randomDigits(9)}1${randomDigits(8)}`;
  let sum = 0;
  let weight = 2;

  for (let index = 42; index >= 0; index -= 1) {
    sum += Number(first43[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }

  const rest = sum % 11;

  return `${first43}${rest < 2 ? 0 : 11 - rest}`;
};

// Fase 9: DANFE fictício em `{variant}.pdf` (o título do arquivo no envio), com a chave dada (ou uma nova), as marcas do
// servidor falso (`markers`: { conta: '2.1.03', fornecedor: 'Fornecedor_A', valor: '100.00' } → a linha
// `FAKEGEMINI:conta=2.1.03 fornecedor=Fornecedor_A valor=100.00`) e linhas a mais no fim. Devolve o caminho.
export const invoicePdfFile = ({ variant, accessKey = makeAccessKey(), markers = {}, extraLines = [] }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'revsign-nf-'));
  const file = path.join(dir, `${variant}.pdf`);
  const marks = Object.entries(markers).map(([field, value]) => `${field}=${value}`);
  const cnpj = accessKey.slice(6, 20);

  writeFileSync(
    file,
    textPdfBuffer([
      'DANFE - Documento Auxiliar da Nota Fiscal Eletronica',
      'No 000.012.345   Serie 001',
      'Chave de Acesso',
      accessKey.replace(/(\d{4})(?=\d)/g, '$1 '),
      'Natureza da Operacao: Venda de mercadoria adquirida de terceiros',
      `Emitente: Distribuidora Ficticia Ltda   CNPJ ${cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}`,
      `Referencia do teste: ${variant} ${accessKey.slice(-12)}`,
      ...(marks.length > 0 ? [`FAKEGEMINI:${marks.join(' ')}`] : []),
      'Valor Total da Nota: R$ 150,00',
      ...extraLines,
    ]),
  );

  return file;
};

// Fase 9 (Task 3): linha digitável de boleto bancário (47 dígitos, formatada como os bancos imprimem), calculada aqui de
// propósito sem o código do app, para conferir a leitura dele. `dueDate` 'AAAA-MM-DD' (fator a partir de 22/02/2025 = 1000;
// antes disso, dias desde 07/10/1997); `amountCents` 0 ou ausente = sem valor. O campo livre é novo a cada chamada.
export const digitableLine = ({ bank = '341', amountCents = 0, dueDate } = {}) => {
  const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
  const restart = day('2025-02-22');
  const factor = !dueDate
    ? 0
    : day(dueDate) >= restart
      ? 1000 + day(dueDate) - restart
      : day(dueDate) - day('1997-10-07');
  const factorValue = `${String(factor).padStart(4, '0')}${String(amountCents).padStart(10, '0')}`;
  const freeField = randomDigits(25);
  const head = `${bank}9`;
  const mod10 = (digits) => {
    let sum = 0;
    let weight = 2;

    for (let index = digits.length - 1; index >= 0; index -= 1) {
      const product = Number(digits[index]) * weight;

      sum += Math.floor(product / 10) + (product % 10);
      weight = weight === 2 ? 1 : 2;
    }

    return (10 - (sum % 10)) % 10;
  };
  const barcode = `${head}${factorValue}${freeField}`;
  let sum = 0;
  let weight = 2;

  for (let index = barcode.length - 1; index >= 0; index -= 1) {
    sum += Number(barcode[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }

  const rest = 11 - (sum % 11);
  const generalDv = rest === 0 || rest === 10 || rest === 11 ? 1 : rest;
  const field1 = `${head}${freeField.slice(0, 5)}`;
  const field2 = freeField.slice(5, 15);
  const field3 = freeField.slice(15, 25);
  const withDv = (field) => `${field}${mod10(field)}`;
  const dotted = (field, at) => `${field.slice(0, at)}.${field.slice(at)}`;

  return [
    dotted(withDv(field1), 5),
    dotted(withDv(field2), 5),
    dotted(withDv(field3), 5),
    String(generalDv),
    factorValue,
  ].join(' ');
};

const formatBrl = (cents) =>
  `${String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(cents % 100).padStart(2, '0')}`;

// Fase 9 (Task 3): as linhas de um boleto fictício (sem nada de nota fiscal), para `boletoPdfFile` ou para juntar a um
// DANFE (`invoicePdfFile({ extraLines })`). `line` é a linha digitável (padrão: `digitableLine` com o valor e o vencimento).
export const boletoLines = ({
  amountCents = 150000,
  dueDate,
  beneficiary = 'Distribuidora Ficticia Ltda',
  cnpj = '12345678000195',
  line = digitableLine({ amountCents, dueDate }),
} = {}) => [
  'Banco Itau S.A.   341-7',
  line,
  'Local de pagamento: Pagavel em qualquer banco ate o vencimento',
  `Beneficiário: ${beneficiary}   CNPJ ${cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}`,
  `Vencimento ${dueDate ? dueDate.split('-').reverse().join('/') : 'Contra apresentacao'}`,
  `Valor do Documento R$ ${formatBrl(amountCents)}`,
  `Nosso Número 109/${randomDigits(8)}-${randomDigits(1)}`,
  'Ficha de Compensação',
];

// Fase 9 (Task 3): boleto fictício em `{variant}.pdf` (o título do arquivo no envio): as linhas de `boletoLines`, uma
// referência única (outra SHA-256 a cada chamada) e as marcas do servidor falso (`markers`: { cnpj: '98765432000198' } →
// `FAKEGEMINI:cnpj=98765432000198`). Devolve o caminho.
export const boletoPdfFile = ({ variant, amountCents, dueDate, beneficiary, cnpj, markers = {} }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'revsign-boleto-'));
  const file = path.join(dir, `${variant}.pdf`);
  const marks = Object.entries(markers).map(([field, value]) => `${field}=${value}`);

  writeFileSync(
    file,
    textPdfBuffer([
      ...boletoLines({ amountCents, dueDate, beneficiary, cnpj }),
      `Referencia do teste: ${variant} ${randomDigits(10)}`,
      ...(marks.length > 0 ? [`FAKEGEMINI:${marks.join(' ')}`] : []),
    ]),
  );

  return file;
};
