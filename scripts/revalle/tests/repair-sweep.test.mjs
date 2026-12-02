// v.30: "Reparar a mudança de 01/12" (`revalle.people.repairSweep.{preview,run}`).
//   - quem não é admin: 403; sem sessão: 401;
//   - com a trava do "Organizar pelo RH" presa (outra execução), o reparo volta com `busy` e não faz nada;
//   - a varrida da v.27–v.29 reproduzida por SQL (com um documento do representante gravado, como em produção): os
//     documentos de quatro pessoas (uma nota com duas versões) no time "Estágio" de uma unidade C, num lote só (mesmo
//     destino, mesmo admin, eventos a 700 ms um do outro), com o evento REVALLE_MOVED_TO_UNIT de saída do pessoal; a prévia
//     conta por time e por pessoa, mostra quem fica no pessoal depois do Organizar e não grava nada;
//   - C1: quem é da própria unidade C, mas do time Vendas, também volta (e depois vai para C · Vendas);
//   - C2: ficam o mover de um dono só (minutos depois, para o mesmo time), o evento já gravado pela v.30 (marca `v`), o
//     "Mudar de unidade" de uma nota do espaço pessoal para uma unidade que não é a principal, a nota mudada à mão
//     depois e o documento já no time estrito do dono;
//   - I3: uma versão nova ligada a uma nota da varrida no meio do reparo (uma sessão do psql segura a linha e liga a
//     versão): a cadeia não é separada (não volta nada dela, conta como falha) e, na próxima execução, fica (conflito);
//   - reparar: cada documento volta ao espaço pessoal do dono (a nota com as duas versões juntas), sem pasta, com um
//     REVALLE_MOVE_REVERTED ("reparo 01/12"); rodar de novo: 0;
//   - depois, o mover do espaço pessoal (o mesmo passo 2 do "Organizar pelo RH", `executeMoves` com o destino estrito)
//     leva cada um para o time estrito do dono; quem não tem unidade principal fica no pessoal. Aqui ele roda pelo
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

const saveIn = (account, unit, teamId = unit.teamId) =>
  ok(
    trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
      userId: account.id,
      primaryOrganisationId: unit.organisationId,
      units: [{ organisationId: unit.organisationId, teams: [{ teamId }] }],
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

// O começo do lote da varrida. Os eventos de uma gravação não têm o mesmo instante exato: cada `sweep` do lote fica
// `SWEEP_STEP_MS` depois do anterior (milissegundos a segundos, sempre menos de 10 s entre dois seguidos).
let sweepAt;
let sweepStep = 0;
const SWEEP_STEP_MS = 700;

// A varrida da v.27–v.29, por SQL: o envelope sai do espaço pessoal do dono para `team`, com o evento de saída.
// `at`: um instante fora do lote (o padrão é o próximo instante do lote); `extra`: campos a mais (ex.: a marca `v`).
const sweep = (envelopeId, account, team, unitName, { at, extra = {}, suffix = '' } = {}) => {
  const stampSql = at
    ? `'${at}'::timestamp`
    : `'${sweepAt}'::timestamp + interval '${SWEEP_STEP_MS * sweepStep++} milliseconds'`;

  const fromTeamId = personalTeamOf(account.id);
  const payload = JSON.stringify({
    fromTeamId,
    fromTeamName: 'Equipe pessoal',
    toTeamId: team.teamId,
    toTeamName: team.teamName,
    toUnitName: unitName,
    movedByUserId: adminId,
    ...extra,
  }).replaceAll("'", "''");

  db(`update "Envelope" set "teamId" = ${team.teamId} where id = '${envelopeId}'`);
  db(
    `insert into "DocumentAuditLog" (id, "envelopeId", type, data, "userId", "createdAt") values ('rsrepl_${envelopeId}${suffix}', '${envelopeId}', 'REVALLE_MOVED_TO_UNIT', '${payload}'::jsonb, ${adminId}, ${stampSql})`,
  );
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

// I3: uma sessão do psql à parte trava a classificação de `heldId` (a primeira trava da nova versão), espera `seconds` e só então liga `nextId` como versão nova
// dela (como uma "Corrigir conta" no meio do reparo). Devolve quando a sessão já está esperando.
const raceNewVersion = async (heldId, nextId, seconds) => {
  const marker = `rsrep-race-${RUN}`;
  const sql = [
    `/* ${marker} */ begin`,
    `select "envelopeId" from "RevalleInvoiceClassification" where "envelopeId" = '${heldId}' for update`,
    `select pg_sleep(${seconds})`,
    `update "RevalleInvoiceClassification" set "supersededByEnvelopeId" = '${nextId}' where "envelopeId" = '${heldId}'`,
    `update "RevalleInvoiceClassification" set "previousEnvelopeId" = '${heldId}', version = 3 where "envelopeId" = '${nextId}'`,
    'commit',
  ].join('; ');
  const child = spawn(
    'docker',
    ['exec', 'revsign-hml-database-1', 'psql', '-U', 'documenso', '-d', 'documenso', '-At', '-c', sql],
    { stdio: 'ignore' },
  );
  const done = new Promise((resolve) => child.on('exit', resolve));

  for (let attempt = 0; attempt < 50; attempt++) {
    const waiting = db(
      `select count(*) from pg_stat_activity where query like '%${marker}%' and query not like '%pg_stat_activity%' and wait_event = 'PgSleep'`,
    );

    if (waiting === '1') {
      return { done };
    }

    await sleep(100);
  }

  throw new Error('a sessão da versão nova não começou');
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

  // v.32: as pessoas ficam num time padrão ("Vendas"; o Editar recusa o resto). "Estágio" é um time antigo, como em produção.
  units.A = await createUnit('A', 'Vendas');
  units.B = await createUnit('B', 'Vendas');
  units.C = await createUnit('C', 'Estágio');

  // C1: outro time na unidade C (a pessoa "com" é de C · Vendas; a varrida foi para C · Estágio).
  // O endereço do time tem no máximo 30 caracteres.
  const comercialUrl = `reparo-cc-${RUN}`;
  const comercial = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId: units.C.organisationId,
    teamName: 'Comercial',
    teamUrl: comercialUrl,
    inheritMembers: true,
  });

  assert.equal(comercial.status, 200, comercial.text);
  units.C.comercialTeamId = Number(db(`select id from "Team" where url = '${comercialUrl}'`));
  // v.32: numa unidade, a rota recusa criar time com nome da lista central; aqui o time vira "Vendas" por SQL.
  db(`update "Team" set name = 'Vendas' where id = ${units.C.comercialTeamId}`);

  // Como em produção: um documento do representante gravado (a condição do erro).
  contractRowId = `rsrepcc_${RUN}`;
  db(
    `insert into "RevalleCollaboratorContract" (id, "createdById", "representativeEnvelopeId", "updatedAt") values ('${contractRowId}', ${adminId}, 'rsreprep_${RUN}', now())`,
  );

  for (const label of ['a', 'b', 'sem', 'com']) {
    people[label] = await createConfirmedAccount({
      email: `reparo-${label}-${RUN}@revalle.com.br`,
      name: `Reparo ${label}`,
      password: PASSWORD,
    });
  }

  await saveIn(people.a, units.A);
  await saveIn(people.b, units.B);
  await saveIn(people.com, units.C, units.C.comercialTeamId);

  sweepAt = db(`select to_char(now() - interval '1 day', 'YYYY-MM-DD HH24:MI:SS.MS')`);

  // Minutos depois do lote: o mover de um dono só para o mesmo time, pelo mesmo admin.
  const singleAt = db(`select to_char(now() - interval '1 day' + interval '5 minutes', 'YYYY-MM-DD HH24:MI:SS.MS')`);

  docs.a = await personalEnvelope(people.a, 'a');
  docs.v1 = await personalEnvelope(people.a, 'v1', { invoice: true });
  docs.v2 = await personalEnvelope(people.a, 'v2', { invoice: true });
  linkVersions(docs.v1, docs.v2);
  db(`update "Envelope" set "deletedAt" = now() where id = '${docs.v1}'`);
  docs.b = await personalEnvelope(people.b, 'b');
  docs.sem = await personalEnvelope(people.sem, 'sem');
  docs.com = await personalEnvelope(people.com, 'com');
  docs.bOk = await personalEnvelope(people.b, 'b-certo');
  docs.human = await personalEnvelope(people.a, 'mao', { invoice: true });
  docs.single = await personalEnvelope(people.a, 'sozinho');
  docs.singleAfter = await personalEnvelope(people.a, 'sozinho-depois');
  docs.v30 = await personalEnvelope(people.b, 'v30');
  docs.adminMove = await personalEnvelope(people.a, 'admin-pessoal', { invoice: true });
  // I3: a nota w1 → w2 de "b" na varrida; w3 vira a versão nova de w2 no meio do reparo.
  docs.w1 = await personalEnvelope(people.b, 'w1', { invoice: true });
  docs.w2 = await personalEnvelope(people.b, 'w2', { invoice: true });
  linkVersions(docs.w1, docs.w2);
  docs.w3 = await personalEnvelope(people.b, 'w3', { invoice: true });

  for (const [key, account] of [
    ['a', people.a],
    ['v1', people.a],
    ['v2', people.a],
    ['b', people.b],
    ['sem', people.sem],
    ['com', people.com],
    ['human', people.a],
    ['w1', people.b],
    ['w2', people.b],
  ]) {
    sweep(docs[key], account, units.C, units.C.name);
  }

  // A versão nova (w3) nasce no time da original, sem evento de mudança.
  db(`update "Envelope" set "teamId" = ${units.C.teamId} where id = '${docs.w3}'`);

  // Já no lugar certo: foi para a unidade principal do dono.
  sweep(docs.bOk, people.b, units.B, units.B.name);

  // C2: mover de um dono só, minutos depois, para o mesmo time da varrida (C · Estágio), pelo mesmo admin.
  sweep(docs.single, people.a, units.C, units.C.name, { at: singleAt });

  // C2: estava na varrida, voltou ao pessoal por fora e saiu de novo sozinho, minutos depois: conta em `notSweep`. (Antes, a
  // conferência de `notSweep` só passava com sobras de outras execuções no banco.)
  sweep(docs.singleAfter, people.a, units.C, units.C.name);
  sweep(docs.singleAfter, people.a, units.C, units.C.name, { at: singleAt, suffix: '_2' });

  // C2: evento já gravado pela v.30 (marca `v`), no mesmo instante e destino do lote da varrida.
  sweep(docs.v30, people.b, units.C, units.C.name, { extra: { v: 30 } });

  // C2: "Mudar de unidade" de uma nota do espaço pessoal para uma unidade que não é a principal (evento da v.30).
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', { envelopeId: docs.adminMove, teamId: units.B.teamId }),
  );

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

sessionTest('a prévia conta por time e por pessoa, mostra quem fica no pessoal e não grava nada', async () => {
  const preview = await ok(repair(adminCookie, 'query', 'preview'));

  assert.ok(preview.revertCount >= 8, JSON.stringify(preview));

  const estagio = preview.byTeam.find((team) => team.teamId === units.C.teamId);

  // a, v1, v2, b, sem, com, w1, w2 (o evento da v.30 e a nota mudada à mão ficam).
  assert.deepEqual(estagio, { teamId: units.C.teamId, unitName: units.C.name, teamName: 'Estágio', count: 8 });
  assert.ok(!preview.byTeam.some((team) => team.teamId === units.B.teamId), JSON.stringify(preview.byTeam));

  if (preview.ownerCount <= preview.owners.length) {
    const byId = new Map(preview.owners.map((owner) => [owner.userId, owner]));

    assert.equal(byId.get(people.a.id)?.count, 3);
    assert.equal(byId.get(people.b.id)?.count, 3);
    assert.equal(byId.get(people.sem.id)?.count, 1);
    assert.equal(byId.get(people.com.id)?.count, 1);
    assert.equal(byId.get(people.a.id)?.email, people.a.email);
  }

  // Sem unidade principal: volta e fica no pessoal depois do Organizar (o TI acerta em Editar).
  assert.ok(preview.staysPersonalCount >= 1, JSON.stringify(preview));

  if (preview.staysPersonalOwnerCount <= preview.staysPersonalOwners.length) {
    const staying = preview.staysPersonalOwners.map((owner) => owner.userId);

    assert.ok(staying.includes(people.sem.id), JSON.stringify(staying));
    assert.ok(!staying.includes(people.com.id), JSON.stringify(staying));
  }

  assert.ok(preview.skipped.humanMoved >= 1, JSON.stringify(preview.skipped));
  assert.ok(preview.skipped.notSweep >= 1, JSON.stringify(preview.skipped));
  assert.equal(envelopeRow(docs.a).teamId, units.C.teamId, 'a prévia mexeu no documento');
  assert.equal(revertedEvents(docs.a).length, 0);
});

sessionTest(
  'reparar: cada um volta ao pessoal do dono; o que não é da varrida fica; versão nova no meio não separa',
  async () => {
    // I3: no meio do reparo, w3 vira a versão nova de w2 (a sessão segura a linha de w2 e liga depois). O reparo lê o
    // plano sem esperar a trava da linha; ao travar a cadeia de w, espera, lê de novo e recusa (REVALLE_MOVE_RACE), ou
    // estoura o tempo da transação: nos dois casos a cadeia conta como falha e não é separada.
    const { done } = await raceNewVersion(docs.w2, docs.w3, 6);
    const result = await ok(repair(adminCookie, 'mutation', 'run'));

    await done;

    assert.equal(result.busy, false);
    assert.ok(result.reverted >= 6, JSON.stringify(result));
    assert.ok(result.failed >= 2, `a cadeia que ganhou versão no meio não falhou: ${JSON.stringify(result)}`);

    for (const [key, account] of [
      ['a', people.a],
      ['v1', people.a],
      ['v2', people.a],
      ['b', people.b],
      ['sem', people.sem],
      ['com', people.com],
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

    // I3: a cadeia não foi separada.
    for (const key of ['w1', 'w2', 'w3']) {
      assert.equal(envelopeRow(docs[key]).teamId, units.C.teamId, key);
      assert.equal(revertedEvents(docs[key]).length, 0, key);
    }

    // C2 e o que já estava certo: nada volta.
    assert.equal(envelopeRow(docs.bOk).teamId, units.B.teamId, 'o documento já no lugar certo voltou');
    assert.equal(envelopeRow(docs.single).teamId, units.C.teamId, 'o mover de um dono só voltou');
    assert.equal(envelopeRow(docs.v30).teamId, units.C.teamId, 'o evento da v.30 voltou');
    assert.equal(envelopeRow(docs.adminMove).teamId, units.B.teamId, 'o "Mudar de unidade" do pessoal voltou');
    assert.equal(envelopeRow(docs.human).teamId, units.B.teamId, 'a nota mudada à mão voltou');

    assert.equal(envelopeRow(docs.singleAfter).teamId, units.C.teamId, 'o que saiu sozinho depois voltou');

    for (const key of ['bOk', 'single', 'singleAfter', 'v30', 'adminMove', 'human']) {
      assert.equal(revertedEvents(docs[key]).length, 0, key);
    }

    // De novo: nada a fazer (a cadeia de w3 agora tem uma versão sem evento num time de unidade: fica, conflito).
    const again = await ok(repair(adminCookie, 'mutation', 'run'));

    assert.deepEqual(again, { busy: false, reverted: 0, failed: 0 });
    assert.equal(revertedEvents(docs.a).length, 1);
    assert.equal(envelopeRow(docs.w1).teamId, units.C.teamId);
  },
);

sessionTest('depois do reparo, o mover do espaço pessoal leva cada um para a unidade principal do dono', async () => {
  const savedA = await saveIn(people.a, units.A);
  const savedB = await saveIn(people.b, units.B);
  const savedCom = await saveIn(people.com, units.C, units.C.comercialTeamId);

  assert.equal(savedA.moved, 3, JSON.stringify(savedA));
  assert.equal(savedB.moved, 1, JSON.stringify(savedB));
  assert.equal(savedCom.moved, 1, JSON.stringify(savedCom));
  // C1: da mesma unidade, mas para o time dela.
  assert.equal(envelopeRow(docs.com).teamId, units.C.comercialTeamId);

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
