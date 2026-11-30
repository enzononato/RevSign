// v.27, Task 1: visibilidade pelo papel no time (substitui a chave `ownOnly` da v.26).
//   - numa unidade com dois times, a pessoa U é Membro do time A e Gerente do time B;
//   - no A, U lista só o que enviou e o que recebeu para assinar; o documento do colega dá 404 na API v2 (por id) e no
//     download pela API, e some da lista da tela;
//   - no B, U lista o documento do colega (e abre pela API);
//   - o admin do sistema, mesmo só Membro do time A, vê tudo;
//   - os modelos do time A continuam visíveis para U;
//   - a marca `RevalleUserVisibility.ownOnly` da v.26 não decide mais nada.
//
// Montagem: o admin cria a organização e os dois times pelas rotas do upstream (`organisation.create`, `team.create`,
// sem herdar membros); a marca de unidade (`RevalleUnit`) é gravada por SQL; as contas entram pelos times com o papel de
// cada um pela rota do painel (`revalle.units.addMember`). Os tokens de API das contas comuns seguem o aceite da Fase 7
// (promoção a ADMIN e a gerente só na criação do token).
//
// Sessões: REVSIGN_ADMIN_* (admin). As contas do teste nascem pelo cadastro. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  api,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Papel-${RUN}-Senha1`;

const data = (res) => res.body?.result?.data?.json;

let adminCookie;
let person;
let colleague;
let boss;
const teams = {};
const docs = {};

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const createTeam = async (organisationId, label) => {
  const teamUrl = `papel-${label.toLowerCase()}-${RUN}`;

  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      teamName: `Time Papel ${label}`,
      teamUrl,
      inheritMembers: false,
    }),
  );

  return Number(db(`select id from "Team" where url = '${teamUrl}'`));
};

// Token de API exige papel de gerente no time e, no RevSign, conta ADMIN. Só para esta chamada a conta entra no grupo
// MANAGER da organização (o time o tem como ADMIN) e vira ADMIN; depois volta ao papel que tinha.
const tokenFor = async (account, teamId) => {
  const tempId = `rspapm_${account.id}_${teamId}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId}
     on conflict do nothing`,
  );

  try {
    const token = await ok(
      trpcAs(account.cookie, 'mutation', 'apiToken.create', {
        teamId,
        tokenName: `papel-${RUN}`,
        expirationDate: null,
      }),
    );

    return token.token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

const newEnvelope = async (label, { apiToken, recipientEmail, type = 'DOCUMENT' }) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: recipientEmail ?? `papel-${label}-${RUN}@revalle.com.br` }],
      title: `[TESTE] papel ${label} ${RUN}`,
      type,
      apiToken,
    }),
  );

  assert.equal(created.status, 200, created.text);

  return { id: created.id, itemId: created.envelope.envelopeItems[0].id };
};

const apiListIds = async (apiToken) => {
  const res = await api('GET', '/envelope?perPage=100', undefined, { apiToken });

  assert.equal(res.status, 200, res.text);

  return new Set(res.body.data.map((row) => row.id));
};

const apiGetStatus = async (apiToken, envelopeId) =>
  (await api('GET', `/envelope/${envelopeId}`, undefined, { apiToken })).status;

const apiDownloadStatus = (apiToken, itemId) =>
  fetchIdempotent(
    `${BASE_URL}/api/v2-beta/envelope/item/${itemId}/download?version=original`,
    { headers: { Authorization: `Bearer ${apiToken}` } },
    (res) => res.status,
  );

const screenIds = async (cookie, teamId) => {
  const res = await trpcAs(
    cookie,
    'query',
    'document.findDocumentsInternal',
    { perPage: 100, query: RUN },
    { 'x-team-id': String(teamId) },
  );

  assert.equal(res.status, 200, res.text);

  return new Set((data(res)?.data ?? []).map((row) => row.envelopeId));
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  adminCookie = await signIn(admin.email, admin.password);

  const name = `Unidade Papel ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);

  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE PAPEL ${RUN}')`);

  teams.A = await createTeam(organisationId, 'A');
  teams.B = await createTeam(organisationId, 'B');

  const account = (label) =>
    createConfirmedAccount({
      email: `papel-${label}-${RUN}@revalle.com.br`,
      name: `Papel ${label}`,
      password: PASSWORD,
    });

  person = await account('pessoa');
  colleague = await account('colega');
  boss = await account('chefe');

  const addMember = (account, choices) =>
    ok(
      trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
        organisationId,
        userId: account.id,
        teams: choices,
      }),
    );

  await addMember(person, [
    { teamId: teams.A, role: 'MEMBER' },
    { teamId: teams.B, role: 'MANAGER' },
  ]);
  await addMember(colleague, [
    { teamId: teams.A, role: 'MEMBER' },
    { teamId: teams.B, role: 'MEMBER' },
  ]);
  await addMember(boss, [{ teamId: teams.A, role: 'MEMBER' }]);

  person.tokenA = await tokenFor(person, teams.A);
  person.tokenB = await tokenFor(person, teams.B);
  colleague.tokenA = await tokenFor(colleague, teams.A);
  colleague.tokenB = await tokenFor(colleague, teams.B);
  boss.tokenA = await tokenFor(boss, teams.A);

  docs.mineA = await newEnvelope('meu-a', { apiToken: person.tokenA });
  docs.colleagueA = await newEnvelope('colega-a', { apiToken: colleague.tokenA });
  docs.toMeA = await newEnvelope('para-mim-a', { apiToken: colleague.tokenA, recipientEmail: person.email });
  docs.colleagueB = await newEnvelope('colega-b', { apiToken: colleague.tokenB });
  docs.templateA = await newEnvelope('modelo-a', { apiToken: colleague.tokenA, type: 'TEMPLATE' });
});

after(() => {
  if (person?.id) {
    db(`delete from "RevalleUserVisibility" where "userId" = ${person.id}`);
  }

  if (boss?.id) {
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${boss.id}`);
  }
});

sessionTest('Membro do time A: só o que enviou e o que recebeu; o do colega dá 404', async () => {
  const ids = await apiListIds(person.tokenA);

  assert.ok(ids.has(docs.mineA.id), 'o próprio documento sumiu');
  assert.ok(ids.has(docs.toMeA.id), 'o documento em que é destinatária sumiu');
  assert.ok(!ids.has(docs.colleagueA.id), 'o documento do colega apareceu na lista da API');

  assert.equal(await apiGetStatus(person.tokenA, docs.colleagueA.id), 404, 'abriu o documento do colega pela API');
  assert.equal(await apiGetStatus(person.tokenA, docs.toMeA.id), 200);
  assert.equal(await apiDownloadStatus(person.tokenA, docs.colleagueA.itemId), 404, 'baixou o documento do colega');
  assert.equal(await apiDownloadStatus(person.tokenA, docs.mineA.itemId), 200, 'não baixou o próprio documento');

  const screen = await screenIds(person.cookie, teams.A);

  assert.ok(screen.has(docs.mineA.id) && screen.has(docs.toMeA.id), 'faltou documento na lista da tela');
  assert.ok(!screen.has(docs.colleagueA.id), 'o documento do colega apareceu na lista da tela');
});

sessionTest('Gerente do time B: vê o documento do colega', async () => {
  assert.ok((await apiListIds(person.tokenB)).has(docs.colleagueB.id), 'o Gerente não listou o documento do colega');
  assert.equal(await apiGetStatus(person.tokenB, docs.colleagueB.id), 200);
  assert.equal(await apiDownloadStatus(person.tokenB, docs.colleagueB.itemId), 200);
  assert.ok((await screenIds(person.cookie, teams.B)).has(docs.colleagueB.id), 'faltou na lista da tela do time B');
});

sessionTest('o admin do sistema vê tudo, mesmo só Membro do time', async () => {
  // Antes: o chefe é só Membro do A e não vê o documento do colega.
  assert.ok(!(await apiListIds(boss.tokenA)).has(docs.colleagueA.id), 'o Membro viu o documento do colega');

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${boss.id}`);

  try {
    const ids = await apiListIds(boss.tokenA);

    assert.ok(ids.has(docs.colleagueA.id) && ids.has(docs.mineA.id), 'o admin do sistema foi limitado');
    assert.equal(await apiGetStatus(boss.tokenA, docs.colleagueA.id), 200);
    assert.equal(await apiDownloadStatus(boss.tokenA, docs.colleagueA.itemId), 200);
  } finally {
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${boss.id}`);
  }

  // O admin da tela (dono da unidade) também vê tudo.
  const screen = await screenIds(adminCookie, teams.A);

  assert.ok(screen.has(docs.colleagueA.id) && screen.has(docs.mineA.id), 'o admin foi limitado na lista da tela');
});

sessionTest('os modelos do time A continuam visíveis para o Membro', async () => {
  assert.ok((await apiListIds(person.tokenA)).has(docs.templateA.id), 'o modelo do time sumiu da lista');
  assert.equal(await apiGetStatus(person.tokenA, docs.templateA.id), 200, 'o modelo do time não abriu');
});

sessionTest('a marca ownOnly da v.26 não decide mais nada', async () => {
  db(
    `insert into "RevalleUserVisibility" ("userId", "ownOnly", "updatedAt") values (${person.id}, true, now())
       on conflict ("userId") do update set "ownOnly" = true, "updatedAt" = now()`,
  );

  try {
    assert.ok((await apiListIds(person.tokenB)).has(docs.colleagueB.id), 'a marca antiga limitou o Gerente');
  } finally {
    db(`delete from "RevalleUserVisibility" where "userId" = ${person.id}`);
  }
});
