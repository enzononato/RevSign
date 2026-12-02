// v.27, Task 4: "Organizar pelo RH" (`revalle.people.organizeByHr.{preview,run}`). Substitui a v.26 "Levar as notas
// antigas" (`units-legacy-invoices`, aposentada; os casos dela estão aqui).
//   - quem não é admin: 403; sem sessão: 401 (prévia e organizar);
//   - a prévia não grava nada (nem membros, nem escolha de unidade, nem documentos);
//   - setor sem time na unidade do RH: a pessoa fica de fora com SETOR_TEAM_NOT_FOUND; sem CPF vinculado: NO_CPF_LINK;
//     com unidade principal mas sem time (escolha da pessoa, "Meu setor não aparece"): NO_TEAM_IN_PRIMARY, o documento
//     fica e a escolha não é tocada (o passo 1 nunca reescreve uma escolha gravada nem põe a pessoa numa unidade);
//   - a conta com CPF vinculado entra como Membro no time do setor da unidade do RH, com a unidade principal
//     (`RevalleUnitChoice`, origem HR_SYNC, sem confirmação); a conta desativada também;
//   - TODO documento e modelo do espaço pessoal (documento comum, nota fiscal, modelo) vai para o time da unidade
//     principal, sem pasta, com um evento REVALLE_MOVED_TO_UNIT por envelope (times e admin, sem e-mail); o Financeiro
//     com escopo na unidade passa a ver a nota levada;
//   - com a trava do banco presa (outra execução em andamento), organizar volta com `busy` e não faz nada; duas chamadas
//     ao mesmo tempo juntas levam exatamente o que a prévia contou, e cada envelope tem um evento só;
//   - uso do sistema: o documento do time "Contratos para colaboradores" (na organização pessoal do admin) nunca sai de
//     lá, mesmo com o dono posto numa unidade, e a prévia o conta em `systemStayCount` (o espaço pessoal da conta de
//     serviço do Patrimônio também: conferido quando NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL aponta para uma conta);
//   - rodar de novo: move 0.
//
// A prévia e o botão valem para o banco inteiro: outras suítes também deixam contas e documentos no espaço pessoal. Por
// isso os números globais são conferidos com "pelo menos" ou pela diferença para uma prévia de antes das contas desta
// suíte, e o resto pelas contas desta suíte.
// ATENÇÃO: esta suíte REORGANIZA O BANCO DO HML. Organizar põe nas unidades toda conta da empresa com CPF vinculado e
// sem escolha, grava a unidade principal (HR_SYNC, sem confirmação) de quem já está em unidades, e leva todo documento e
// modelo do espaço pessoal (de qualquer suíte). Ao terminar, ela desfaz o que fez com as contas que não são dela (as
// contas compartilhadas, como o admin e o usuário das sessões): apaga as escolhas de unidade e as entradas em unidade que
// a execução criou para elas. Os documentos levados de contas de outras suítes NÃO voltam para o pessoal: nenhuma suíte
// pode reaproveitar um documento do espaço pessoal entre execuções.
//
// Base do RH de teste (`revalle/colaboradores/dev-seed.sql`, só leitura):
//   - "Teste Cadastro" (11144477735): Juazeiro, Recursos Humanos, ativo (o CPF dos cadastros de teste);
//   - "Carlos Simulado Lima" (21598467085): Paulo Afonso, Entrega, afastado (nenhuma outra suíte usa; o vínculo é
//     gravado por SQL para a conta desativada).
// O "setor sem time" é montado trocando por SQL, só durante a prévia, o nome do time Entrega de Paulo Afonso.
//
// Os documentos saem pela API com o token padrão (REVSIGN_API_TOKEN), e vão por SQL ao espaço pessoal da conta (dono e
// time), como um documento de antes da v.27. A nota é marcada pelo admin num time de unidade antes (marcar fora de um time
// de unidade é recusado desde a v.26).
//
// Sessões: REVSIGN_USER_* (usuário comum) e REVSIGN_ADMIN_* (admin). As contas desta suíte nascem pelo cadastro.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import './account-autologin.mjs';
import {
  appContainerEnv,
  assertNoPaidGeminiCalls,
  createConfirmedAccount,
  createEnvelope,
  db,
  disableAutoUnitChoice,
  disableLegacyUnitScope,
  distribute,
  ensureInvoiceAccounts,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

disableAutoUnitChoice();

disableLegacyUnitScope();

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Organizar-${RUN}-Senha1`;
const LEFT_PEOPLE_LIMIT = 20;
const CARLOS_CPF = '21598467085';

const data = (res) => res.body?.result?.data?.json;

let userCookie;
let adminCookie;
let adminId;
let juazeiro;
let pauloAfonso;
let placed;
let disabled;
let noLink;
let finance;
let noTeamChoice;
let contractTeamId;
let patrimonio;
let baseline;
let snapshot;
const docs = {};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());

const organize = (cookie, kind, name) => trpcAs(cookie, kind, `revalle.people.organizeByHr.${name}`, undefined);

const preview = async () => {
  const res = await organize(adminCookie, 'query', 'preview');

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const run = async () => {
  const res = await organize(adminCookie, 'mutation', 'run');

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

// Unidade padrão (as 7 nascem de "Criar as 7 unidades", idempotente) e o time do setor (criado se ainda não existir).
const unitWithTeam = async (hrUnitName, teamName) => {
  const organisationId = db(`select "organisationId" from "RevalleUnit" where "hrUnitName" = ${sqlText(hrUnitName)}`);

  assert.ok(organisationId, `unidade ${hrUnitName} não existe`);

  const findTeam = () =>
    db(
      `select id from "Team" where "organisationId" = '${organisationId}' and lower(name) = lower(${sqlText(teamName)}) order by id limit 1`,
    );

  if (!findTeam()) {
    const created = await trpcAs(adminCookie, 'mutation', 'revalle.units.createTeam', {
      organisationId,
      name: teamName,
    });

    assert.equal(created.status, 200, created.text);
  }

  return { organisationId, teamId: Number(findTeam()) };
};

const personalTeamOf = (userId) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${userId} order by t.id limit 1`,
    ),
  );

// Envelope criado com o token padrão e levado por SQL ao espaço pessoal da conta (dono e time), como antes da v.27.
// `kind`: 'doc' (enviado), 'invoice' (enviado e marcado como nota fiscal num time de unidade) ou 'template'.
const personalEnvelope = async (account, label, kind, { folder = false } = {}) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `organizar-${label}-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE${kind === 'invoice' ? ' NF' : ''}] organizar ${label} ${RUN}`,
      type: kind === 'template' ? 'TEMPLATE' : 'DOCUMENT',
    }),
  );

  assert.equal(created.status, 200, created.text);

  if (kind !== 'template') {
    await distribute(created.id);
  }

  if (kind === 'invoice') {
    db(`update "Envelope" set "teamId" = ${juazeiro.teamId} where id = '${created.id}'`);

    const marked = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: created.id });

    assert.equal(marked.status, 200, marked.text);
  }

  db(
    `update "Envelope" set "teamId" = ${account.personalTeamId}, "userId" = ${account.id}, "folderId" = null where id = '${created.id}'`,
  );

  if (folder) {
    const folderId = `rsorgf_${label}_${RUN}`;

    db(
      `insert into "Folder" (id, name, "userId", "teamId", type) values ('${folderId}', 'Pasta organizar', ${account.id}, ${account.personalTeamId}, 'DOCUMENT')`,
    );
    db(`update "Envelope" set "folderId" = '${folderId}' where id = '${created.id}'`);
  }

  return created.id;
};

// O time "Contratos para colaboradores" do admin (na organização pessoal dele). A suíte do contrato o cria pela tela;
// rodando esta sozinha, o time nasce aqui como o contrato faz (sem herdar membros) e ganha o endereço reservado por SQL
// (a rota recusa o prefixo `contratos-colab-`).
const contractTeam = async () => {
  const url = `contratos-colab-${adminId}`;
  const existing = db(`select id from "Team" where url = '${url}'`);

  if (existing) {
    return Number(existing);
  }

  const organisationId = db(
    `select id from "Organisation" where type = 'PERSONAL' and "ownerUserId" = ${adminId} order by "createdAt" limit 1`,
  );
  const scratchUrl = `rsorgct-${RUN}`;
  const created = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId,
    teamName: 'Contratos para colaboradores',
    teamUrl: scratchUrl,
    inheritMembers: false,
  });

  assert.equal(created.status, 200, created.text);
  db(`update "Team" set url = '${url}' where url = '${scratchUrl}'`);

  return Number(db(`select id from "Team" where url = '${url}'`));
};

const envelopeRow = (id) => {
  const [teamId, folderId] = db(`select "teamId" || '|' || coalesce("folderId", '') from "Envelope" where id = '${id}'`)
    .split('|')
    .map((value) => value.trim());

  return { teamId: Number(teamId), folderId: folderId || null };
};

const movedEvents = (id) =>
  JSON.parse(
    db(
      `select coalesce(json_agg(json_build_object('data', data, 'userId', "userId") order by "createdAt"), '[]') from "DocumentAuditLog" where "envelopeId" = '${id}' and type = 'REVALLE_MOVED_TO_UNIT'`,
    ),
  );

const choiceOf = (userId) => {
  const row = db(
    `select json_build_object('primary', "primaryOrganisationId", 'setor', setor, 'source', source, 'confirmedAt', "confirmedAt") from "RevalleUnitChoice" where "userId" = ${userId}`,
  );

  return row ? JSON.parse(row) : null;
};

const teamRoleOf = (userId, teamId) =>
  db(
    `select tg."teamRole" from "TeamGroup" tg
       join "OrganisationGroupMember" ogm on ogm."groupId" = tg."organisationGroupId"
       join "OrganisationMember" om on om.id = ogm."organisationMemberId"
     where tg."teamId" = ${teamId} and om."userId" = ${userId} limit 1`,
  ) || null;

const isOrgMember = (userId, organisationId) =>
  db(
    `select count(*) from "OrganisationMember" where "userId" = ${userId} and "organisationId" = '${organisationId}'`,
  ) === '1';

const financeIds = async () => {
  const res = await trpcAs(finance.cookie, 'query', 'revalle.invoice.find', { from: today(), perPage: 100 });

  assert.equal(res.status, 200, res.text);

  return new Set(data(res).data.map((row) => row.id));
};

const ORGANIZE_LOCK_KEY = 'revalle:people:organize-by-hr';

// Prende a trava do "Organizar pelo RH" numa sessão do psql à parte (como outra execução em andamento) por alguns
// segundos. Devolve a promessa do fim dessa sessão.
const holdOrganizeLock = async (seconds) => {
  const marker = `rsorg-lock-${RUN}`;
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
      // Num objeto: devolver a promessa direto faria o `await` esperar a trava soltar.
      return { done };
    }

    await sleep(100);
  }

  throw new Error('a trava de teste não foi presa');
};

// As contas desta suíte: o que a execução grava para elas é conferido e fica.
const ownAccountIds = () =>
  [placed, disabled, noLink, finance, noTeamChoice].filter(Boolean).map((account) => account.id);

const takeSnapshot = () => {
  snapshot = { choices: `rsorg_snap_choice_${RUN}`, members: `rsorg_snap_member_${RUN}` };
  db(`create table "${snapshot.choices}" as select "userId" from "RevalleUnitChoice"`);
  db(
    `create table "${snapshot.members}" as select om.id from "OrganisationMember" om join "RevalleUnit" u on u."organisationId" = om."organisationId"`,
  );
};

after(() => {
  if (!snapshot) {
    return;
  }

  const own = ownAccountIds().join(',') || '0';

  db(
    `delete from "RevalleUnitChoice" where "userId" not in (select "userId" from "${snapshot.choices}") and "userId" not in (${own})`,
  );
  db(
    `delete from "OrganisationMember" om using "RevalleUnit" u where u."organisationId" = om."organisationId" and om.id not in (select id from "${snapshot.members}") and om."userId" not in (${own})`,
  );
  db(`drop table if exists "${snapshot.choices}"; drop table if exists "${snapshot.members}"`);
});

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);
  adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  await ensureInvoiceAccounts(adminCookie);

  const defaults = await trpcAs(adminCookie, 'mutation', 'revalle.units.createDefaults', undefined);

  assert.equal(defaults.status, 200, defaults.text);
  assert.equal(data(defaults).hrAvailable, true, 'a base do RH de teste precisa responder');

  juazeiro = await unitWithTeam('Juazeiro', 'Recursos Humanos');
  pauloAfonso = await unitWithTeam('Paulo Afonso', 'Entrega');

  // Antes das contas desta suíte: a diferença para esta prévia é o que elas mudaram.
  baseline = await preview();

  // Ordem: cada cadastro solta o vínculo do CPF "Teste Cadastro" da conta anterior; `placed` é a última e fica com ele.
  disabled = await createConfirmedAccount({
    email: `organizar-desativada-${RUN}@revalle.com.br`,
    name: 'Organizar Desativada',
    password: PASSWORD,
    unitChoice: false,
  });
  noTeamChoice = await createConfirmedAccount({
    email: `organizar-sem-time-${RUN}@revalle.com.br`,
    name: 'Organizar Sem Time',
    password: PASSWORD,
    unitChoice: false,
  });
  noLink = await createConfirmedAccount({
    email: `organizar-sem-cpf-${RUN}@revalle.com.br`,
    name: 'Organizar Sem CPF',
    password: PASSWORD,
    unitChoice: false,
  });
  finance = await createConfirmedAccount({
    email: `organizar-fin-${RUN}@revalle.com.br`,
    name: 'Organizar Financeiro',
    password: PASSWORD,
    unitChoice: false,
  });
  placed = await createConfirmedAccount({
    email: `organizar-rh-${RUN}@revalle.com.br`,
    name: 'Organizar Pelo RH',
    password: PASSWORD,
    unitChoice: false,
  });

  for (const account of [disabled, noLink, finance, noTeamChoice]) {
    db(`delete from "RevalleEmailLink" where email = '${account.email}'`);
  }

  // A conta desativada: vínculo com o colaborador de Paulo Afonso (só no banco do RevSign; o RH não é tocado).
  db(`delete from "RevalleEmailLink" where cpf = '${CARLOS_CPF}'`);
  db(`insert into "RevalleEmailLink" (id, email, cpf) values ('rsorgl_${RUN}', '${disabled.email}', '${CARLOS_CPF}')`);
  db(`update "User" set disabled = true where id = ${disabled.id}`);

  // Já escolheu: Juazeiro como unidade principal e "Meu setor não aparece" (sem time, fora da unidade).
  db(
    `insert into "RevalleUnitChoice" ("userId", "primaryOrganisationId", setor, "noTeam", source, "confirmedAt", "updatedAt") values (${noTeamChoice.id}, '${juazeiro.organisationId}', null, true, 'SELF', now(), now())`,
  );

  for (const account of [placed, disabled, noLink, noTeamChoice]) {
    account.personalTeamId = personalTeamOf(account.id);
  }

  const financeMember = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: finance.id,
    member: true,
  });

  assert.equal(financeMember.status, 200, financeMember.text);
  db(
    `insert into "RevalleUnitScope" ("userId", "organisationId") values (${finance.id}, '${juazeiro.organisationId}')`,
  );

  docs.plain = await personalEnvelope(placed, 'comum', 'doc', { folder: true });
  docs.invoice = await personalEnvelope(placed, 'nota', 'invoice');
  docs.template = await personalEnvelope(placed, 'modelo', 'template');
  docs.disabled = await personalEnvelope(disabled, 'desativada', 'doc');
  docs.staying = await personalEnvelope(noLink, 'fica', 'doc');
  docs.noTeam = await personalEnvelope(noTeamChoice, 'sem-time', 'doc');

  // A conta de serviço do Patrimônio (quando o hml a tem): o espaço pessoal dela nunca sai do lugar.
  const patrimonioEmail = appContainerEnv('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL');
  const patrimonioId = patrimonioEmail
    ? db(`select id from "User" where lower(email) = lower(${sqlText(patrimonioEmail)}) limit 1`)
    : '';

  if (patrimonioId) {
    patrimonio = { id: Number(patrimonioId), personalTeamId: personalTeamOf(Number(patrimonioId)) };
    docs.patrimonio = await personalEnvelope(patrimonio, 'patrimonio', 'doc');
  }

  // Documento do contrato para colaboradores, com dono que o RH põe numa unidade: nunca sai do time do contrato.
  contractTeamId = await contractTeam();
  docs.contract = await personalEnvelope({ ...placed, personalTeamId: contractTeamId }, 'contrato', 'doc');
});

sessionTest('quem não é admin: 403; sem sessão: 401', async () => {
  assert.equal((await organize(userCookie, 'query', 'preview')).status, 403);
  assert.equal((await organize(userCookie, 'mutation', 'run')).status, 403);
  assert.equal((await organize('', 'query', 'preview')).status, 401);
  assert.equal((await organize('', 'mutation', 'run')).status, 401);

  assert.equal(envelopeRow(docs.plain).teamId, placed.personalTeamId, 'o documento saiu do pessoal sem o admin');
});

sessionTest('a prévia não grava nada; setor sem time e sem CPF vinculado ficam de fora com o motivo', async () => {
  // Só durante esta prévia: o time Entrega de Paulo Afonso com outro nome (o setor da conta desativada fica sem time).
  const originalName = db(`select name from "Team" where id = ${pauloAfonso.teamId}`);
  let result;

  db(`update "Team" set name = ${sqlText(`Entrega fora ${RUN}`)} where id = ${pauloAfonso.teamId}`);

  try {
    result = await preview();
  } finally {
    db(`update "Team" set name = ${sqlText(originalName)} where id = ${pauloAfonso.teamId}`);
  }

  assert.equal(result.hrAvailable, true);
  assert.ok(result.placeCount >= 1, JSON.stringify(result.placeCount));
  assert.ok(result.moveCount >= 3, `prévia sem os 3 envelopes a levar: ${result.moveCount}`);
  // As contas desta suíte, pela diferença para a prévia de antes delas: a desativada (setor sem time) e a sem time na
  // unidade principal. Sem CPF vinculado conta "pelo menos" (cada cadastro tira o vínculo da conta anterior do CPF).
  const delta = (reason) => result.leftByReason[reason] - baseline.leftByReason[reason];

  assert.equal(delta('SETOR_TEAM_NOT_FOUND'), 1, JSON.stringify(result.leftByReason));
  assert.equal(delta('NO_TEAM_IN_PRIMARY'), 1, JSON.stringify(result.leftByReason));
  assert.ok(delta('NO_CPF_LINK') >= 2, JSON.stringify(result.leftByReason));
  assert.ok(result.systemStayCount >= 1, 'o documento do contrato não contou como uso do sistema');
  assert.ok(result.leftPeople.length <= LEFT_PEOPLE_LIMIT);
  assert.ok(!result.leftPeople.some((person) => person.userId === placed.id), 'quem o RH põe apareceu "de fora"');

  if (result.leftPeopleCount <= LEFT_PEOPLE_LIMIT) {
    const byId = new Map(result.leftPeople.map((person) => [person.userId, person]));

    assert.equal(byId.get(disabled.id)?.reason, 'SETOR_TEAM_NOT_FOUND');
    assert.equal(byId.get(noLink.id)?.reason, 'NO_CPF_LINK');
    assert.equal(byId.get(noLink.id)?.count, 1);
    assert.equal(byId.get(noLink.id)?.email, noLink.email);
    assert.equal(byId.get(noTeamChoice.id)?.reason, 'NO_TEAM_IN_PRIMARY');
    assert.equal(byId.get(noTeamChoice.id)?.count, 1);
  }

  // Nada gravado.
  for (const account of [placed, disabled]) {
    assert.equal(choiceOf(account.id), null, 'a prévia gravou a escolha de unidade');
  }

  assert.equal(isOrgMember(placed.id, juazeiro.organisationId), false, 'a prévia pôs a pessoa na unidade');
  assert.equal(envelopeRow(docs.plain).teamId, placed.personalTeamId);
  assert.equal(movedEvents(docs.plain).length, 0);
});

sessionTest('organizar: põe pelo RH (também a desativada), leva documento, nota e modelo, uma vez só', async () => {
  assert.ok(!(await financeIds()).has(docs.invoice), 'o Financeiro viu a nota ainda no espaço pessoal');

  takeSnapshot();

  // Outra execução em andamento (a trava presa no banco): esta volta na hora com `busy` e não faz nada.
  const { done: lockReleased } = await holdOrganizeLock(15);
  const blocked = await run();

  assert.equal(blocked.busy, true, JSON.stringify(blocked));
  assert.equal(blocked.moved + blocked.placed + blocked.primarySet, 0, JSON.stringify(blocked));
  assert.equal(envelopeRow(docs.plain).teamId, placed.personalTeamId, 'a chamada barrada levou o documento');
  await lockReleased;

  const planned = await preview();
  // v.30: um envelope pode ter mais de um evento de mudança legítimo ("Mudar de unidade" depois, ou o reparo de 01/12
  // e um novo Organizar, de outras suítes no mesmo banco). O que esta execução garante: nenhum envelope ganha dois
  // eventos NELA.
  const runStartedAt = db(`select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS')`);

  // Duas chamadas ao mesmo tempo: juntas levam exatamente o que a prévia contou.
  const results = await Promise.all([run(), run()]);
  const ran = results.filter((result) => !result.busy);

  assert.ok(ran.length >= 1, JSON.stringify(results));
  assert.equal(
    results.reduce((total, result) => total + result.moved, 0),
    planned.moveCount,
    JSON.stringify(results),
  );
  assert.ok(
    results.every((result) => result.failed === 0 && result.placeFailed === 0),
    JSON.stringify(results),
  );
  assert.ok(
    ran.some((result) => result.placed >= 2 && result.moved >= 4),
    JSON.stringify(results),
  );

  for (const result of results.filter((item) => item.busy)) {
    assert.equal(result.moved + result.placed + result.primarySet, 0, JSON.stringify(result));
  }

  // Nenhum envelope ganhou dois eventos nesta execução (as duas chamadas juntas).
  assert.equal(
    db(
      `select count(*) from (select "envelopeId" from "DocumentAuditLog" where type = 'REVALLE_MOVED_TO_UNIT' and "createdAt" >= '${runStartedAt}' group by "envelopeId" having count(*) > 1) d`,
    ),
    '0',
  );

  // Posta pelo RH: Membro no time do setor, unidade principal do RH e ainda sem confirmar.
  assert.equal(teamRoleOf(placed.id, juazeiro.teamId), 'MEMBER');
  assert.deepEqual(
    { ...choiceOf(placed.id) },
    { primary: juazeiro.organisationId, setor: 'Recursos Humanos', source: 'HR_SYNC', confirmedAt: null },
  );

  // A desativada também.
  assert.equal(teamRoleOf(disabled.id, pauloAfonso.teamId), 'MEMBER');
  assert.equal(choiceOf(disabled.id)?.primary, pauloAfonso.organisationId);
  assert.equal(choiceOf(disabled.id)?.source, 'HR_SYNC');
  assert.deepEqual(envelopeRow(docs.disabled), { teamId: pauloAfonso.teamId, folderId: null });

  // Documento comum (tirado da pasta), nota e modelo no time da unidade principal, com um evento cada.
  for (const id of [docs.plain, docs.invoice, docs.template]) {
    assert.deepEqual(envelopeRow(id), { teamId: juazeiro.teamId, folderId: null });

    const events = movedEvents(id);

    assert.equal(events.length, 1, JSON.stringify(events));
    assert.equal(events[0].userId, adminId);
    assert.equal(events[0].data.fromTeamId, placed.personalTeamId);
    assert.equal(events[0].data.toTeamId, juazeiro.teamId);
    assert.equal(events[0].data.toTeamName, 'Recursos Humanos');
    assert.equal(events[0].data.movedByUserId, adminId);
    assert.ok(!JSON.stringify(events[0].data).includes('@'), 'o evento trouxe e-mail');
  }

  // Uso do sistema: o documento do time do contrato fica onde está, mesmo com o dono posto numa unidade.
  assert.equal(envelopeRow(docs.contract).teamId, contractTeamId);
  assert.equal(movedEvents(docs.contract).length, 0);

  if (patrimonio) {
    assert.equal(envelopeRow(docs.patrimonio).teamId, patrimonio.personalTeamId, 'o documento do Patrimônio saiu');
    assert.equal(movedEvents(docs.patrimonio).length, 0);
  }

  // Escolha já gravada (sem time): nem a escolha nem o documento mudam, e a pessoa não entra na unidade.
  assert.equal(envelopeRow(docs.noTeam).teamId, noTeamChoice.personalTeamId);
  assert.equal(movedEvents(docs.noTeam).length, 0);
  assert.equal(choiceOf(noTeamChoice.id)?.source, 'SELF');
  assert.ok(choiceOf(noTeamChoice.id)?.confirmedAt, 'a escolha da pessoa perdeu a confirmação');
  assert.equal(isOrgMember(noTeamChoice.id, juazeiro.organisationId), false);

  // Sem CPF vinculado: fica no pessoal, sem escolha gravada.
  assert.equal(envelopeRow(docs.staying).teamId, noLink.personalTeamId);
  assert.equal(movedEvents(docs.staying).length, 0);
  assert.equal(choiceOf(noLink.id), null);

  assert.ok((await financeIds()).has(docs.invoice), 'o Financeiro da unidade não viu a nota levada');

  const again = await run();

  assert.equal(again.busy, false, JSON.stringify(again));
  assert.equal(again.moved, 0, JSON.stringify(again));
  assert.equal(again.failed, 0, JSON.stringify(again));
  assert.equal(again.placed, 0, JSON.stringify(again));
  assert.equal((await preview()).moveCount, 0);
  assert.equal(movedEvents(docs.plain).length, 1, 'rodar de novo gravou outro evento');
});
