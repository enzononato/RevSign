// v.32: times padrão, um time por pessoa, documentos que acompanham, "Juntar em…" e "Levar os documentos para o time de cada
// pessoa" (docs/superpowers/specs/2026-12-02-times-padrao-design.md). A varrida de 01/12 não pode se repetir: os casos que
// movem documentos rodam com mais de uma pessoa no mesmo time e com um documento do representante do contrato para
// colaboradores gravado (a condição do erro).
//   - quem não é admin: 403 (e 401 sem sessão) em tudo; nada muda;
//   - "Criar os times padrão": a prévia por unidade, dois admins juntos criam uma vez só, o nome sem acento é aproveitado (e
//     a grafia acertada), rodar de novo não cria nada; a unidade nova nasce com todos;
//   - adicionar, renomear e remover valem em todas as unidades; com pessoa, não sai; o nome e a remoção do time padrão são
//     recusados nas configurações do time;
//   - antes do botão (e com algum time faltando) quem já confirmou não vê a tela de novo; depois, vê uma vez;
//   - trocar de time pela tela leva só os documentos dela (documento, nota com versões e modelo do time antigo), em cada
//     unidade, e o resto do time fica; ela abre o documento pela API e pela tela; "Financeiro" não dá perfil nem notas, "TI"
//     não dá admin, o Gerente vira Membro ("Revisar papel"); entre times padrão o modelo fica;
//   - duas abas: uma salva, a outra 403, o documento anda uma vez;
//   - remover time: recusado com documento, modelo, excluído, pasta ou webhook, por todas as rotas, também com um documento
//     chegando no mesmo instante; o Gerente não renomeia nem exclui; ninguém usa o nome de um time padrão;
//   - duas trocas seguidas e "Corrigir conta" em andamento: nada fica para trás contando como feito, nada se separa;
//   - quem já confirmou não acrescenta notas que acompanha;
//   - com o reparo de 01/12 pendente, "Juntar em…" e "Levar" são recusados;
//   - "Juntar em…": quem escolhe no meio fica com a escolha; quem sobrou vai com o papel, quem já tem time padrão fica com ele, o resto do time vai; de novo, nada;
//   - "Levar os documentos…": vários donos no mesmo time antigo, cada um só para o time dele; documento numa unidade em que o
//     dono não está e do espaço pessoal, para a principal; nota mudada à mão fica; documento enviado no meio não se perde;
//     rodar de novo leva 0; uma execução por vez.
//
// ATENÇÃO: "Levar os documentos…" vale para o banco inteiro do HML: leva também documentos de contas de outras suítes que já
// estão num time padrão. Nenhuma suíte reaproveita documentos entre execuções.
//
// As telas, a 1280 e 390 px, no `browser/standard-teams.browser.mjs` (sem a imagem do Playwright, só essa parte é pulada).
// Prints em REVSIGN_TIMES_SHOTS (pasta já criada), quando definido.
//
// Sessões: REVSIGN_USER_* (usuário comum) e REVSIGN_ADMIN_* (admin). As contas desta suíte nascem pelo cadastro; as unidades
// de teste, pelo painel. Os documentos saem pela API com o token padrão e vão por SQL ao dono e ao time do caso.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import './account-autologin.mjs';
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  createOldTeam,
  db,
  disableAutoUnitChoice,
  disableLegacyUnitScope,
  distribute,
  ensureInvoiceAccounts,
  ensureStandardTeams,
  hasPlaywrightImage,
  PLAYWRIGHT_IMAGE,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpcAs,
} from './helpers.mjs';

disableAutoUnitChoice();
disableLegacyUnitScope();
assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Times-${RUN}-Senha1`;
const ORGANIZE_LOCK_KEY = 'revalle:people:organize-by-hr';

const data = (res) => res.body?.result?.data?.json;
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

let userCookie;
let adminCookie;
let adminId;
let contractRowId;
const units = {};
const people = {};
const docs = {};

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const unitsRoute = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.units.${name}`, input);
const standard = (cookie, kind, name, input) => unitsRoute(cookie, kind, `standardTeams.${name}`, input);
const peopleRoute = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.people.${name}`, input);
const bring = (cookie, kind, name) =>
  peopleRoute(
    cookie,
    kind,
    `bringDocuments.${name}`,
    kind === 'mutation' ? { confirmedInvoiceUnitChanges: 1000 } : undefined,
  );
const repair = (kind, name) => peopleRoute(adminCookie, kind, `repairSweep.${name}`, undefined);
const saveChoice = (cookie, input) =>
  trpcAs(cookie, 'mutation', 'revalle.unitChoice.save', { noTeam: false, ...input });

const unitCount = () => Number(db('select count(*) from "RevalleUnit"'));
const teamIdIn = (organisationId, name) =>
  Number(
    db(
      `select id from "Team" where "organisationId" = '${organisationId}' and name = ${sqlText(name)} order by id limit 1`,
    ) || 0,
  );
const teamUrlOf = (teamId) => db(`select url from "Team" where id = ${teamId}`);
const teamOf = (envelopeId) => Number(db(`select "teamId" from "Envelope" where id = '${envelopeId}'`));

const personalTeamOf = (userId) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${userId} and t.url not like 'contratos-colab-%' order by t.id limit 1`,
    ),
  );

// Os times (grupos internos) da pessoa numa unidade: "id:PAPEL", em ordem.
const teamsIn = (userId, organisationId) =>
  db(
    `select coalesce(string_agg(tg."teamId" || ':' || tg."teamRole", ',' order by tg."teamId"), '') from "TeamGroup" tg
       join "OrganisationGroup" g on g.id = tg."organisationGroupId" and g.type = 'INTERNAL_TEAM'
       join "OrganisationGroupMember" ogm on ogm."groupId" = g.id
       join "OrganisationMember" om on om.id = ogm."organisationMemberId"
     where om."userId" = ${userId} and om."organisationId" = '${organisationId}'`,
  );

const movedEvents = (envelopeId) =>
  JSON.parse(
    db(
      `select coalesce(json_agg(json_build_object('data', data, 'userId', "userId") order by "createdAt"), '[]') from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_MOVED_TO_UNIT'`,
    ),
  );

const choiceOf = (userId) => {
  const row = db(
    `select json_build_object('primary', "primaryOrganisationId", 'setor', setor, 'source', source, 'confirmedAt', "confirmedAt", 'chosenAt', "standardTeamChosenAt", 'lostAt', "managerRoleLostAt") from "RevalleUnitChoice" where "userId" = ${userId}`,
  );

  return row ? JSON.parse(row) : null;
};

// Põe a pessoa na unidade (e num time com o papel) direto no banco, como antes da v.32.
const placeBySql = (userId, organisationId, teamId, role = 'MEMBER') => {
  const memberId = `rsstm_${RUN}_${userId}_${organisationId.slice(-6)}`;

  db(
    `insert into "OrganisationMember" (id, "userId", "organisationId", "updatedAt") values ('${memberId}', ${userId}, '${organisationId}', now()) on conflict do nothing`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'rsstg_' || md5(random()::text), g.id, '${memberId}' from "OrganisationGroup" g where g."organisationId" = '${organisationId}' and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MEMBER' on conflict do nothing`,
  );

  if (teamId) {
    db(
      `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'rsstg_' || md5(random()::text), tg."organisationGroupId", '${memberId}' from "TeamGroup" tg join "OrganisationGroup" g on g.id = tg."organisationGroupId" where tg."teamId" = ${teamId} and tg."teamRole" = '${role}' and g.type = 'INTERNAL_TEAM' on conflict do nothing`,
    );
  }
};

// A escolha de antes da v.32: confirmada, sem o time padrão.
const confirmedBefore = (userId, organisationId, setor) =>
  db(
    `insert into "RevalleUnitChoice" ("userId", "primaryOrganisationId", setor, source, "confirmedAt", "updatedAt") values (${userId}, '${organisationId}', ${sqlText(setor)}, 'SELF', '2026-12-01', now())
     on conflict ("userId") do update set "primaryOrganisationId" = excluded."primaryOrganisationId", setor = excluded.setor, "confirmedAt" = excluded."confirmedAt", "standardTeamChosenAt" = null`,
  );

const account = (label) =>
  createConfirmedAccount({
    email: `times-${label}-${RUN}@revalle.com.br`,
    name: `Times ${label}`,
    password: PASSWORD,
    unitChoice: false,
  });

// Envelope criado pela API e levado por SQL ao dono e ao time. `kind`: 'doc' (enviado), 'invoice' (enviado e marcado como
// nota pelo admin) ou 'template'.
const envelope = async (ownerId, teamId, label, kind = 'doc') => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `times-${label}-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE${kind === 'invoice' ? ' NF' : ''}] times ${label} ${RUN}`,
      type: kind === 'template' ? 'TEMPLATE' : 'DOCUMENT',
    }),
  );

  assert.equal(created.status, 200, created.text);

  if (kind !== 'template') {
    await distribute(created.id);
  }

  if (kind === 'invoice') {
    db(`update "Envelope" set "teamId" = ${units.one.old.teamId} where id = '${created.id}'`);

    const marked = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: created.id });

    assert.equal(marked.status, 200, marked.text);
  }

  db(`update "Envelope" set "teamId" = ${teamId}, "userId" = ${ownerId}, "folderId" = null where id = '${created.id}'`);

  return created.id;
};

// Liga as versões de uma nota (como a "Corrigir conta" faz): `previous` substituída por `next`.
const linkVersions = (previous, next) => {
  db(
    `update "RevalleInvoiceClassification" set "supersededByEnvelopeId" = '${next}', "financeStatus" = 'SUPERSEDED', "supersededAt" = now() where "envelopeId" = '${previous}'`,
  );
  db(
    `update "RevalleInvoiceClassification" set "previousEnvelopeId" = '${previous}', version = 2 where "envelopeId" = '${next}'`,
  );
};

// Token de API da pessoa no time (promoção a ADMIN e a gerente da unidade só durante a criação, como em role-visibility).
const tokenFor = async (person, teamId) => {
  const tempId = `rsstt_${person.id}_${teamId}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${person.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${person.id}
       where t.id = ${teamId}
     on conflict do nothing`,
  );

  try {
    const created = await ok(
      trpcAs(person.cookie, 'mutation', 'apiToken.create', {
        teamId,
        tokenName: `times-${RUN}`,
        expirationDate: null,
      }),
    );

    return created.token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${person.id}`);
  }
};

// Pedido de página pela sessão, sem seguir o redirecionamento.
const page = async (cookie, pathname) => {
  const res = await fetch(`${BASE_URL}${pathname}`, { headers: { Cookie: cookie }, redirect: 'manual' });

  await res.arrayBuffer();

  const location = res.headers.get('location');

  return { status: res.status, path: location ? new URL(location, BASE_URL).pathname : null };
};

// Uma sessão do psql à parte que roda `statement` e segura a transação por alguns segundos. Devolve quando já segurou.
const holdSql = async (label, statement, seconds) => {
  const marker = `rsst-${label}-${RUN}`;
  const child = spawn(
    'docker',
    [
      'exec',
      'revsign-hml-database-1',
      'psql',
      '-U',
      'documenso',
      '-d',
      'documenso',
      '-At',
      '-c',
      `/* ${marker} */ begin; ${statement}; select pg_sleep(${seconds}); commit;`,
    ],
    { stdio: 'ignore' },
  );
  const done = new Promise((resolve) => child.on('exit', resolve));

  for (let attempt = 0; attempt < 50; attempt++) {
    const held = db(
      `select count(*) from pg_stat_activity where query like '%${marker}%' and query not like '%pg_stat_activity%' and wait_event = 'PgSleep'`,
    );

    if (held === '1') {
      // Num objeto: devolver a promessa direto faria o `await` esperar o fim.
      return { done };
    }

    await sleep(100);
  }

  throw new Error(`a sessão ${label} não começou`);
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

const createUnit = async (label) => {
  const { organisationId, teamsCreated } = await ok(
    unitsRoute(adminCookie, 'mutation', 'create', {
      name: `Unidade Times ${label} ${RUN}`,
      hrUnitName: `TESTE TIMES ${label} ${RUN}`,
    }),
  );

  assert.equal(teamsCreated, Number(db('select count(*) from "RevalleStandardTeam"')), 'nasceu com os times padrão');

  return {
    organisationId,
    name: `Unidade Times ${label} ${RUN}`,
    old: await createOldTeam(adminCookie, organisationId, 'Compras Antigo'),
    team: (name) => teamIdIn(organisationId, name),
  };
};

after(() => {
  if (contractRowId) {
    db(`delete from "RevalleCollaboratorContract" where id = '${contractRowId}'`);
  }
});

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);
  adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  await ensureInvoiceAccounts(adminCookie);
  await ensureStandardTeams(adminCookie);

  // "Juntar em…" e "Levar" esperam o reparo de 01/12: o que outra suíte deixou pendente volta agora.
  if ((await ok(repair('query', 'preview'))).revertCount > 0) {
    await ok(repair('mutation', 'run'));
  }

  units.one = await createUnit('A');
  units.two = await createUnit('B');

  for (const label of ['ana', 'bia', 'caio', 'duda', 'edu', 'fabi']) {
    people[label] = await account(label);
    db(`delete from "RevalleEmailLink" where email = '${people[label].email}'`);
  }

  // Como em produção em 01/12: um documento do representante gravado. É da Ana e está no time antigo dela: nunca anda.
  docs.representative = await envelope(people.ana.id, units.one.old.teamId, 'representante');
  contractRowId = `rsstcc_${RUN}`;
  db(
    `insert into "RevalleCollaboratorContract" (id, "createdById", "representativeEnvelopeId", "updatedAt") values ('${contractRowId}', ${adminId}, '${docs.representative}', now())`,
  );
});

sessionTest('quem não é admin: 403; sem sessão: 401; nada muda', async () => {
  const teams = db('select count(*) from "Team"');
  const list = db('select count(*) from "RevalleStandardTeam"');
  const merge = { fromTeamId: units.one.old.teamId, toTeamId: units.one.team('Vendas') };
  const calls = [
    (cookie) => standard(cookie, 'query', 'overview', undefined),
    (cookie) => standard(cookie, 'mutation', 'create', undefined),
    (cookie) => standard(cookie, 'mutation', 'add', { name: `Intruso ${RUN}` }),
    (cookie) => standard(cookie, 'mutation', 'rename', { id: 'x', name: 'Y' }),
    (cookie) => standard(cookie, 'mutation', 'remove', { id: 'x' }),
    (cookie) => unitsRoute(cookie, 'query', 'oldTeams.mergePreview', merge),
    (cookie) => unitsRoute(cookie, 'mutation', 'oldTeams.merge', merge),
    (cookie) => unitsRoute(cookie, 'mutation', 'oldTeams.revokeTokens', { teamId: merge.fromTeamId, tokenIds: [1] }),
    (cookie) => peopleRoute(cookie, 'mutation', 'setTeam', { userId: people.ana.id, teamName: 'Vendas' }),
    (cookie) => bring(cookie, 'query', 'preview'),
    (cookie) => bring(cookie, 'mutation', 'run'),
  ];

  for (const [index, call] of calls.entries()) {
    assert.equal((await call(userCookie)).status, 403, `chamada ${index}`);
    assert.equal((await call('')).status, 401, `chamada ${index}`);
  }

  assert.equal(db('select count(*) from "Team"'), teams);
  assert.equal(db('select count(*) from "RevalleStandardTeam"'), list);
});

sessionTest(
  '"Criar os times padrão": prévia, dois admins juntos, aproveita o nome sem acento e é idempotente',
  async () => {
    const names = db('select string_agg(name, \'|\' order by position) from "RevalleStandardTeam"').split('|');
    const puxada = units.one.team('Puxada');

    for (const name of [
      'Financeiro',
      'Contabilidade',
      'Departamento Pessoal',
      'Gente',
      'Segurança',
      'Cultura e Marketing',
      'Distribuição',
      'Armazém',
      'Frota',
      'Logística',
      'Vendas',
      'Controle',
      'Puxada',
      'TI',
    ]) {
      assert.ok(names.includes(name), `${name} na lista central`);
    }

    // Na unidade A falta "Puxada" (o time virou outro) e "Logística" está sem acento.
    db(`update "Team" set name = 'Puxada fora ${RUN}' where id = ${puxada}`);
    db(`update "Team" set name = 'LOGISTICA' where id = ${units.one.team('Logística')}`);

    const before = await ok(standard(adminCookie, 'query', 'overview', undefined));
    const rowOf = (overview) => overview.units.find((unit) => unit.organisationId === units.one.organisationId);

    assert.equal(before.active, true);
    assert.equal(before.complete, false);
    assert.equal(rowOf(before).createCount, 1);
    assert.equal(rowOf(before).reuseCount, names.length - 1);
    assert.ok(before.teams.find((team) => team.name === 'Puxada').missingUnits.includes(units.one.name));

    const teamsBefore = Number(db('select count(*) from "Team"'));
    const results = await Promise.all([
      ok(standard(adminCookie, 'mutation', 'create', undefined)),
      ok(standard(adminCookie, 'mutation', 'create', undefined)),
    ]);

    assert.ok(
      results.some((result) => !result.busy),
      JSON.stringify(results),
    );
    assert.equal(
      results.reduce((total, result) => total + result.created, 0),
      1,
      JSON.stringify(results),
    );
    assert.equal(Number(db('select count(*) from "Team"')), teamsBefore + 1);
    assert.ok(units.one.team('Logística') > 0, 'o time sem acento foi aproveitado com a grafia da lista');

    const again = await ensureStandardTeams(adminCookie);

    assert.equal(again.created, 0);
    assert.equal((await ok(standard(adminCookie, 'query', 'overview', undefined))).complete, true);

    // O que sobrou é um time antigo da unidade: vazio, pode sair.
    const detail = await ok(unitsRoute(adminCookie, 'query', 'get', { organisationId: units.one.organisationId }));

    assert.equal(detail.teams.find((team) => team.id === puxada).isStandard, false);
    await ok(unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: puxada }));
  },
);

sessionTest('adicionar, renomear e remover valem em todas as unidades', async () => {
  const name = `Teste Padrao ${RUN}`;
  const renamed = `Teste Renomeado ${RUN}`;
  const countOf = (teamName) =>
    Number(
      db(
        `select count(distinct t."organisationId") from "Team" t join "RevalleUnit" u on u."organisationId" = t."organisationId" where t.name = ${sqlText(teamName)}`,
      ),
    );

  const added = await ok(standard(adminCookie, 'mutation', 'add', { name }));

  assert.equal(added.created, unitCount());
  assert.equal(countOf(name), unitCount());

  const repeated = await standard(adminCookie, 'mutation', 'add', { name: name.toUpperCase() });

  assert.equal(repeated.status, 409, repeated.text);

  const id = db(`select id from "RevalleStandardTeam" where name = ${sqlText(name)}`);

  // Uma pessoa nele: renomear leva o setor gravado; remover é recusado.
  await ok(
    peopleRoute(adminCookie, 'mutation', 'setTeam', {
      userId: people.fabi.id,
      teamName: name,
      organisationId: units.two.organisationId,
    }),
  );
  await ok(standard(adminCookie, 'mutation', 'rename', { id, name: renamed }));
  assert.equal(countOf(renamed), unitCount());
  assert.equal(countOf(name), 0);
  assert.equal(choiceOf(people.fabi.id).setor, renamed);

  const withPeople = await standard(adminCookie, 'mutation', 'remove', { id });

  assert.equal(withPeople.status, 409, withPeople.text);
  assert.equal(countOf(renamed), unitCount(), 'a recusa não tirou nada');

  // Nas configurações do time (upstream), o nome e a remoção do time padrão são recusados.
  const teamId = units.two.team(renamed);
  const upstreamRename = await trpcAs(adminCookie, 'mutation', 'team.update', { teamId, data: { name: 'Outro nome' } });
  const upstreamDelete = await trpcAs(adminCookie, 'mutation', 'team.delete', { teamId });

  assert.equal(upstreamRename.status, 403, upstreamRename.text);
  assert.equal(upstreamDelete.status, 409, upstreamDelete.text);

  await ok(peopleRoute(adminCookie, 'mutation', 'setTeam', { userId: people.fabi.id, teamName: 'Frota' }));
  await ok(standard(adminCookie, 'mutation', 'remove', { id }));
  assert.equal(countOf(renamed), 0);
  assert.equal(db(`select count(*) from "RevalleStandardTeam" where id = '${id}'`), '0');
});

sessionTest('a tela só volta depois do botão, com os times em todas as unidades, e uma vez só', async () => {
  const person = people.edu;

  placeBySql(person.id, units.one.organisationId, units.one.old.teamId);
  confirmedBefore(person.id, units.one.organisationId, 'Compras Antigo');

  const isGated = async () => (await page(person.cookie, '/settings/profile')).path === '/suas-unidades';

  // Antes do botão: a lista central ainda não existe (guardada ao lado só durante esta conferência).
  const backup = `rsst_lista_${RUN}`;

  db(`create table "${backup}" as select * from "RevalleStandardTeam"`);

  try {
    db('delete from "RevalleStandardTeam"');
    assert.equal(await isGated(), false, 'antes do botão, quem já confirmou não vê a tela');

    const overview = await ok(standard(adminCookie, 'query', 'overview', undefined));

    assert.equal(overview.active, false);
    assert.equal(overview.teams.length, 14, 'os 14 nomes de partida');
  } finally {
    db(`insert into "RevalleStandardTeam" select * from "${backup}"; drop table "${backup}"`);
  }

  // Com a lista, mas faltando um time numa unidade: ainda não.
  const gente = units.two.team('Gente');

  db(`update "Team" set name = 'Gente fora ${RUN}' where id = ${gente}`);

  try {
    assert.equal(await isGated(), false, 'com um time faltando, quem já confirmou não vê a tela');
  } finally {
    db(`update "Team" set name = 'Gente' where id = ${gente}`);
  }

  // Outra suíte pode ter marcado uma unidade sem os times: completa antes de conferir.
  await ensureStandardTeams(adminCookie);
  assert.equal(await isGated(), true, 'depois do botão, quem já confirmou vê a tela');
  assert.equal((await page(person.cookie, '/inbox')).status, 200, 'a Caixa de entrada fica aberta');

  const form = await ok(trpcAs(person.cookie, 'query', 'revalle.unitChoice.get', undefined));

  assert.equal(form.standardTeams, true);
  assert.equal(form.primaryOrganisationId, units.one.organisationId);
  assert.equal(form.setor, null, 'o time antigo não vem marcado');

  const saved = await saveChoice(person.cookie, {
    primaryOrganisationId: units.one.organisationId,
    setor: 'Controle',
    organisationIds: [units.one.organisationId],
  });

  assert.equal(saved.status, 200, saved.text);
  assert.equal(await isGated(), false, 'uma vez só');
  assert.equal(teamsIn(person.id, units.one.organisationId), `${units.one.team('Controle')}:MEMBER`);

  const choice = choiceOf(person.id);

  assert.ok(String(choice.confirmedAt).startsWith('2026-12-01'), 'a confirmação antiga não muda');
  assert.ok(choice.chosenAt);

  const again = await saveChoice(person.cookie, {
    primaryOrganisationId: units.one.organisationId,
    setor: 'Vendas',
    organisationIds: [units.one.organisationId],
  });

  assert.equal(again.status, 403, again.text);
});

sessionTest('trocar de time leva só os documentos dela, em cada unidade; o resto do time antigo fica', async () => {
  const { ana, bia } = people;

  // As duas no mesmo time antigo; Ana é Gerente dele na unidade A e Membro do da unidade B.
  placeBySql(ana.id, units.one.organisationId, units.one.old.teamId, 'MANAGER');
  placeBySql(ana.id, units.two.organisationId, units.two.old.teamId);
  placeBySql(bia.id, units.one.organisationId, units.one.old.teamId);
  confirmedBefore(ana.id, units.one.organisationId, 'Compras Antigo');

  docs.anaDoc = await envelope(ana.id, units.one.old.teamId, 'ana-doc');
  docs.anaTemplate = await envelope(ana.id, units.one.old.teamId, 'ana-modelo', 'template');
  docs.anaV1 = await envelope(ana.id, units.one.old.teamId, 'ana-nota-1', 'invoice');
  docs.anaV2 = await envelope(ana.id, units.one.old.teamId, 'ana-nota-2', 'invoice');
  linkVersions(docs.anaV1, docs.anaV2);
  docs.anaOther = await envelope(ana.id, units.two.old.teamId, 'ana-outra');
  docs.biaDoc = await envelope(bia.id, units.one.old.teamId, 'bia-doc');
  docs.biaNote = await envelope(bia.id, units.one.old.teamId, 'bia-nota', 'invoice');
  // De quem já saiu do time.
  docs.dudaDoc = await envelope(people.duda.id, units.one.old.teamId, 'duda-doc');
  // A condição exata de 01/12: a Ana, a Bia e o Caio com documentos no espaço pessoal e o representante gravado. Ao salvar,
  // anda só o da Ana (com o filtro da cadeia perdido, andariam os três).
  docs.anaPersonal = await envelope(ana.id, personalTeamOf(ana.id), 'ana-pessoal');
  docs.biaPersonal = await envelope(bia.id, personalTeamOf(bia.id), 'bia-pessoal');
  docs.caioPersonal = await envelope(people.caio.id, personalTeamOf(people.caio.id), 'caio-pessoal');

  const saved = await saveChoice(ana.cookie, {
    primaryOrganisationId: units.one.organisationId,
    setor: 'Financeiro',
    organisationIds: [units.one.organisationId],
  });

  assert.equal(saved.status, 200, saved.text);

  const financeiro = units.one.team('Financeiro');

  // Um time só, o mesmo nas duas unidades (ela já estava na B), como Membro.
  assert.equal(teamsIn(ana.id, units.one.organisationId), `${financeiro}:MEMBER`);
  assert.equal(teamsIn(ana.id, units.two.organisationId), `${units.two.team('Financeiro')}:MEMBER`);

  for (const id of [docs.anaDoc, docs.anaTemplate, docs.anaV1, docs.anaV2]) {
    assert.equal(teamOf(id), financeiro, `não acompanhou: ${id}`);

    const events = movedEvents(id);

    assert.equal(events.length, 1, JSON.stringify(events));
    assert.equal(events[0].data.origin, 'FOLLOW_PERSON');
    assert.equal(events[0].data.fromUnitName, units.one.name);
    assert.equal(events[0].data.toUnitName, units.one.name);
    assert.ok(events[0].data.v >= 30, 'o evento leva a marca de versão (o reparo nunca mexe nele)');
  }

  // Nunca entre unidades: o da unidade B ficou nela.
  assert.equal(teamOf(docs.anaOther), units.two.team('Financeiro'));

  // O resto fica: colega, quem já saiu, o espaço pessoal da colega e o documento do representante (da própria Ana).
  for (const id of [docs.biaDoc, docs.biaNote, docs.dudaDoc, docs.representative]) {
    assert.equal(teamOf(id), units.one.old.teamId, `andou sem ser da Ana: ${id}`);
    assert.equal(movedEvents(id).length, 0);
  }

  assert.equal(teamOf(docs.anaPersonal), financeiro, 'o documento pessoal dela não foi para a unidade');
  assert.equal(movedEvents(docs.anaPersonal)[0].data.origin, 'ORGANIZE');
  assert.equal(teamOf(docs.biaPersonal), personalTeamOf(bia.id), 'o espaço pessoal da Bia andou');
  assert.equal(teamOf(docs.caioPersonal), personalTeamOf(people.caio.id), 'o espaço pessoal do Caio andou');
  assert.equal(movedEvents(docs.biaPersonal).length + movedEvents(docs.caioPersonal).length, 0);
  assert.equal(teamsIn(bia.id, units.one.organisationId), `${units.one.old.teamId}:MEMBER`);

  // O reparo de 01/12 não vê candidato nenhum nesses movimentos.
  const repair = await ok(peopleRoute(adminCookie, 'query', 'repairSweep.preview', undefined));

  assert.ok(
    !repair.owners.some((owner) => owner.userId === ana.id),
    'o reparo quis devolver documento que acompanhou a pessoa',
  );
});

sessionTest(
  'ela abre o que enviou antes de trocar; "Financeiro" não dá perfil nem notas; "TI" não dá admin',
  async () => {
    const { ana } = people;
    const financeiro = units.one.team('Financeiro');
    const token = await tokenFor(ana, financeiro);

    assert.equal((await api('GET', `/envelope/${docs.anaDoc}`, undefined, { apiToken: token })).status, 200);
    assert.equal((await page(ana.cookie, `/t/${teamUrlOf(financeiro)}/documents/${docs.anaDoc}`)).status, 200);
    assert.equal(
      (await api('GET', `/envelope/${docs.biaDoc}`, undefined, { apiToken: token })).status,
      404,
      'abriu o documento da colega',
    );

    assert.equal(db(`select count(*) from "RevalleFinanceMember" where "userId" = ${ana.id}`), '0');
    assert.equal(db(`select count(*) from "RevalleAccountingMember" where "userId" = ${ana.id}`), '0');
    assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${ana.id}`), '0');

    const notes = await trpcAs(ana.cookie, 'query', 'revalle.invoice.find', { perPage: 100 });

    if (notes.status === 200) {
      assert.ok(!data(notes).data.some((row) => row.id === docs.biaNote), 'viu a nota da colega');
    }

    const approve = await trpcAs(ana.cookie, 'mutation', 'revalle.finance.approve', {
      envelopeId: docs.biaNote,
      code: '2.1.03',
    });

    assert.ok([403, 404].includes(approve.status), approve.text);

    // Era Gerente do time antigo: aparece em "Revisar papel".
    const listed = await ok(peopleRoute(adminCookie, 'query', 'list', { query: ana.email, filter: 'REVIEW_ROLE' }));

    assert.equal(listed.rows.length, 1);
    assert.ok(choiceOf(ana.id).lostAt);

    // Entre times padrão (o TI troca na linha): o documento vai, o modelo fica com o time. "TI" não dá admin.
    const changed = await ok(peopleRoute(adminCookie, 'mutation', 'setTeam', { userId: ana.id, teamName: 'TI' }));

    assert.equal(changed.failed, 0);
    assert.equal(teamOf(docs.anaDoc), units.one.team('TI'));
    assert.equal(teamOf(docs.anaV1), units.one.team('TI'));
    assert.equal(teamOf(docs.anaV2), units.one.team('TI'));
    assert.equal(teamOf(docs.anaOther), units.two.team('TI'));
    assert.equal(teamOf(docs.anaTemplate), financeiro, 'o modelo do time padrão fica com o time');
    assert.equal(db(`select array_to_string(roles, ',') from "User" where id = ${ana.id}`), 'USER');
    assert.equal((await standard(ana.cookie, 'query', 'overview', undefined)).status, 403);
  },
);

sessionTest('duas abas: uma salva, a outra 403; o documento acompanha uma vez', async () => {
  const { caio } = people;

  placeBySql(caio.id, units.one.organisationId, units.one.old.teamId);
  confirmedBefore(caio.id, units.one.organisationId, 'Compras Antigo');
  docs.caioDoc = await envelope(caio.id, units.one.old.teamId, 'caio-doc');

  const save = (setor) =>
    saveChoice(caio.cookie, {
      primaryOrganisationId: units.one.organisationId,
      setor,
      organisationIds: [units.one.organisationId],
    });
  const results = await Promise.all([save('Frota'), save('Vendas')]);

  assert.deepEqual(results.map((res) => res.status).sort(), [200, 403], results.map((res) => res.text).join('\n'));

  const setor = choiceOf(caio.id).setor;

  assert.equal(teamsIn(caio.id, units.one.organisationId), `${units.one.team(setor)}:MEMBER`, 'um time só');
  assert.equal(teamOf(docs.caioDoc), units.one.team(setor));
  assert.equal(movedEvents(docs.caioDoc).length, 1);
});

sessionTest(
  'remover time: recusado com documento, modelo, excluído, pasta ou webhook, por todas as rotas; só o admin',
  async () => {
    const unit = units.two;
    const { fabi, bia } = people;
    const old = await createOldTeam(adminCookie, unit.organisationId, `Antigo Remover ${RUN}`);
    const standardId = unit.team('Puxada');
    const standardRow = db(`select id from "RevalleStandardTeam" where name = 'Puxada'`);

    for (const [label, kind, isDeleted] of [
      ['doc', 'doc', false],
      ['modelo', 'template', false],
      ['lixeira', 'doc', true],
    ]) {
      const id = await envelope(fabi.id, old.teamId, `remover-${label}`, kind);

      if (isDeleted) {
        db(`update "Envelope" set "deletedAt" = now() where id = '${id}'`);
      }

      for (const refused of [
        await unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: old.teamId }),
        await trpcAs(adminCookie, 'mutation', 'team.delete', { teamId: old.teamId }),
        await trpcAs(adminCookie, 'mutation', 'team.delete', { teamId: old.teamId, transferTeamId: unit.old.teamId }),
      ]) {
        assert.equal(refused.status, 409, `${label}: ${refused.text}`);
        assert.ok(refused.text.includes('REVALLE_TEAM_HAS_DOCUMENTS'), refused.text);
      }

      assert.equal(teamOf(id), old.teamId, 'o documento saiu do time');
      db(`update "Envelope" set "teamId" = ${standardId} where id = '${id}'`);

      const standardRefused = await standard(adminCookie, 'mutation', 'remove', { id: standardRow });

      assert.equal(standardRefused.status, 409, `${label}: ${standardRefused.text}`);
      assert.ok(standardRefused.text.includes('REVALLE_TEAM_HAS_DOCUMENTS'), standardRefused.text);
      assert.equal(teamOf(id), standardId, 'o documento sumiu');
      db(`update "Envelope" set "teamId" = ${unit.old.teamId} where id = '${id}'`);
    }

    // A unidade inteira também não sai com documentos, nem pelas configurações da organização.
    const organisation = await trpcAs(adminCookie, 'mutation', 'organisation.delete', {
      organisationId: unit.organisationId,
    });

    assert.equal(organisation.status, 409, organisation.text);

    // Pasta e webhook.
    db(
      `insert into "Folder" (id, name, "userId", "teamId", type) values ('rsstf_${RUN}', 'Pasta', ${adminId}, ${old.teamId}, 'DOCUMENT')`,
    );

    const withFolder = await unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: old.teamId });

    assert.ok(withFolder.text.includes('REVALLE_TEAM_HAS_FOLDERS'), withFolder.text);
    db(`delete from "Folder" where id = 'rsstf_${RUN}'`);
    db(
      `insert into "Webhook" (id, "webhookUrl", "eventTriggers", "userId", "teamId", "updatedAt") values ('rsstw_${RUN}', 'https://exemplo.com/segredo', '{}', ${adminId}, ${old.teamId}, now())`,
    );

    const withWebhook = await unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: old.teamId });

    assert.ok(withWebhook.text.includes('REVALLE_TEAM_HAS_WEBHOOKS'), withWebhook.text);

    const seen = await ok(unitsRoute(adminCookie, 'query', 'oldTeams.tokens', { teamId: old.teamId }));

    assert.equal(seen.webhooks[0].host, 'exemplo.com');
    assert.ok(!JSON.stringify(seen).includes('segredo'));
    await ok(
      unitsRoute(adminCookie, 'mutation', 'oldTeams.revokeTokens', {
        teamId: old.teamId,
        tokenIds: [],
        webhookIds: [`rsstw_${RUN}`],
      }),
    );

    // O Gerente não renomeia (nem para um nome padrão) nem exclui; ninguém dá a outro time o nome de um padrão.
    placeBySql(bia.id, unit.organisationId, old.teamId, 'MANAGER');

    for (const call of [
      () => trpcAs(bia.cookie, 'mutation', 'team.update', { teamId: old.teamId, data: { name: 'Vendas' } }),
      () => trpcAs(bia.cookie, 'mutation', 'team.update', { teamId: old.teamId, data: { url: `outro-${RUN}` } }),
      () => trpcAs(bia.cookie, 'mutation', 'team.delete', { teamId: old.teamId }),
      () => trpcAs(adminCookie, 'mutation', 'team.update', { teamId: old.teamId, data: { name: 'VENDAS' } }),
      () =>
        trpcAs(adminCookie, 'mutation', 'team.create', {
          organisationId: unit.organisationId,
          teamName: 'Logistica',
          teamUrl: `padrao-${RUN}`,
          inheritMembers: false,
        }),
    ]) {
      const res = await call();

      assert.equal(res.status, 403, res.text);
    }

    assert.equal(db(`select name from "Team" where id = ${old.teamId}`), `Antigo Remover ${RUN}`);
    db(
      `delete from "OrganisationGroupMember" ogm using "OrganisationMember" om, "TeamGroup" tg where om.id = ogm."organisationMemberId" and tg."organisationGroupId" = ogm."groupId" and tg."teamId" = ${old.teamId} and om."userId" = ${bia.id}`,
    );

    // Um documento chegando ao time no mesmo instante: a remoção espera, conta e recusa.
    const arriving = await envelope(fabi.id, unit.old.teamId, 'remover-chegando');
    const held = await holdSql(
      'chegando',
      `update "Envelope" set "teamId" = ${old.teamId} where id = '${arriving}'`,
      3,
    );
    const raced = await unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: old.teamId });

    await held.done;
    assert.equal(raced.status, 409, raced.text);
    assert.equal(teamOf(arriving), old.teamId, 'o documento foi apagado com o time');
    db(`update "Envelope" set "teamId" = ${unit.old.teamId} where id = '${arriving}'`);
    await ok(unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: old.teamId }));
  },
);

sessionTest('duas trocas seguidas com os documentos no meio: todos terminam no time em que ela está', async () => {
  const person = await account('duas-trocas');
  const unit = units.one;

  placeBySql(person.id, unit.organisationId, unit.old.teamId);

  const ids = [];

  for (const label of ['um', 'dois', 'tres']) {
    ids.push(await envelope(person.id, unit.old.teamId, `trocas-${label}`));
  }

  const row = await holdSql('trocas', `select id from "Envelope" where id = '${ids[0]}' for update`, 4);
  const first = ok(peopleRoute(adminCookie, 'mutation', 'setTeam', { userId: person.id, teamName: 'Vendas' }));

  await sleep(800);

  const second = ok(peopleRoute(adminCookie, 'mutation', 'setTeam', { userId: person.id, teamName: 'Frota' }));
  const results = await Promise.all([first, second]);

  await row.done;
  assert.equal(teamsIn(person.id, unit.organisationId), `${unit.team('Frota')}:MEMBER`);
  assert.equal(choiceOf(person.id).setor, 'Frota');

  const summary = JSON.stringify(results.map(({ moved, failed }) => ({ moved, failed })));

  for (const id of ids) {
    assert.equal(teamOf(id), unit.team('Frota'), summary);
  }

  assert.ok(
    results.every((result) => result.failed === 0),
    `contou falha com tudo no lugar: ${summary}`,
  );
});

sessionTest(
  '"Corrigir conta" em andamento: nem a nota nem a cópia dela andam; conta como falha e vai depois',
  async () => {
    const person = await account('corrigindo');
    const unit = units.one;

    placeBySql(person.id, unit.organisationId, unit.old.teamId);

    const note = await envelope(person.id, unit.old.teamId, 'corrigindo-nota', 'invoice');

    // A marca da nova versão, sem sucessora ainda, e a cópia (rascunho do dono, sem classificação) já criada.
    db(
      `update "RevalleInvoiceClassification" set "financeStatus" = 'SUPERSEDED', "supersededAt" = (now() at time zone 'UTC') - interval '1 second', "supersededByEnvelopeId" = null where "envelopeId" = '${note}'`,
    );

    const copy = await envelope(person.id, unit.old.teamId, 'corrigindo-copia', 'template');

    db(`update "Envelope" set type = 'DOCUMENT', status = 'DRAFT' where id = '${copy}'`);

    const changed = await ok(
      peopleRoute(adminCookie, 'mutation', 'setTeam', { userId: person.id, teamName: 'Vendas' }),
    );

    assert.equal(changed.failed, 2, JSON.stringify({ moved: changed.moved, failed: changed.failed }));
    assert.equal(teamOf(note), unit.old.teamId, 'a nota andou sem a versão nova');
    assert.equal(teamOf(copy), unit.old.teamId, 'a cópia andou sem a nota');

    // O mesmo em "Mudar de unidade": recusa com o motivo.
    const manual = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', {
      envelopeId: note,
      teamId: units.two.team('Vendas'),
    });

    assert.equal(manual.status, 409, manual.text);

    // Ligada a versão nova, as duas andam juntas.
    db(`update "RevalleInvoiceClassification" set "supersededByEnvelopeId" = '${copy}' where "envelopeId" = '${note}'`);

    const after = await ok(bring(adminCookie, 'mutation', 'run'));

    assert.equal(after.failed, 0, JSON.stringify(after));
    assert.equal(teamOf(note), unit.team('Vendas'));
    assert.equal(teamOf(copy), unit.team('Vendas'));
  },
);

sessionTest('quem já confirmou não acrescenta notas que acompanha ao escolher o time', async () => {
  const person = await account('fin-travado');

  placeBySql(person.id, units.one.organisationId, units.one.old.teamId);
  confirmedBefore(person.id, units.one.organisationId, 'Compras Antigo');
  await ok(trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', { userId: person.id, member: true }));
  await ok(
    unitsRoute(adminCookie, 'mutation', 'setScope', {
      userId: person.id,
      organisationIds: [units.one.organisationId],
    }),
  );

  const input = {
    primaryOrganisationId: units.one.organisationId,
    setor: 'Financeiro',
    organisationIds: [units.one.organisationId],
  };
  const widened = await saveChoice(person.cookie, {
    ...input,
    financeOrganisationIds: [units.two.organisationId],
  });

  assert.equal(widened.status, 403, widened.text);
  assert.equal(choiceOf(person.id).chosenAt, null, 'a recusa gravou a escolha');

  const saved = await saveChoice(person.cookie, input);

  assert.equal(saved.status, 200, saved.text);
  assert.equal(
    db(`select string_agg("organisationId", ',') from "RevalleUnitScope" where "userId" = ${person.id}`),
    units.one.organisationId,
  );
  db(`delete from "RevalleFinanceMember" where "userId" = ${person.id}`);
  db(`delete from "RevalleUnitScope" where "userId" = ${person.id}`);
});

sessionTest('com o reparo de 01/12 pendente, "Juntar em…" e "Levar" são recusados', async () => {
  const unit = units.one;
  const { ana, edu } = people;
  const owners = [ana.id, edu.id];
  const ids = [
    await envelope(ana.id, unit.old.teamId, 'pendente-ana'),
    await envelope(edu.id, unit.old.teamId, 'pendente-edu'),
  ];

  // A varrida: dois donos no mesmo lote, sem a marca `v`, para um time que não é o de nenhum dos dois.
  ids.forEach((id, index) => {
    const payload = JSON.stringify({
      fromTeamId: personalTeamOf(owners[index]),
      fromTeamName: 'Pessoal',
      toTeamId: unit.old.teamId,
      toTeamName: 'Compras Antigo',
      toUnitName: unit.name,
      movedByUserId: adminId,
    }).replaceAll("'", "''");

    db(
      `insert into "DocumentAuditLog" (id, "envelopeId", type, data, "userId", "createdAt") values ('rsstvar_${id}', '${id}', 'REVALLE_MOVED_TO_UNIT', '${payload}'::jsonb, ${adminId}, now() - interval '1 hour')`,
    );
  });

  const input = { fromTeamId: unit.old.teamId, toTeamId: unit.team('Vendas') };

  assert.ok((await ok(bring(adminCookie, 'query', 'preview'))).repairPendingCount >= 2);
  assert.ok((await ok(unitsRoute(adminCookie, 'query', 'oldTeams.mergePreview', input))).repairPendingCount >= 2);

  for (const refused of [
    await bring(adminCookie, 'mutation', 'run'),
    await unitsRoute(adminCookie, 'mutation', 'oldTeams.merge', input),
  ]) {
    assert.equal(refused.status, 409, refused.text);
    assert.ok(refused.text.includes('REVALLE_REPAIR_PENDING'), refused.text);
  }

  assert.deepEqual(ids.map(teamOf), [unit.old.teamId, unit.old.teamId], 'a recusa moveu documento');

  const repaired = await ok(repair('mutation', 'run'));

  assert.ok(repaired.reverted >= 2, JSON.stringify(repaired));
  assert.equal((await ok(bring(adminCookie, 'query', 'preview'))).repairPendingCount, 0);
});

sessionTest('"Juntar em…": quem escolhe o time no meio da execução fica com a escolha dela', async () => {
  const unit = units.one;
  const merged = await createOldTeam(adminCookie, unit.organisationId, `Antigo Corrida ${RUN}`);
  // A primeira (menor id) segura a execução; a segunda escolhe enquanto isso.
  const slow = await account('corrida-um');
  const chooser = await account('corrida-dois');

  placeBySql(slow.id, unit.organisationId, merged.teamId);
  placeBySql(chooser.id, unit.organisationId, merged.teamId, 'MANAGER');
  confirmedBefore(chooser.id, unit.organisationId, 'Compras Antigo');

  const slowDoc = await envelope(slow.id, merged.teamId, 'corrida-um');
  const chooserDoc = await envelope(chooser.id, merged.teamId, 'corrida-dois');
  const row = await holdSql('corrida', `select id from "Envelope" where id = '${slowDoc}' for update`, 4);
  const running = ok(
    unitsRoute(adminCookie, 'mutation', 'oldTeams.merge', { fromTeamId: merged.teamId, toTeamId: unit.team('Vendas') }),
  );

  await sleep(1500);

  const saved = await saveChoice(chooser.cookie, {
    primaryOrganisationId: unit.organisationId,
    setor: 'Frota',
    organisationIds: [unit.organisationId],
  });

  assert.equal(saved.status, 200, saved.text);
  await row.done;

  const result = await running;

  assert.equal(result.failed, 0, JSON.stringify(result));
  assert.equal(teamsIn(chooser.id, unit.organisationId), `${unit.team('Frota')}:MEMBER`, 'a escolha dela foi trocada');
  assert.equal(choiceOf(chooser.id).setor, 'Frota');
  assert.equal(teamOf(chooserDoc), unit.team('Frota'));
  assert.equal(teamsIn(slow.id, unit.organisationId), `${unit.team('Vendas')}:MEMBER`);
  assert.equal(teamOf(slowDoc), unit.team('Vendas'));
  await ok(unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: merged.teamId }));
});

sessionTest(
  '"Juntar em…": quem sobrou vai com o papel; quem já tem time padrão fica; o resto do time vai',
  async () => {
    const unit = units.one;
    const { bia, duda } = people;
    const merged = await createOldTeam(adminCookie, unit.organisationId, `Antigo Juntar ${RUN}`);
    const vendas = unit.team('Vendas');

    // Bia: só o time antigo (Gerente), nas duas unidades. Duda: já escolheu "Frota", e sobrou no antigo.
    db(
      `delete from "OrganisationGroupMember" ogm using "OrganisationMember" om, "OrganisationGroup" g where om.id = ogm."organisationMemberId" and g.id = ogm."groupId" and g.type = 'INTERNAL_TEAM' and om."userId" = ${bia.id}`,
    );
    placeBySql(bia.id, unit.organisationId, merged.teamId, 'MANAGER');
    placeBySql(bia.id, units.two.organisationId, units.two.old.teamId);
    placeBySql(duda.id, unit.organisationId, merged.teamId);
    placeBySql(duda.id, unit.organisationId, unit.team('Frota'));

    const mine = await envelope(bia.id, merged.teamId, 'juntar-bia');
    const otherUnit = await envelope(bia.id, units.two.old.teamId, 'juntar-bia-b');
    const dudaDoc = await envelope(duda.id, merged.teamId, 'juntar-duda');
    const gone = await envelope(people.fabi.id, merged.teamId, 'juntar-saiu');
    const template = await envelope(people.fabi.id, merged.teamId, 'juntar-modelo', 'template');
    const input = { fromTeamId: merged.teamId, toTeamId: vendas };
    const folderId = `rsstp_${RUN}`;

    db(
      `insert into "Folder" (id, name, "userId", "teamId", type) values ('${folderId}', 'Contratos', ${bia.id}, ${merged.teamId}, 'DOCUMENT')`,
    );
    db(`update "Envelope" set "folderId" = '${folderId}' where id in ('${gone}', '${dudaDoc}')`);

    // Destino que não é padrão, ou de outra unidade: recusado.
    for (const toTeamId of [unit.old.teamId, units.two.team('Vendas')]) {
      const refused = await unitsRoute(adminCookie, 'mutation', 'oldTeams.merge', { ...input, toTeamId });

      assert.equal(refused.status, 400, refused.text);
    }

    const preview = await ok(unitsRoute(adminCookie, 'query', 'oldTeams.mergePreview', input));

    assert.equal(preview.peopleToTarget, 1);
    assert.equal(preview.peopleKeepOther, 1);
    assert.equal(preview.managersToTarget, 1);
    assert.equal(preview.folderCount, 1);
    assert.equal(preview.documentCount, 3);
    assert.equal(preview.templateCount, 1);
    assert.equal(teamOf(mine), merged.teamId, 'a prévia não grava');

    const result = await ok(unitsRoute(adminCookie, 'mutation', 'oldTeams.merge', input));

    assert.equal(result.failed, 0, JSON.stringify(result));
    assert.equal(result.people, 2);
    assert.equal(teamsIn(bia.id, unit.organisationId), `${vendas}:MANAGER`, 'o papel foi junto');
    assert.equal(
      teamsIn(bia.id, units.two.organisationId),
      `${units.two.team('Vendas')}:MEMBER`,
      'o mesmo time na outra',
    );
    assert.equal(teamsIn(duda.id, unit.organisationId), `${unit.team('Frota')}:MEMBER`, 'já tinha time padrão');
    assert.equal(teamOf(mine), vendas);
    assert.equal(teamOf(otherUnit), units.two.team('Vendas'), 'nunca entre unidades');
    assert.equal(teamOf(dudaDoc), unit.team('Frota'), 'o documento acompanhou a dona');
    assert.equal(teamOf(gone), vendas);
    assert.equal(teamOf(template), vendas);
    assert.equal(movedEvents(gone)[0].data.origin, 'MERGE_TEAM');
    // A pasta foi junto: quem vai para o escolhido continua nela; quem vai para outro time sai, com o nome dela no histórico.
    assert.equal(db(`select "teamId" from "Folder" where id = '${folderId}'`), String(vendas));
    assert.equal(db(`select "folderId" from "Envelope" where id = '${gone}'`), folderId);
    assert.equal(db(`select coalesce("folderId", '') from "Envelope" where id = '${dudaDoc}'`), '');
    assert.equal(movedEvents(dudaDoc)[0].data.fromFolderName, 'Contratos');
    assert.equal(db(`select count(*) from "Envelope" where "teamId" = ${merged.teamId}`), '0');
    // Os outros times antigos da unidade não foram tocados.
    assert.equal(teamOf(docs.representative), unit.old.teamId);
    assert.equal(teamOf(docs.dudaDoc), unit.old.teamId);

    const again = await ok(unitsRoute(adminCookie, 'mutation', 'oldTeams.merge', input));

    assert.deepEqual(again, { people: 0, moved: 0, failed: 0 });
    await ok(unitsRoute(adminCookie, 'mutation', 'deleteTeam', { teamId: merged.teamId }));
  },
);

sessionTest('"Levar os documentos…": cada dono só para o time dele; nota mudada à mão fica; de novo, 0', async () => {
  const unit = units.one;
  const { ana, bia, caio, duda, edu } = people;
  const noTeam = await account('sem-time');

  db(`delete from "RevalleEmailLink" where email = '${noTeam.email}'`);

  // Duda (Frota) e Bia (Vendas) com a unidade A como principal.
  for (const person of [duda, bia]) {
    db(
      `insert into "RevalleUnitChoice" ("userId", "primaryOrganisationId", source, "updatedAt") values (${person.id}, '${unit.organisationId}', 'ADMIN', now()) on conflict ("userId") do update set "primaryOrganisationId" = excluded."primaryOrganisationId"`,
    );
  }

  const teamNameOf = (userId) => choiceOf(userId).setor;
  const caioTeam = unit.team(teamNameOf(caio.id));
  const eduTeam = unit.team('Controle');

  // Vários donos no mesmo time antigo.
  const inOld = {
    bia: await envelope(bia.id, unit.old.teamId, 'levar-bia'),
    caio: await envelope(caio.id, unit.old.teamId, 'levar-caio'),
    duda: docs.dudaDoc,
    noTeam: await envelope(noTeam.id, unit.old.teamId, 'levar-sem-time'),
  };
  // Na unidade B, em que Edu e Caio não estão; e no espaço pessoal do Edu.
  const outside = await envelope(edu.id, units.two.team('Vendas'), 'levar-fora');
  const outsideNote = await envelope(caio.id, units.two.team('Vendas'), 'levar-nota-fora', 'invoice');
  const personal = await envelope(edu.id, personalTeamOf(edu.id), 'levar-pessoal');
  // Modelo num time padrão em que o dono não está: fica com o time.
  const template = await envelope(edu.id, unit.team('Vendas'), 'levar-modelo', 'template');
  // Conta desativada e espaço pessoal do admin.
  db(`update "User" set disabled = true where id = ${duda.id}`);

  const adminPersonal = await envelope(adminId, personalTeamOf(adminId), 'levar-admin');
  // Nota do espaço pessoal que o admin mudou à mão para a unidade B: fica (o evento não tem unidade de origem).
  const humanPersonal = await envelope(edu.id, personalTeamOf(edu.id), 'levar-mao-pessoal', 'invoice');

  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', {
      envelopeId: humanPersonal,
      teamId: units.two.team('Contabilidade'),
    }),
  );

  // Da v.30: o mesmo evento, sem `origin`: não dá para saber se foi à mão. A nota fica e a prévia diz; o documento comum vai.
  const maybeHuman = await envelope(edu.id, units.two.team('Vendas'), 'levar-talvez', 'invoice');
  const maybeCommon = await envelope(edu.id, units.two.team('Vendas'), 'levar-talvez-comum');

  for (const id of [maybeHuman, maybeCommon]) {
    const payload = JSON.stringify({
      fromTeamId: personalTeamOf(edu.id),
      fromTeamName: 'Pessoal',
      toTeamId: units.two.team('Vendas'),
      toTeamName: 'Vendas',
      toUnitName: units.two.name,
      movedByUserId: adminId,
      v: 30,
    }).replaceAll("'", "''");

    db(
      `insert into "DocumentAuditLog" (id, "envelopeId", type, data, "userId", "createdAt") values ('rsstv30_${id}', '${id}', 'REVALLE_MOVED_TO_UNIT', '${payload}'::jsonb, ${adminId}, now())`,
    );
  }

  // Nota que o admin mudou à mão para a unidade B ("Mudar de unidade"): fica.
  const human = await envelope(caio.id, caioTeam, 'levar-mao', 'invoice');

  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', {
      envelopeId: human,
      teamId: units.two.team('Contabilidade'),
    }),
  );

  const preview = await ok(bring(adminCookie, 'query', 'preview'));

  assert.ok(preview.moveCount >= 6, JSON.stringify(preview.moveCount));
  assert.ok(preview.invoiceUnitChangeCount >= 1);
  assert.ok(
    preview.invoiceUnitChangeGroups.some(
      (group) => group.fromUnitName === units.two.name && group.toUnitName === unit.name && group.count === 1,
    ),
    JSON.stringify(preview.invoiceUnitChangeGroups),
  );
  assert.ok(preview.stayByReason.HUMAN_MOVED >= 2);
  assert.ok(preview.stayByReason.ADMIN_PERSONAL >= 1);
  assert.ok(preview.stayByReason.MAYBE_HUMAN_MOVED >= 1);
  assert.ok(preview.maybeHumanMoved.length >= 1);

  // A prévia confirmada com menos notas mudando de unidade do que agora: recusa.
  const stale = await peopleRoute(adminCookie, 'mutation', 'bringDocuments.run', { confirmedInvoiceUnitChanges: 0 });

  assert.equal(stale.status, 409, stale.text);
  assert.ok(stale.text.includes('REVALLE_BRING_PREVIEW_CHANGED'), stale.text);
  assert.ok(preview.stayByReason.SYSTEM >= 1);
  assert.ok(preview.stayByReason.STANDARD_TEMPLATE >= 1);
  assert.ok(preview.stayByReason.NO_STANDARD_TEAM >= 1);
  assert.ok(preview.peopleWithoutTeamCount >= 1);
  assert.equal(teamOf(inOld.bia), unit.old.teamId, 'a prévia não grava');

  // Outra execução em andamento (a trava presa): volta na hora e não faz nada.
  const lock = await holdSql('trava', `select pg_advisory_xact_lock(hashtext('${ORGANIZE_LOCK_KEY}'))`, 4);
  const blocked = await ok(bring(adminCookie, 'mutation', 'run'));

  assert.deepEqual(blocked, { busy: true, moved: 0, failed: 0 });
  await lock.done;

  // A linha de um documento presa por alguns segundos: a execução fica no meio enquanto o Caio envia outro documento.
  const token = await tokenFor(caio, caioTeam);
  const row = await holdSql('linha', `select id from "Envelope" where id = '${inOld.bia}' for update`, 4);
  const running = ok(bring(adminCookie, 'mutation', 'run'));
  const sent = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `times-no-meio-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE] times no meio ${RUN}`,
      apiToken: token,
    }),
  );

  assert.equal(sent.status, 200, sent.text);

  const recipients = await distribute(sent.id, { apiToken: token });

  assert.equal(recipients?.length, 1, 'o envio no meio falhou');
  await row.done;

  const result = await running;

  assert.equal(result.busy, false);
  assert.equal(result.failed, 0, JSON.stringify(result));

  // Cada um só para o time do dono.
  assert.equal(teamOf(inOld.bia), unit.team('Vendas'));
  assert.equal(teamOf(inOld.caio), caioTeam);
  assert.equal(teamOf(inOld.duda), unit.team('Frota'));
  assert.equal(teamOf(outside), eduTeam, 'unidade em que o dono não está: a principal');
  assert.equal(teamOf(outsideNote), caioTeam);
  assert.equal(teamOf(personal), eduTeam, 'o espaço pessoal: a principal');
  assert.equal(movedEvents(outsideNote).at(-1).data.origin, 'BRING_TO_TEAM');

  // Ficam: sem time padrão, mudado à mão, modelo do time, documento do sistema; e o que já estava certo.
  assert.equal(teamOf(inOld.noTeam), unit.old.teamId);
  assert.equal(teamOf(human), units.two.team('Contabilidade'));
  assert.equal(teamOf(humanPersonal), units.two.team('Contabilidade'), 'a escolha do admin foi desfeita');
  assert.equal(teamOf(maybeHuman), units.two.team('Vendas'));
  assert.equal(teamOf(maybeCommon), eduTeam);
  assert.equal(teamOf(adminPersonal), personalTeamOf(adminId));
  assert.equal(teamOf(template), unit.team('Vendas'));
  assert.equal(teamOf(docs.representative), unit.old.teamId);
  assert.equal(teamOf(docs.anaDoc), unit.team('TI'));
  assert.equal(teamOf(docs.anaOther), units.two.team('TI'));
  assert.equal(teamsIn(ana.id, unit.organisationId), `${unit.team('TI')}:MEMBER`);

  // O enviado no meio está no time de quem enviou, com o envio feito.
  assert.equal(teamOf(sent.id), caioTeam);
  assert.equal(db(`select status from "Envelope" where id = '${sent.id}'`), 'PENDING');

  const again = await ok(bring(adminCookie, 'mutation', 'run'));

  assert.deepEqual(again, { busy: false, moved: 0, failed: 0 });
  assert.equal((await ok(bring(adminCookie, 'query', 'preview'))).moveCount, 0);
});

sessionTest(
  'navegador: times padrão, unidade, Pessoas, Editar, "Levar" e "Suas unidades" a 1280 e 390 px',
  async (t) => {
    if (!hasPlaywrightImage()) {
      t.skip(`imagem ${PLAYWRIGHT_IMAGE} ausente no Docker (docker pull ${PLAYWRIGHT_IMAGE})`);

      return;
    }

    const unit = units.two;
    const [placeA, placeB, chooser] = [await account('tela-a'), await account('tela-b'), await account('tela-c')];
    const noTeam = await account('tela-d');

    for (const person of [placeA, placeB, chooser]) {
      placeBySql(person.id, unit.organisationId, unit.old.teamId);
      confirmedBefore(person.id, unit.organisationId, 'Compras Antigo');
    }

    await envelope(placeA.id, unit.old.teamId, 'tela-nota', 'invoice');
    await envelope(noTeam.id, unit.old.teamId, 'tela-sem-time');
    // Uma nota de quem já tem time, numa unidade em que não está: aparece à parte na prévia do "Levar".
    await envelope(people.caio.id, unit.team('Vendas'), 'tela-muda-unidade', 'invoice');
    db(
      `insert into "ApiToken" (name, token, "userId", "teamId") values ('Integração antiga', 'rsstela_${RUN}', ${adminId}, ${unit.old.teamId})`,
    );
    await ensureStandardTeams(adminCookie);

    const browser = await runBrowserScript({
      script: 'standard-teams.browser.mjs',
      payload: {
        baseUrl: BASE_URL,
        adminCookie,
        organisationId: unit.organisationId,
        oldTeamName: 'Compras Antigo',
        placeEmails: [placeA.email, placeB.email],
        chooserCookie: chooser.cookie,
      },
      shotDir: process.env.REVSIGN_TIMES_SHOTS,
      timeout: 300_000,
    });

    t.diagnostic(browser.stdout);
    assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
  },
);
