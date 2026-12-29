// v.71: o link de assinatura de cada pessoa só chega a ela mesma e a quem manda no documento.
//
// 1. Toda leitura que devolve um documento ou um destinatário (tela, rotas antigas, listas, busca, caixa de entrada, API v1 e
//    v2, incorporação e as páginas), por papel: a resposta inteira é vasculhada atrás do token de cada pessoa. Quem enviou e o
//    Gerente ou Administrador do time recebem todos; quem recebeu, só o próprio; o colega, nenhum.
// 2. O que usa o link continua: reenviar, assinar pela lista, "Só gerar os links", copiar link. O e-mail do time fica no teste puro
//    (document-permission.test.ts): nos times das unidades o Membro não vê o que chega por ele.
//
// Tudo fictício. Sessões: REVSIGN_ADMIN_*. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  hasPlaywrightImage,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpcAs,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Links-${RUN}-Senha1`;
const SIGNER = `link-assinante-${RUN}@revalle.com.br`;
const TEAM_URL = `link-${RUN}`;

let adminCookie;
let organisationId;
let teamId;
const people = {};
const docs = {};

const data = (res) => res.body?.result?.data?.json;
const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const teamHeader = (person) => ({ 'x-team-id': String(person.teamId ?? teamId) });

const call = (person, kind, procedure, input) => trpcAs(person.cookie, kind, procedure, input, teamHeader(person));

const rest = async (person, method, path, body) => {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${person.token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  return { status: res.status, text: await res.text() };
};

const page = async (person, path) => {
  const res = await fetch(`${BASE_URL}${path}`, { headers: { Cookie: person.cookie ?? '' }, redirect: 'manual' });

  return { status: res.status, text: await res.text() };
};

const sessionTest = (name, fn) =>
  test(name, { timeout: 900_000 }, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

/** Token de API da pessoa no time (só o admin cria: a pessoa é promovida por instantes, como nas outras suítes). */
const tokenFor = async (account) => {
  const tempId = `rslink_${account.id}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId} on conflict do nothing`,
  );

  try {
    return (
      await ok(
        trpcAs(account.cookie, 'mutation', 'apiToken.create', {
          teamId,
          tokenName: `link-${RUN}`,
          expirationDate: null,
        }),
      )
    ).token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

const addToTeam = async (person, role) => {
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
      organisationId,
      userId: person.id,
      teams: [{ teamId, role: role === 'ADMIN' ? 'MANAGER' : role }],
    }),
  );

  // O painel só dá Membro e Gerente numa unidade: o Administrador do time entra no grupo certo por SQL.
  if (role === 'ADMIN') {
    db(
      `update "OrganisationGroupMember" gm set "groupId" = tga."organisationGroupId"
         from "TeamGroup" tgm, "TeamGroup" tga, "OrganisationMember" m, "OrganisationGroup" g
         where tgm."teamId" = ${teamId} and tgm."teamRole" = 'MANAGER' and tga."teamId" = ${teamId} and tga."teamRole" = 'ADMIN'
           and g.id = tga."organisationGroupId" and g.type = 'INTERNAL_TEAM'
           and gm."groupId" = tgm."organisationGroupId" and gm."organisationMemberId" = m.id and m."userId" = ${person.id}`,
    );
  }
};

const createPerson = (key) =>
  createConfirmedAccount({
    email: `link-${key}-${RUN}@revalle.com.br`,
    name: `Links ${key}`,
    password: PASSWORD,
  });

const personalTeamOf = (person) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o."ownerUserId" = ${person.id} order by t.id limit 1`,
    ),
  );

let counter = 0;

/** Documento do `dono` no time: o colega Membro, quem é de fora do time e o assinante fictício. */
const newDoc = async ({ status = 'PENDING', owner = people.dono, recipients } = {}) => {
  counter += 1;

  const { id, envelope, ...created } = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: `[TESTE] link ${counter} ${RUN}`,
      apiToken: owner.token,
      recipients: recipients ?? [{ email: people.membro.email }, { email: people.fora.email }, { email: SIGNER }],
    }),
  );

  assert.equal(created.status, 200, created.text);

  if (status !== 'DRAFT') {
    await distribute(id, { apiToken: owner.token });
  }

  const rows = db(
    `select id || '|' || lower(email) || '|' || token from "Recipient" where "envelopeId" = '${id}' order by id`,
  )
    .split('\n')
    .map((row) => {
      const [recipientId, email, token] = row.split('|');

      return { id: Number(recipientId), email, token };
    });

  return {
    id,
    title: envelope.title ?? `[TESTE] link ${counter} ${RUN}`,
    number: Number(envelope.secondaryId.split('_')[1]),
    recipients: rows,
    signer: rows.find((row) => row.email === SIGNER) ?? rows.at(-1),
  };
};

/** De quem são os links que vieram na resposta. */
const linksIn = (text, doc) => doc.recipients.filter(({ token }) => text.includes(token)).map(({ email }) => email);

/** [nome, precisa de token de API, chamada]. Toda leitura que devolve documento ou destinatário. */
const READ_ROUTES = [
  ['envelope.get', (p, d) => call(p, 'query', 'envelope.get', { envelopeId: d.id })],
  ['envelope.getMany', (p, d) => call(p, 'mutation', 'envelope.getMany', { ids: { type: 'envelopeId', ids: [d.id] } })],
  ['envelope.find', (p) => call(p, 'query', 'envelope.find', { perPage: 100 })],
  ['envelope.editor.get', (p, d) => call(p, 'query', 'envelope.editor.get', { envelopeId: d.id })],
  ['envelope.recipient.get', (p, d) => call(p, 'query', 'envelope.recipient.get', { recipientId: d.signer.id })],
  ['envelope.auditLog.find', (p, d) => call(p, 'query', 'envelope.auditLog.find', { envelopeId: d.id })],
  ['document.get', (p, d) => call(p, 'query', 'document.get', { documentId: d.number })],
  ['document.getMany', (p, d) => call(p, 'mutation', 'document.getMany', { documentIds: [d.number] })],
  ['document.find', (p) => call(p, 'query', 'document.find', { perPage: 100 })],
  ['document.findDocumentsInternal', (p) => call(p, 'query', 'document.findDocumentsInternal', { perPage: 100 })],
  ['document.search', (p, d) => call(p, 'query', 'document.search', { query: d.title })],
  ['document.inbox.find', (p) => call(p, 'query', 'document.inbox.find', { perPage: 100 })],
  [
    'recipient.getDocumentRecipient',
    (p, d) => call(p, 'query', 'recipient.getDocumentRecipient', { recipientId: d.signer.id }),
  ],
  ['página do documento', (p, d) => page(p, `/t/${TEAM_URL}/documents/${d.id}`)],
  ['página do histórico', (p, d) => page(p, `/t/${TEAM_URL}/documents/${d.id}/logs`)],
  ['página de edição', (p, d) => page(p, `/t/${TEAM_URL}/documents/${d.id}/edit`)],
  ['página de edição antiga', (p, d) => page(p, `/t/${TEAM_URL}/documents/${d.id}/legacy_editor`)],
];

const presign = async (person, scope) =>
  JSON.parse((await rest(person, 'POST', '/api/v2/embedding/create-presign-token', { scope })).text).token ?? '';

/** O mesmo pela API da pessoa e pela incorporação (o token dela no time). */
const API_ROUTES = [
  ['v2 GET /envelope/{id}', (p, d) => rest(p, 'GET', `/api/v2/envelope/${d.id}`)],
  ['v2 GET /envelope', (p) => rest(p, 'GET', '/api/v2/envelope?perPage=100')],
  [
    'v2 POST /envelope/get-many',
    (p, d) => rest(p, 'POST', '/api/v2/envelope/get-many', { ids: { type: 'envelopeId', ids: [d.id] } }),
  ],
  ['v2 GET /envelope/recipient/{id}', (p, d) => rest(p, 'GET', `/api/v2/envelope/recipient/${d.signer.id}`)],
  ['v2 GET /document/{id}', (p, d) => rest(p, 'GET', `/api/v2/document/${d.number}`)],
  ['v2 GET /document', (p) => rest(p, 'GET', '/api/v2/document?perPage=100')],
  ['v2 POST /document/get-many', (p, d) => rest(p, 'POST', '/api/v2/document/get-many', { documentIds: [d.number] })],
  ['v2 GET /document/recipient/{id}', (p, d) => rest(p, 'GET', `/api/v2/document/recipient/${d.signer.id}`)],
  ['v1 GET /documents/{id}', (p, d) => rest(p, 'GET', `/api/v1/documents/${d.number}`)],
  ['v1 GET /documents', (p) => rest(p, 'GET', '/api/v1/documents?perPage=100')],
  [
    'incorporação v2',
    async (p, d) =>
      page({}, `/embed/v2/authoring/envelope/edit/${d.id}?token=${await presign(p, `envelopeId:${d.id}`)}`),
  ],
  [
    'incorporação v1',
    async (p, d) =>
      page({}, `/embed/v1/authoring/document/edit/${d.number}?token=${await presign(p, `documentId:${d.number}`)}`),
  ],
];

// Estas não levam link de ninguém (nem a quem manda), ou só o da própria pessoa: não entram na conferência do "continua".
const NEVER_ALL = new Set([
  'envelope.auditLog.find',
  'document.search',
  'document.inbox.find',
  'página do documento',
  'página do histórico',
  'página de edição',
  'v1 GET /documents',
]);

beforeEach(() => {
  if (adminCookie) {
    db('delete from "RateLimit"');
  }
});

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  assertNoPaidGeminiCalls();
  db('delete from "RateLimit"');
  adminCookie = await signIn(admin.email, admin.password);

  const name = `Unidade Links ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));
  organisationId = db(`select id from "Organisation" where name = '${name}'`);
  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE LINKS ${RUN}')`);
  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      teamName: 'Time Links',
      teamUrl: TEAM_URL,
      inheritMembers: false,
    }),
  );
  teamId = Number(db(`select id from "Team" where url = '${TEAM_URL}'`));

  for (const [key, role] of [
    ['dono', 'MEMBER'],
    ['membro', 'MEMBER'],
    ['colega', 'MEMBER'],
    ['gerente', 'MANAGER'],
    ['admintime', 'ADMIN'],
    ['fora', null],
  ]) {
    people[key] = await createPerson(key);

    if (role) {
      await addToTeam(people[key], role);
      people[key].token = await tokenFor(people[key]);
    } else {
      people[key].teamId = personalTeamOf(people[key]);
    }
  }

  docs.pending = await newDoc();
  docs.draft = await newDoc({ status: 'DRAFT' });
});

const describeFailures = (failures, total) => `${failures.length} de ${total} com problema:\n${failures.join('\n')}`;

sessionTest('1. Quem recebeu ou só vê não recebe o link dos outros, em nenhuma leitura', async () => {
  const failures = [];
  let total = 0;

  for (const [status, doc] of Object.entries(docs)) {
    for (const who of ['membro', 'colega', 'fora']) {
      const person = people[who];
      const routes = person.token ? [...READ_ROUTES, ...API_ROUTES] : READ_ROUTES;

      for (const [route, run] of routes) {
        const res = await run(person, doc);
        const others = linksIn(res.text, doc).filter((email) => email !== person.email.toLowerCase());

        total += 1;

        // As páginas do histórico e da edição antiga já respondiam 500 a quem não alcança o documento (não é desta versão).
        if (res.status >= 500 && !route.startsWith('página')) {
          failures.push(`${route} | ${status} | ${who} | HTTP ${res.status}`);
        }

        if (others.length > 0) {
          failures.push(`${route} | ${status} | ${who} | HTTP ${res.status} | trouxe o link de ${others.length}`);
        }
      }
    }
  }

  assert.equal(failures.length, 0, describeFailures(failures, total));
});

sessionTest('2. Quem enviou e o Gerente ou Administrador do time continuam recebendo todos', async () => {
  const doc = docs.pending;
  const failures = [];
  let total = 0;

  for (const who of ['dono', 'gerente', 'admintime']) {
    for (const [route, run] of [...READ_ROUTES, ...API_ROUTES]) {
      if (NEVER_ALL.has(route)) {
        continue;
      }

      const res = await run(people[who], doc);
      const found = linksIn(res.text, doc).length;
      const want = /recipient/i.test(route) ? 1 : 3;

      total += 1;

      // As telas de edição de um documento enviado podem levar para a página dele.
      if (found !== want && !(route.startsWith('página') && res.status >= 300 && res.status < 400)) {
        failures.push(`${route} | ${who} | HTTP ${res.status} | ${found} links (esperado ${want})`);
      }
    }
  }

  assert.equal(failures.length, 0, describeFailures(failures, total));
});

sessionTest(
  '3. A própria pessoa continua recebendo o link dela, mesmo com o e-mail em maiúsculas no documento',
  async () => {
    const mine = people.membro.email.toLowerCase();
    const upper = await newDoc({ recipients: [{ email: people.membro.email }, { email: SIGNER }] });

    db(`update "Recipient" set email = upper(email) where "envelopeId" = '${upper.id}' and lower(email) = '${mine}'`);

    for (const doc of [docs.pending, upper]) {
      for (const procedure of ['envelope.get', 'envelope.getMany', 'document.findDocumentsInternal', 'document.get']) {
        const run = READ_ROUTES.find(([route]) => route === procedure)[1];
        const res = await run(people.membro, doc);

        assert.equal(res.status, 200, `${procedure}: ${res.text.slice(0, 300)}`);
        assert.deepEqual(linksIn(res.text, doc), [mine], procedure);
      }
    }

    const inbox = await call(people.fora, 'query', 'document.inbox.find', { perPage: 100 });

    assert.deepEqual(linksIn(inbox.text, docs.pending), [people.fora.email.toLowerCase()]);
  },
);

sessionTest('4. O que usa o link continua: "Só gerar os links", reenviar, e a lista do Admin sem links', async () => {
  // "Só gerar os links": a resposta de quem envia traz os links, e eles abrem.
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: `[TESTE] link só gerar ${RUN}`,
      apiToken: people.dono.token,
      meta: { distributionMethod: 'NONE' },
      recipients: [{ email: people.membro.email }, { email: `link-externo-${RUN}@externo.test` }],
    }),
  );
  const sent = JSON.parse(
    (await rest(people.dono, 'POST', '/api/v2/envelope/distribute', { envelopeId: created.id })).text,
  );

  assert.equal(sent.recipients.length, 2);

  for (const recipient of sent.recipients) {
    assert.ok(recipient.token && recipient.signingUrl.endsWith(recipient.token), 'link de cada um para quem envia');
  }

  assert.equal((await page({}, `/sign/${sent.recipients[1].token}`)).status, 200);

  // Reenviar: quem enviou e o gerente.
  for (const who of ['dono', 'gerente']) {
    const res = await call(people[who], 'mutation', 'envelope.redistribute', {
      envelopeId: docs.pending.id,
      recipients: [docs.pending.signer.id],
    });

    assert.equal(res.status, 200, `${who}: ${res.text}`);
  }

  // Admin → Documentos: a lista não leva link nenhum.
  const list = await trpcAs(adminCookie, 'query', 'admin.document.find', { query: docs.pending.title, perPage: 20 });

  assert.equal(list.status, 200, list.text);
  assert.ok(list.text.includes(docs.pending.id), 'o documento está na lista');
  assert.deepEqual(linksIn(list.text, docs.pending), []);
});

sessionTest('5. Na tela, a 1280 e 390 px: copiar link e "Links de assinatura"', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('imagem do Playwright não está nesta máquina');

    return;
  }

  const browser = await runBrowserScript({
    script: 'signing-links.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl: TEAM_URL,
      run: RUN,
      envelopeId: docs.pending.id,
      title: docs.pending.title,
      cookies: { owner: people.dono.cookie, member: people.membro.cookie, manager: people.gerente.cookie },
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
