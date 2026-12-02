// v.30: "Reparar a mudança de 01/12" (`revalle.people.repairSweep.{preview,run}`).
//   - quem não é admin: 403; sem sessão: 401;
//   - com a trava do "Organizar pelo RH" presa (outra execução), o reparo volta com `busy` e não faz nada;
//   - a varrida da v.27–v.29 reproduzida por SQL (com um documento do representante gravado, como em produção): os
//     documentos e uma nota com duas versões de três pessoas no time "Estágio" de uma unidade C, com o evento
//     REVALLE_MOVED_TO_UNIT de saída do espaço pessoal; a prévia conta por time e por pessoa e não grava nada;
//   - reparar: cada documento volta ao espaço pessoal do dono (a nota com as duas versões juntas), sem pasta, com um
//     REVALLE_MOVE_REVERTED ("reparo 01/12"); ficam o documento já na unidade principal do dono e a nota que o admin
//     mudou depois ("Mudar de unidade"); rodar de novo: 0;
//   - depois, o mover do espaço pessoal (o mesmo passo 2 do "Organizar pelo RH", `executeMoves` com o destino estrito)
//     leva cada um para a unidade principal do dono; quem não tem unidade principal fica no pessoal. Aqui ele roda pelo
//     Editar de cada pessoa: o botão "Organizar pelo RH" reorganiza o banco inteiro do hml (coberto em
//     organize-by-hr.test.mjs).
//
// Montagem como `invoice-move-unit`: organizações e times pelas rotas do upstream; marca de unidade, escopo, time e dono
// do envelope, ligação das versões, o contrato de teste e os eventos da varrida por SQL. O contrato é apagado no fim.
//
// Sessões: REVSIGN_USER_* (usuário comum) e REVSIGN_ADMIN_* (admin). As contas desta suíte nascem pelo cadastro.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  createConfirmedAccount,
  createEnvelope,
  db,
  disableLegacyUnitScope,
  distribute,
  ensureInvoiceAccounts,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

disableLegacyUnitScope();

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Reparo-${RUN}-Senha1`;
const ORGANIZE_LOCK_KEY = 'revalle:people:organize-by-hr';

const data = (res) => res.body?.result?.data?.json;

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

const repair = (cookie, kind, name) => trpcAs(cookie, kind, `revalle.people.repairSweep.${name}`, undefined);

const createUnit = async (label, teamName) => {
  const name = `Reparo ${label} ${RUN}`;
  const created = await trpcAs(adminCookie, 'mutation', 'organisation.create', { name });

  assert.equal(created.status, 200, created.text);

  const organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);
  const teamUrl = `reparo-${label.toLowerCase()}-${RUN}`;
  const team = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId,
    teamName,
    teamUrl,
    inheritMembers: true,
  });

  assert.equal(team.status, 200, team.text);
  db(
    `insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE REPARO ${label} ${RUN}')`,
  );

  return { organisationId, name, teamName, teamId: Number(db(`select id from "Team" where url = '${teamUrl}'`)) };
};

const personalTeamOf = (userId) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${userId} and t.url not like 'contratos-colab-%' order by t.id limit 1`,
    ),
  );

const saveIn = (account, unit) =>
  ok(
    trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
      userId: account.id,
      primaryOrganisationId: unit.organisationId,
      units: [{ organisationId: unit.organisationId, teams: [{ teamId: unit.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

// Documento enviado pela API. `invoice`: marcado como nota fiscal pelo admin num time de unidade antes. Termina no
// espaço pessoal do dono (como antes da v.27), numa pasta.
const personalEnvelope = async (account, label, { invoice = false } = {}) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `reparo-${label}-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE${invoice ? ' NF' : ''}] reparo ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);
  await distribute(created.id);

  if (invoice) {
    db(`update "Envelope" set "teamId" = ${units.A.teamId} where id = '${created.id}'`);

    const marked = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: created.id });

    assert.equal(marked.status, 200, marked.text);
  }

  const folderId = `rsrepf_${label}_${RUN}`;

  db(
    `insert into "Folder" (id, name, "userId", "teamId", type) values ('${folderId}', 'Pasta reparo', ${account.id}, ${personalTeamOf(account.id)}, 'DOCUMENT')`,
  );
  db(
    `update "Envelope" set "teamId" = ${personalTeamOf(account.id)}, "userId" = ${account.id}, "folderId" = '${folderId}' where id = '${created.id}'`,
  );

  return created.id;
};

// A varrida da v.27–v.29, por SQL: o envelope sai do espaço pessoal do dono para `team`, com o evento de saída.
const sweep = (envelopeId, account, team, unitName) => {
  const fromTeamId = personalTeamOf(account.id);
  const payload = JSON.stringify({
    fromTeamId,
    fromTeamName: 'Equipe pessoal',
    toTeamId: team.teamId,
    toTeamName: team.teamName,
    toUnitName: unitName,
    movedByUserId: adminId,
  }).replaceAll("'", "''");

  db(`update "Envelope" set "teamId" = ${team.teamId} where id = '${envelopeId}'`);
  db(
    `insert into "DocumentAuditLog" (id, "envelopeId", type, data, "userId", "createdAt") values ('rsrepl_${envelopeId}', '${envelopeId}', 'REVALLE_MOVED_TO_UNIT', '${payload}'::jsonb, ${adminId}, now() - interval '1 day')`,
  );
};

const envelopeRow = (id) => {
  const [teamId, folderId] = db(`select "teamId" || '|' || coalesce("folderId", '') from "Envelope" where id = '${id}'`)
    .split('|')
    .map((value) => value.trim());

  return { teamId: Number(teamId), folderId: folderId || null };
};

const revertedEvents = (id) =>
  JSON.parse(
    db(
      `select coalesce(json_agg(json_build_object('data', data, 'userId', "userId") order by "createdAt"), '[]') from "DocumentAuditLog" where "envelopeId" = '${id}' and type = 'REVALLE_MOVE_REVERTED'`,
    ),
  );

// Prende a trava do "Organizar pelo RH" numa sessão do psql à parte por alguns segundos (como outra execução).
const holdOrganizeLock = async (seconds) => {
  const marker = `rsrep-lock-${RUN}`;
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
      `/* ${marker} */ select pg_advisory_xact_lock(hashtext('${ORGANIZE_LOCK_KEY}')); select pg_sleep(${seconds});`,
    ],
    { stdio: 'ignore' },
  );
  const done = new Promise((resolve) => child.on('exit', resolve));

  for (let attempt = 0; attempt < 50; attempt++) {
    const held = db(
      `select count(*) from pg_stat_activity where query like '%${marker}%' and query not like '%pg_stat_activity%' and wait_event = 'PgSleep'`,
    );

    if (held === '1') {
      return { done };
    }

    await sleep(100);
  }

  throw new Error('a trava de teste não foi presa');
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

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

  units.A = await createUnit('A', 'Time A');
  units.B = await createUnit('B', 'Time B');
  units.C = await createUnit('C', 'Estágio');

  // Como em produção: um documento do representante gravado (a condição do erro).
  contractRowId = `rsrepcc_${RUN}`;
  db(
    `insert into "RevalleCollaboratorContract" (id, "createdById", "representativeEnvelopeId", "updatedAt") values ('${contractRowId}', ${adminId}, 'rsreprep_${RUN}', now())`,
  );

  for (const label of ['a', 'b', 'sem']) {
    people[label] = await createConfirmedAccount({
      email: `reparo-${label}-${RUN}@revalle.com.br`,
      name: `Reparo ${label}`,
      password: PASSWORD,
    });
  }

  await saveIn(people.a, units.A);
  await saveIn(people.b, units.B);

  docs.a = await personalEnvelope(people.a, 'a');
  docs.v1 = await personalEnvelope(people.a, 'v1', { invoice: true });
  docs.v2 = await personalEnvelope(people.a, 'v2', { invoice: true });
  db(
    `update "RevalleInvoiceClassification" set "supersededByEnvelopeId" = '${docs.v2}', "financeStatus" = 'SUPERSEDED', "supersededAt" = now() where "envelopeId" = '${docs.v1}'`,
  );
  db(
    `update "RevalleInvoiceClassification" set "previousEnvelopeId" = '${docs.v1}', version = 2 where "envelopeId" = '${docs.v2}'`,
  );
  db(`update "Envelope" set "deletedAt" = now() where id = '${docs.v1}'`);
  docs.b = await personalEnvelope(people.b, 'b');
  docs.sem = await personalEnvelope(people.sem, 'sem');
  docs.bOk = await personalEnvelope(people.b, 'b-certo');
  docs.human = await personalEnvelope(people.a, 'mao', { invoice: true });

  for (const [key, account] of [
    ['a', people.a],
    ['v1', people.a],
    ['v2', people.a],
    ['b', people.b],
    ['sem', people.sem],
    ['human', people.a],
  ]) {
    sweep(docs[key], account, units.C, units.C.name);
  }

  // Já no lugar certo: foi para a unidade principal do dono.
  sweep(docs.bOk, people.b, units.B, units.B.name);

  // O admin mudou a nota depois, à mão: o reparo não mexe.
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', { envelopeId: docs.human, teamId: units.B.teamId }),
  );
});

sessionTest('quem não é admin: 403; sem sessão: 401', async () => {
  assert.equal((await repair(userCookie, 'query', 'preview')).status, 403);
  assert.equal((await repair(userCookie, 'mutation', 'run')).status, 403);
  assert.equal((await repair('', 'query', 'preview')).status, 401);
  assert.equal((await repair('', 'mutation', 'run')).status, 401);

  assert.equal(envelopeRow(docs.a).teamId, units.C.teamId, 'o documento voltou sem o admin');
});

sessionTest('com o Organizar pelo RH em andamento, o reparo volta com busy e não faz nada', async () => {
  const { done } = await holdOrganizeLock(10);
  const blocked = await ok(repair(adminCookie, 'mutation', 'run'));

  assert.deepEqual(blocked, { busy: true, reverted: 0, failed: 0 });
  assert.equal(envelopeRow(docs.a).teamId, units.C.teamId);
  await done;
});

sessionTest('a prévia conta por time e por pessoa e não grava nada', async () => {
  const preview = await ok(repair(adminCookie, 'query', 'preview'));

  assert.ok(preview.revertCount >= 5, JSON.stringify(preview));

  const estagio = preview.byTeam.find((team) => team.teamId === units.C.teamId);

  assert.deepEqual(estagio, { teamId: units.C.teamId, unitName: units.C.name, teamName: 'Estágio', count: 5 });

  if (preview.ownerCount <= preview.owners.length) {
    const byId = new Map(preview.owners.map((owner) => [owner.userId, owner]));

    assert.equal(byId.get(people.a.id)?.count, 3);
    assert.equal(byId.get(people.b.id)?.count, 1);
    assert.equal(byId.get(people.sem.id)?.count, 1);
    assert.equal(byId.get(people.a.id)?.email, people.a.email);
  }

  assert.ok(preview.skipped.humanMoved >= 1, JSON.stringify(preview.skipped));
  assert.equal(envelopeRow(docs.a).teamId, units.C.teamId, 'a prévia mexeu no documento');
  assert.equal(revertedEvents(docs.a).length, 0);
});

sessionTest(
  'reparar: cada um volta ao espaço pessoal do dono; o certo e o mudado à mão ficam; de novo, 0',
  async () => {
    const result = await ok(repair(adminCookie, 'mutation', 'run'));

    assert.equal(result.busy, false);
    assert.ok(result.reverted >= 5, JSON.stringify(result));
    assert.equal(result.failed, 0, JSON.stringify(result));

    for (const [key, account] of [
      ['a', people.a],
      ['v1', people.a],
      ['v2', people.a],
      ['b', people.b],
      ['sem', people.sem],
    ]) {
      assert.deepEqual(envelopeRow(docs[key]), { teamId: personalTeamOf(account.id), folderId: null }, key);

      const events = revertedEvents(docs[key]);

      assert.equal(events.length, 1, `${key}: ${JSON.stringify(events)}`);
      assert.equal(events[0].userId, adminId);
      assert.equal(events[0].data.fromTeamId, units.C.teamId);
      assert.equal(events[0].data.fromUnitName, units.C.name);
      assert.equal(events[0].data.toTeamId, personalTeamOf(account.id));
      assert.equal(events[0].data.reason, 'reparo 01/12');
    }

    assert.equal(envelopeRow(docs.bOk).teamId, units.B.teamId, 'o documento já no lugar certo voltou');
    assert.equal(envelopeRow(docs.human).teamId, units.B.teamId, 'a nota mudada à mão voltou');
    assert.equal(revertedEvents(docs.human).length, 0);

    const again = await ok(repair(adminCookie, 'mutation', 'run'));

    assert.deepEqual(again, { busy: false, reverted: 0, failed: 0 });
    assert.equal(revertedEvents(docs.a).length, 1);
  },
);

sessionTest('depois do reparo, o mover do espaço pessoal leva cada um para a unidade principal do dono', async () => {
  const savedA = await saveIn(people.a, units.A);
  const savedB = await saveIn(people.b, units.B);

  assert.equal(savedA.moved, 3, JSON.stringify(savedA));
  assert.equal(savedB.moved, 1, JSON.stringify(savedB));

  for (const key of ['a', 'v1', 'v2']) {
    assert.equal(envelopeRow(docs[key]).teamId, units.A.teamId, key);
  }

  assert.equal(envelopeRow(docs.b).teamId, units.B.teamId);
  // Sem unidade principal: fica no espaço pessoal (nada vai para uma unidade qualquer).
  assert.equal(envelopeRow(docs.sem).teamId, personalTeamOf(people.sem.id));

  // No lugar certo: o reparo não os devolve de novo.
  const preview = await ok(repair(adminCookie, 'query', 'preview'));

  assert.ok(!preview.byTeam.some((team) => team.teamId === units.A.teamId), JSON.stringify(preview.byTeam));
});
