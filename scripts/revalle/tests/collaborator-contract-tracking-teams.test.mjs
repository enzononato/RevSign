// v.40: times que acompanham um contrato para colaboradores. Roda contra a stack local.
//   - o admin escolhe os times padrão na página do contrato; rascunho e time fora da lista central são recusados; quem
//     não é admin não escolhe (403);
//   - quem está no Departamento Pessoal de uma unidade vê "Contratos" no menu e, na lista, só o contrato liberado (nem o
//     outro enviado, nem o rascunho); abre a página, a tabela, baixa a situação e pausa/retoma; não abre o outro
//     contrato (403 e a página volta para a lista); não vê a lista de times para escolher;
//   - quem está em outro time (Financeiro) continua sem acesso (403, sem o item no menu), mesmo sendo admin da
//     organização da unidade (o grupo da organização dá acesso aos times, mas não faz a pessoa parte deles);
//   - desmarcar o time tira o acesso na hora.
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime senha nem token.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { BASE_URL, createConfirmedAccount, db, fetchIdempotent, signIn, trpcAs } from './helpers.mjs';

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `Acompanha-${RUN}-Senha1`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const fx = {};
const data = (res) => res.body?.result?.data?.json;
const page = (kind, procedure, input, cookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!fx.adminCookie) {
      t.skip('credenciais de sessão não informadas (REVSIGN_ADMIN_*)');

      return;
    }

    await fn(t);
  });

const insertContract = (id, title, status) =>
  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, "createdById", "updatedAt") values ('${id}', '${title}', '${status}', ${fx.adminId}, now())`,
  );

const standardTeamId = (name) => db(`select id from "RevalleStandardTeam" where name = '${name}'`);
const unitTeamId = (orgId, name) =>
  Number(db(`select id from "Team" where "organisationId" = '${orgId}' and name = '${name}'`));

const putInUnitTeam = async (userId, orgId, teamName) => {
  const res = await trpcAs(fx.adminCookie, 'mutation', 'revalle.people.save', {
    userId,
    primaryOrganisationId: orgId,
    units: [{ organisationId: orgId, teams: [{ teamId: unitTeamId(orgId, teamName) }] }],
    isFinanceMember: false,
    isAccountingMember: false,
    scopeOrganisationIds: [],
  });

  assert.equal(res.status, 200, res.text);
};

const getPage = (path, cookie) =>
  fetchIdempotent(`${BASE_URL}${path}`, { headers: { Cookie: cookie }, redirect: 'manual' }, async (res) => ({
    status: res.status,
    location: res.headers.get('location'),
    html: await res.text(),
  }));

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where email = '${admin.email}'`));

  fx.dpId = standardTeamId('Departamento Pessoal');
  fx.financeId = standardTeamId('Financeiro');
  assert.ok(fx.dpId && fx.financeId, 'times padrão criados (bootstrap-creds.mjs)');

  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );

  fx.tracked = `cc-acomp-${RUN}`;
  fx.other = `cc-outro-${RUN}`;
  fx.draft = `cc-rasc-${RUN}`;
  insertContract(fx.tracked, `[TESTE] acompanhado ${RUN}`, 'SENDING');
  insertContract(fx.other, `[TESTE] outro ${RUN}`, 'SENDING');
  insertContract(fx.draft, `[TESTE] rascunho ${RUN}`, 'DRAFT');

  const dp = await createConfirmedAccount({ email: `acomp-dp-${RUN}@revalle.com.br`, name: 'Pessoa do DP', password });
  const fin = await createConfirmedAccount({
    email: `acomp-fin-${RUN}@revalle.com.br`,
    name: 'Pessoa do Fin',
    password,
  });

  await putInUnitTeam(dp.id, juazeiro, 'Departamento Pessoal');
  await putInUnitTeam(fin.id, juazeiro, 'Financeiro');
  fx.dpCookie = dp.cookie;
  fx.finCookie = fin.cookie;
  fx.finId = fin.id;
  fx.juazeiro = juazeiro;
  fx.accounts = [dp.id, fin.id];
});

after(() => {
  if (fx.tracked) {
    db(`delete from "RevalleCollaboratorContract" where id in ('${fx.tracked}', '${fx.other}', '${fx.draft}')`);
  }

  // As contas de teste saem dos times e das organizações (o resto da stack não as vê mais).
  if (fx.accounts?.length) {
    db(`delete from "OrganisationMember" where "userId" in (${fx.accounts.join(',')})`);
  }
});

sessionTest('antes de liberar: o DP não vê nada e quem não é admin não escolhe os times', async () => {
  assert.equal((await page('query', 'list', {}, fx.dpCookie)).status, 403);
  assert.equal((await page('query', 'get', { contractId: fx.tracked }, fx.dpCookie)).status, 403);

  const set = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: fx.tracked, standardTeamIds: [fx.dpId] },
    fx.dpCookie,
  );

  assert.equal(set.status, 403, set.text);
  assert.equal(db(`select count(*) from "RevalleCollaboratorContractTeam" where "contractId" = '${fx.tracked}'`), '0');

  const home = await getPage('/contratos-colaboradores', fx.dpCookie);

  assert.equal(home.status, 302);
});

sessionTest('o admin escolhe os times; rascunho e time fora da lista são recusados', async () => {
  const before = data(await page('query', 'get', { contractId: fx.tracked }, fx.adminCookie));

  assert.equal(before.canManage, true);
  assert.deepEqual(before.trackingTeams, []);
  assert.ok(before.standardTeams.some((team) => team.id === fx.dpId));

  const draft = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: fx.draft, standardTeamIds: [fx.dpId] },
    fx.adminCookie,
  );

  assert.equal(draft.status, 400, draft.text);

  const unknown = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: fx.tracked, standardTeamIds: [fx.dpId, 'time-que-nao-existe'] },
    fx.adminCookie,
  );

  assert.equal(unknown.status, 400, unknown.text);

  const saved = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: fx.tracked, standardTeamIds: [fx.dpId] },
    fx.adminCookie,
  );

  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(
    data(saved).teams.map((team) => team.id),
    [fx.dpId],
  );
  assert.equal(
    db(`select "grantedById" from "RevalleCollaboratorContractTeam" where "contractId" = '${fx.tracked}'`),
    String(fx.adminId),
  );
});

sessionTest('o DP vê só o contrato liberado e faz o acompanhamento', async () => {
  const list = await page('query', 'list', {}, fx.dpCookie);

  assert.equal(list.status, 200, list.text);
  assert.equal(data(list).isAdmin, false);
  assert.deepEqual(
    data(list).contracts.map((contract) => contract.id),
    [fx.tracked],
  );

  const got = data(await page('query', 'get', { contractId: fx.tracked }, fx.dpCookie));

  assert.equal(got.canManage, false);
  assert.deepEqual(got.standardTeams, []);
  assert.deepEqual(
    got.trackingTeams.map((team) => team.name),
    ['Departamento Pessoal'],
  );

  const rows = await page(
    'query',
    'rows',
    { contractId: fx.tracked, filter: 'ALL', page: 1, perPage: 50 },
    fx.dpCookie,
  );

  assert.equal(rows.status, 200, rows.text);
  assert.equal((await page('mutation', 'exportCsv', { contractId: fx.tracked }, fx.dpCookie)).status, 200);

  const paused = await page('mutation', 'setPaused', { contractId: fx.tracked, paused: true }, fx.dpCookie);

  assert.equal(paused.status, 200, paused.text);
  assert.equal(db(`select paused from "RevalleCollaboratorContract" where id = '${fx.tracked}'`), 't');
  assert.equal(
    (await page('mutation', 'setPaused', { contractId: fx.tracked, paused: false }, fx.dpCookie)).status,
    200,
  );

  // O outro contrato enviado e o rascunho continuam fechados.
  assert.equal((await page('query', 'get', { contractId: fx.other }, fx.dpCookie)).status, 403);
  assert.equal((await page('query', 'get', { contractId: fx.draft }, fx.dpCookie)).status, 403);
  assert.equal((await page('mutation', 'setPaused', { contractId: fx.other, paused: true }, fx.dpCookie)).status, 403);

  const listPage = await getPage('/contratos-colaboradores', fx.dpCookie);

  assert.equal(listPage.status, 200);
  assert.match(listPage.html, /href="\/contratos-colaboradores"/);
  assert.equal((await getPage(`/contratos-colaboradores/${fx.tracked}`, fx.dpCookie)).status, 200);

  const otherPage = await getPage(`/contratos-colaboradores/${fx.other}`, fx.dpCookie);

  assert.equal(otherPage.status, 302);
  assert.match(otherPage.location ?? '', /\/contratos-colaboradores$/);
  assert.equal((await getPage('/contratos-colaboradores/novo', fx.dpCookie)).status, 302);
});

sessionTest('outro time (Financeiro) continua sem acesso, mesmo como admin da organização da unidade', async () => {
  // Admin da organização de Juazeiro: entra em todos os times pelo grupo da organização, mas não está no DP.
  const memberId = db(
    `select id from "OrganisationMember" where "userId" = ${fx.finId} and "organisationId" = '${fx.juazeiro}'`,
  );
  const adminGroup = db(
    `select id from "OrganisationGroup" where "organisationId" = '${fx.juazeiro}' and type = 'INTERNAL_ORGANISATION' and "organisationRole" = 'ADMIN'`,
  );

  assert.ok(memberId && adminGroup, 'membro e grupo de admin da organização');
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") values ('ogm-acomp-${RUN}', '${adminGroup}', '${memberId}') on conflict do nothing`,
  );

  assert.equal((await page('query', 'list', {}, fx.finCookie)).status, 403);
  assert.equal((await page('query', 'get', { contractId: fx.tracked }, fx.finCookie)).status, 403);

  const home = await getPage('/contratos-colaboradores', fx.finCookie);

  assert.equal(home.status, 302);
});

sessionTest('desmarcar o time tira o acesso na hora', async () => {
  const cleared = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: fx.tracked, standardTeamIds: [] },
    fx.adminCookie,
  );

  assert.equal(cleared.status, 200, cleared.text);
  assert.deepEqual(data(cleared).teams, []);
  assert.equal((await page('query', 'list', {}, fx.dpCookie)).status, 403);
  assert.equal((await page('query', 'get', { contractId: fx.tracked }, fx.dpCookie)).status, 403);
});
