// v.27, Task 2: o espaço pessoal fica escondido e travado (ver docs/superpowers/specs/2026-11-30-unidade-do-colaborador-design.md,
// "Espaço pessoal escondido e travado").
//   - criar pelo espaço pessoal é recusado com 400 `PERSONAL_SPACE_LOCKED` e o texto exato: API v2 (token do time
//     pessoal), API v1 e tRPC pela sessão (pasta);
//   - enviar pelo pessoal um rascunho antigo (de antes da v.27) é recusado do mesmo jeito, e o rascunho fica DRAFT;
//   - abrir `/t/<pessoal>/documents` leva ao time da unidade principal (documento que já está na unidade: o mesmo
//     caminho; que ainda está no pessoal: a lista); sem unidade, à tela "Suas unidades"; o admin do sistema continua
//     abrindo o próprio pessoal;
//   - a Caixa de entrada continua listando o que a pessoa recebeu para assinar.
//
// Contas: uma nova pelo cadastro (só o espaço pessoal, sem unidade), REVSIGN_USER_* (dono do REVSIGN_API_TOKEN, do time
// "Envios" da unidade de teste, ver bootstrap-creds) e REVSIGN_ADMIN_*. Para o redirecionamento não depender da tela
// "Suas unidades" (outra tarefa), a escolha de unidade de REVSIGN_USER é gravada por SQL como confirmada (e apagada no
// fim, se não existia). O token do time pessoal da conta nova segue o padrão das outras suítes: promoção a ADMIN só na
// criação do token. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const USER_TOKEN = process.env.REVSIGN_API_TOKEN;

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Pessoal-${RUN}-Senha1`;
const LOCKED_CODE = 'PERSONAL_SPACE_LOCKED';
const LOCKED_MESSAGE = 'O espaço pessoal foi desativado. Use o time da sua unidade.';

const data = (res) => res.body?.result?.data?.json;

// Primeiro time da organização pessoal da conta (o "pessoal").
const personalTeamOf = (userId) => {
  const row = db(
    `select t.id || '|' || t.url from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${Number(userId)} order by t.id limit 1`,
  );
  const [id, url] = row.split('|');

  return { id: Number(id), url };
};

const teamOfEnvelope = (envelopeId) => {
  const [id, url, organisationId] = db(
    `select t.id || '|' || t.url || '|' || t."organisationId" from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${envelopeId}'`,
  ).split('|');

  return { id: Number(id), url, organisationId };
};

// Pedido de página pela sessão, sem seguir o redirecionamento.
const page = async (cookie, pathname) => {
  const res = await fetch(`${BASE_URL}${pathname}`, { headers: { Cookie: cookie }, redirect: 'manual' });

  await res.arrayBuffer();

  return { status: res.status, location: res.headers.get('location') };
};

const locationPath = (location) => (location ? new URL(location, BASE_URL).pathname : null);

const lockedRefusal = (res, what) => {
  assert.equal(res.status, 400, `${what}: ${res.text}`);
  assert.ok(res.text.includes(LOCKED_MESSAGE), `${what} sem o texto exato: ${res.text}`);
};

const fx = {};
let insertedChoice = false;

const ready = () => Boolean(user.email && user.password && admin.email && admin.password && USER_TOKEN);

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!ready()) {
      t.skip('REVSIGN_USER_*, REVSIGN_ADMIN_* e REVSIGN_API_TOKEN são necessários');

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!ready()) {
    return;
  }

  fx.userCookie = await signIn(user.email, user.password);
  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.userId = Number(db(`select id from "User" where email = '${user.email}'`));
  fx.adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  fx.userPersonal = personalTeamOf(fx.userId);

  // Conta nova: só o espaço pessoal, nenhuma unidade.
  const fresh = await createConfirmedAccount({
    email: `pessoal-${RUN}@revalle.com.br`,
    name: 'Teste Pessoal Travado',
    password: PASSWORD,
  });

  fx.fresh = { ...fresh, personal: personalTeamOf(fresh.id) };

  // Token do time pessoal da conta nova (só ADMIN cria token: promoção só durante a criação).
  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${fresh.id}`);

  try {
    const token = await trpcAs(fresh.cookie, 'mutation', 'apiToken.create', {
      teamId: fx.fresh.personal.id,
      tokenName: `pessoal-${RUN}`,
      expirationDate: null,
    });

    assert.equal(token.status, 200, token.text);
    fx.fresh.token = data(token).token;
  } finally {
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${fresh.id}`);
  }

  // Dois rascunhos de REVSIGN_USER no time da unidade: um fica lá, o outro volta ao pessoal por SQL (rascunho de antes
  // da v.27, que o "Organizar pelo RH" ainda não levou).
  const draft = async (label) => {
    const created = await retryCreateOnStaleSocket(() =>
      createEnvelope({
        recipients: [{ email: `pessoal-${label}-${RUN}@revalle.com.br` }],
        title: `[TESTE] pessoal ${label} ${RUN}`,
        apiToken: USER_TOKEN,
      }),
    );

    assert.equal(created.status, 200, created.text);

    return created.id;
  };

  fx.inUnit = await draft('na-unidade');
  fx.unitTeam = teamOfEnvelope(fx.inUnit);
  fx.leftBehind = await draft('no-pessoal');
  db(`update "Envelope" set "teamId" = ${fx.userPersonal.id} where id = '${fx.leftBehind}'`);

  // Unidade principal de REVSIGN_USER = a unidade do time "Envios", já confirmada (a tela é de outra tarefa).
  if (Number(db(`select count(*) from "RevalleUnitChoice" where "userId" = ${fx.userId}`)) === 0) {
    db(
      `insert into "RevalleUnitChoice" ("userId", "primaryOrganisationId", source, "confirmedAt", "updatedAt") values (${fx.userId}, '${fx.unitTeam.organisationId}', 'ADMIN', now(), now())`,
    );
    insertedChoice = true;
  }
});

after(() => {
  if (insertedChoice) {
    db(`delete from "RevalleUnitChoice" where "userId" = ${fx.userId}`);
  }
});

sessionTest('API v2: criar com o token do time pessoal dá 400 PERSONAL_SPACE_LOCKED', async () => {
  const created = await createEnvelope({
    recipients: [{ email: `pessoal-v2-${RUN}@revalle.com.br` }],
    title: `[TESTE] pessoal v2 ${RUN}`,
    apiToken: fx.fresh.token,
  });

  lockedRefusal(created, 'API v2 /envelope/create');
  assert.ok(created.text.includes(LOCKED_CODE), created.text);
  assert.equal(
    Number(db(`select count(*) from "Envelope" where "teamId" = ${fx.fresh.personal.id}`)),
    0,
    'nasceu documento no pessoal',
  );

  const folder = await api('POST', '/folder/create', { name: `Pasta ${RUN}` }, { apiToken: fx.fresh.token });

  lockedRefusal(folder, 'API v2 /folder/create');
});

sessionTest('API v1: criar documento com o token do time pessoal dá 400 com o texto exato', async () => {
  const v1 = (route, body) =>
    fetch(`${BASE_URL}/api/v1${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fx.fresh.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (res) => ({ status: res.status, text: await res.text() }));

  lockedRefusal(
    await v1('/documents', {
      title: `[TESTE] pessoal v1 ${RUN}`,
      recipients: [{ name: 'Teste', email: `pessoal-v1-${RUN}@revalle.com.br`, role: 'SIGNER' }],
      meta: {},
    }),
    'API v1 /documents',
  );
});

sessionTest('tRPC pela sessão: criar pasta e enviar pelo pessoal dão 400; o rascunho antigo fica DRAFT', async () => {
  const header = { 'x-team-id': String(fx.fresh.personal.id) };
  const folder = await trpcAs(
    fx.fresh.cookie,
    'mutation',
    'folder.createFolder',
    { name: `Pasta ${RUN}`, type: 'DOCUMENT' },
    header,
  );

  lockedRefusal(folder, 'folder.createFolder');
  assert.ok(folder.text.includes(LOCKED_CODE), folder.text);

  const sent = await trpcAs(
    fx.userCookie,
    'mutation',
    'envelope.distribute',
    { envelopeId: fx.leftBehind },
    { 'x-team-id': String(fx.userPersonal.id) },
  );

  lockedRefusal(sent, 'envelope.distribute');
  assert.equal(db(`select status from "Envelope" where id = '${fx.leftBehind}'`), 'DRAFT');

  // O admin também não cria pelo pessoal (só o time "Contratos para colaboradores" fica de fora).
  const adminPersonal = personalTeamOf(fx.adminId);
  const adminFolder = await trpcAs(
    fx.adminCookie,
    'mutation',
    'folder.createFolder',
    { name: `Pasta admin ${RUN}`, type: 'DOCUMENT' },
    { 'x-team-id': String(adminPersonal.id) },
  );

  lockedRefusal(adminFolder, 'folder.createFolder (admin)');
});

sessionTest('endereço do pessoal leva ao time da unidade principal; sem unidade, a "Suas unidades"', async () => {
  const personal = `/t/${fx.userPersonal.url}`;
  const list = await page(fx.userCookie, `${personal}/documents?status=DRAFT`);

  assert.ok([301, 302, 303, 307].includes(list.status), `lista: ${list.status}`);
  assert.equal(locationPath(list.location), `/t/${fx.unitTeam.url}/documents`);
  assert.ok(list.location.includes('status=DRAFT'), list.location);

  // Documento que já está no time da unidade: o mesmo caminho lá.
  const moved = await page(fx.userCookie, `${personal}/documents/${fx.inUnit}`);

  assert.equal(locationPath(moved.location), `/t/${fx.unitTeam.url}/documents/${fx.inUnit}`);

  // Documento que ainda está no pessoal: a lista da unidade, nunca uma página de erro.
  const left = await page(fx.userCookie, `${personal}/documents/${fx.leftBehind}`);

  assert.equal(locationPath(left.location), `/t/${fx.unitTeam.url}/documents`);

  // Configurações do pessoal: a lista de documentos.
  const settings = await page(fx.userCookie, `${personal}/settings/general`);

  assert.equal(locationPath(settings.location), `/t/${fx.unitTeam.url}/documents`);

  // Sem unidade nenhuma: a tela "Suas unidades".
  const fresh = await page(fx.fresh.cookie, `/t/${fx.fresh.personal.url}/documents`);

  assert.equal(locationPath(fresh.location), '/suas-unidades');

  // O admin do sistema continua abrindo o próprio pessoal.
  const adminPersonal = personalTeamOf(fx.adminId);
  const asAdmin = await page(fx.adminCookie, `/t/${adminPersonal.url}/documents`);

  assert.equal(asAdmin.status, 200, `admin: ${asAdmin.status} ${asAdmin.location}`);
});

sessionTest('a Caixa de entrada continua listando o que a pessoa recebeu para assinar', async () => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: fx.fresh.email, name: 'Teste Pessoal Travado' }],
      title: `[TESTE] pessoal caixa ${RUN}`,
      apiToken: USER_TOKEN,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const sent = await api('POST', '/envelope/distribute', { envelopeId: created.id }, { apiToken: USER_TOKEN });

  assert.equal(sent.status, 200, sent.text);

  const inbox = await page(fx.fresh.cookie, '/inbox');

  assert.equal(inbox.status, 200, `inbox: ${inbox.status} ${inbox.location}`);

  const found = await trpcAs(fx.fresh.cookie, 'query', 'document.inbox.find', { perPage: 50, query: RUN });

  assert.equal(found.status, 200, found.text);
  assert.ok(
    (data(found)?.data ?? []).some((row) => row.envelopeId === created.id),
    'o documento recebido sumiu da Caixa de entrada',
  );
});
