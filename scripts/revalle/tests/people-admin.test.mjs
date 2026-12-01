// v.27, Task 5: página Pessoas do admin (`revalle.people.{list,get,save,useHr}`).
//   - quem não é admin: 403; sem sessão: 401 (lista, abrir, salvar e "Usar o do RH");
//   - "Editar" grava tudo de uma vez: unidade principal, dois times (Gerente num deles, em outra unidade), o perfil
//     Financeiro e as unidades que cobre; o `get` mostra o que foi gravado; a escolha fica com origem ADMIN, quem salvou
//     e sem confirmação (a pessoa ainda passa pela tela "Suas unidades");
//   - salvar com unidade principal leva o documento do espaço pessoal para o time da unidade principal (um evento
//     REVALLE_MOVED_TO_UNIT);
//   - o setor (o time da unidade principal por onde a pessoa envia) só muda quando o TI escolhe outro; com algum time
//     marcado, a unidade principal precisa ter time (400 `REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED`);
//   - o TI tira a pessoa de uma unidade (a pessoa não pode); a unidade principal precisa estar entre as marcadas (400);
//   - "Diferenças com o RH": a tentativa de setor sem time põe a pessoa no filtro; salvar em "Editar" a deixa como vista
//     (a tentativa fica gravada, como histórico) e uma tentativa nova traz a pessoa de volta;
//   - "Revisar papel": sai quando o TI salva (`adminSavedAt`), e a confirmação da tela "Suas unidades" (origem SELF) não
//     a traz de volta nem grava `adminSavedAt`;
//   - "Usar o do RH": a pessoa entra no time do setor do RH na unidade do RH (só soma) e essa vira a principal.
//
// Base do RH de teste (`revalle/colaboradores/dev-seed.sql`, só leitura): "Teste Cadastro" (11144477735), Juazeiro,
// Recursos Humanos, ativo. Cada cadastro de teste fica com o vínculo desse CPF (solta o da conta anterior): `hrPerson`
// é a última conta criada aqui e fica com ele.
//
// Os documentos saem pela API com o token padrão (REVSIGN_API_TOKEN) e vão por SQL ao espaço pessoal da conta, como um
// documento de antes da v.27.
//
// Sessões: REVSIGN_USER_* (usuário comum) e REVSIGN_ADMIN_* (admin). As contas desta suíte nascem pelo cadastro.

import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  createConfirmedAccount,
  createEnvelope,
  db,
  disableAutoUnitChoice,
  disableLegacyUnitScope,
  distribute,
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
const PASSWORD = `Pessoas-${RUN}-Senha1`;

const data = (res) => res.body?.result?.data?.json;

let userCookie;
let adminCookie;
let adminId;
let juazeiro;
let bonfim;
let edited;
let hrPerson;
let personalDoc;
let juazeiroOther;

const people = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.people.${name}`, input);

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

// Unidade padrão (as 7 nascem de "Criar as 7 unidades", idempotente) e o time (criado se ainda não existir).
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

const choiceOf = (userId) => {
  const row = db(
    `select json_build_object('primary', "primaryOrganisationId", 'setor', setor, 'noTeam', "noTeam", 'source', source, 'confirmedAt', "confirmedAt", 'updatedById', "updatedById", 'adminSavedAt', "adminSavedAt") from "RevalleUnitChoice" where "userId" = ${userId}`,
  );

  return row ? JSON.parse(row) : null;
};

const listFor = async (email, filter = 'ALL') => {
  const list = await ok(people(adminCookie, 'query', 'list', { query: email, filter }));

  return list.rows.find((row) => row.email === email) ?? null;
};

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

  const defaults = await trpcAs(adminCookie, 'mutation', 'revalle.units.createDefaults', undefined);

  assert.equal(defaults.status, 200, defaults.text);
  assert.equal(data(defaults).hrAvailable, true, 'a base do RH de teste precisa responder');

  juazeiro = await unitWithTeam('Juazeiro', 'Recursos Humanos');
  bonfim = await unitWithTeam('Bonfim', 'Compras');
  // Um segundo time em Juazeiro (nome fixo, reaproveitado entre execuções) para o teste do setor.
  juazeiroOther = await unitWithTeam('Juazeiro', 'Pessoas Teste');

  edited = await createConfirmedAccount({
    email: `pessoas-editar-${RUN}@revalle.com.br`,
    name: 'Pessoas Editar',
    password: PASSWORD,
    unitChoice: false,
  });
  // A última conta criada fica com o vínculo do CPF "Teste Cadastro" (Juazeiro, Recursos Humanos).
  hrPerson = await createConfirmedAccount({
    email: `pessoas-rh-${RUN}@revalle.com.br`,
    name: 'Pessoas Pelo RH',
    password: PASSWORD,
    unitChoice: false,
  });

  db(`delete from "RevalleEmailLink" where email = '${edited.email}'`);

  // Documento enviado e levado por SQL ao espaço pessoal de `edited`, como antes da v.27.
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `pessoas-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE] pessoas ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);
  await distribute(created.id);
  personalDoc = created.id;
  db(
    `update "Envelope" set "teamId" = ${personalTeamOf(edited.id)}, "userId" = ${edited.id}, "folderId" = null where id = '${personalDoc}'`,
  );
});

sessionTest('quem não é admin: 403; sem sessão: 401', async () => {
  const save = {
    userId: edited.id,
    primaryOrganisationId: null,
    units: [],
    isFinanceMember: false,
    isAccountingMember: false,
    scopeOrganisationIds: [],
  };

  assert.equal((await people(userCookie, 'query', 'list', {})).status, 403);
  assert.equal((await people(userCookie, 'query', 'get', { userId: edited.id })).status, 403);
  assert.equal((await people(userCookie, 'mutation', 'save', save)).status, 403);
  assert.equal((await people(userCookie, 'mutation', 'useHr', { userId: hrPerson.id })).status, 403);

  assert.equal((await people('', 'query', 'list', {})).status, 401);
  assert.equal((await people('', 'mutation', 'save', save)).status, 401);

  // Nada foi gravado.
  assert.equal(choiceOf(edited.id), null);
  assert.equal(isOrgMember(edited.id, juazeiro.organisationId), false);
});

sessionTest('a conta nova aparece sem unidade e "ainda não escolheu"', async () => {
  const row = await listFor(edited.email, 'NO_UNIT');

  assert.ok(row, 'a conta nova está no filtro "Sem unidade"');
  assert.deepEqual(row.units, []);
  assert.equal(row.origin.confirmedAt, null);
  assert.equal(row.isCompany, true);
});

sessionTest('Editar grava a unidade principal, os times com o papel e o Financeiro; o get mostra tudo', async () => {
  const result = await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: edited.id,
      primaryOrganisationId: juazeiro.organisationId,
      units: [
        { organisationId: juazeiro.organisationId, teams: [{ teamId: juazeiro.teamId, role: 'MEMBER' }] },
        { organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId, role: 'MANAGER' }] },
      ],
      isFinanceMember: true,
      isAccountingMember: false,
      scopeOrganisationIds: [juazeiro.organisationId, bonfim.organisationId],
    }),
  );

  assert.equal(teamRoleOf(edited.id, juazeiro.teamId), 'MEMBER');
  assert.equal(teamRoleOf(edited.id, bonfim.teamId), 'MANAGER');

  const choice = choiceOf(edited.id);

  assert.equal(choice.primary, juazeiro.organisationId);
  assert.equal(choice.source, 'ADMIN');
  assert.equal(choice.updatedById, adminId);
  assert.ok(choice.adminSavedAt, 'o TI salvou: adminSavedAt');
  assert.equal(choice.confirmedAt, null, 'sem confirmação: a pessoa ainda passa pela tela');
  assert.equal(choice.noTeam, false);

  const detail = await ok(people(adminCookie, 'query', 'get', { userId: edited.id }));
  const units = Object.fromEntries(detail.person.units.map((unit) => [unit.organisationId, unit]));

  assert.equal(detail.person.primaryOrganisationId, juazeiro.organisationId);
  assert.equal(units[juazeiro.organisationId]?.isPrimary, true);
  assert.deepEqual(
    units[juazeiro.organisationId]?.teams.map((team) => [team.teamId, team.role]),
    [[juazeiro.teamId, 'MEMBER']],
  );
  assert.deepEqual(
    units[bonfim.organisationId]?.teams.map((team) => [team.teamId, team.role]),
    [[bonfim.teamId, 'MANAGER']],
  );
  assert.equal(detail.person.isFinanceMember, true);
  assert.equal(detail.person.isAccountingMember, false);
  assert.deepEqual(
    [...detail.person.scopeOrganisationIds].sort(),
    [juazeiro.organisationId, bonfim.organisationId].sort(),
  );
  assert.equal(detail.person.origin.source, 'ADMIN');

  // O documento do espaço pessoal foi para o time dela na unidade principal, com o evento no histórico.
  assert.equal(result.moved, 1);
  assert.equal(result.failed, 0);
  assert.equal(Number(db(`select "teamId" from "Envelope" where id = '${personalDoc}'`)), juazeiro.teamId);
  assert.equal(
    db(
      `select count(*) from "DocumentAuditLog" where "envelopeId" = '${personalDoc}' and type = 'REVALLE_MOVED_TO_UNIT'`,
    ),
    '1',
  );
  assert.equal(detail.personalDocumentCount, 0);
});

sessionTest('o setor só muda quando o TI escolhe outro; a unidade principal precisa ter time', async () => {
  const base = { userId: edited.id, isFinanceMember: true, isAccountingMember: false, scopeOrganisationIds: [] };
  const juazeiroTeams = (teamIds) => ({
    organisationId: juazeiro.organisationId,
    teams: teamIds.map((teamId) => ({ teamId })),
  });
  const bonfimUnit = { organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] };

  await ok(
    people(adminCookie, 'mutation', 'save', {
      ...base,
      primaryOrganisationId: juazeiro.organisationId,
      units: [juazeiroTeams([juazeiro.teamId, juazeiroOther.teamId]), bonfimUnit],
      setor: 'Pessoas Teste',
    }),
  );
  assert.equal(choiceOf(edited.id).setor, 'Pessoas Teste');

  // Salvar de novo sem escolher o setor mantém o escolhido, mesmo havendo time de menor id na unidade principal.
  await ok(
    people(adminCookie, 'mutation', 'save', {
      ...base,
      primaryOrganisationId: juazeiro.organisationId,
      units: [juazeiroTeams([juazeiro.teamId, juazeiroOther.teamId]), bonfimUnit],
    }),
  );
  assert.equal(choiceOf(edited.id).setor, 'Pessoas Teste');

  // Unidade principal marcada sem time, com time em outra unidade: recusa, e nada muda.
  const noTeam = await people(adminCookie, 'mutation', 'save', {
    ...base,
    primaryOrganisationId: juazeiro.organisationId,
    units: [juazeiroTeams([]), bonfimUnit],
  });

  assert.equal(noTeam.status, 400, noTeam.text);
  assert.ok(noTeam.text.includes('REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED'), noTeam.text);
  assert.equal(teamRoleOf(edited.id, juazeiroOther.teamId), 'MEMBER', 'a recusa não mudou nada');

  // Time fora das unidades (id inexistente): recusa antes de gravar.
  const strange = await people(adminCookie, 'mutation', 'save', {
    ...base,
    primaryOrganisationId: juazeiro.organisationId,
    units: [juazeiroTeams([juazeiro.teamId, bonfim.teamId])],
  });

  assert.equal(strange.status, 400, strange.text);
  assert.equal(isOrgMember(edited.id, bonfim.organisationId), true, 'a recusa não mudou nada');
});

sessionTest('o TI tira a pessoa de uma unidade; a principal precisa estar entre as marcadas', async () => {
  const base = { userId: edited.id, isFinanceMember: true, isAccountingMember: false, scopeOrganisationIds: [] };

  const wrong = await people(adminCookie, 'mutation', 'save', {
    ...base,
    primaryOrganisationId: juazeiro.organisationId,
    units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] }],
  });

  assert.equal(wrong.status, 400, wrong.text);
  assert.ok(wrong.text.includes('REVALLE_PEOPLE_PRIMARY_REQUIRED'), wrong.text);
  assert.equal(isOrgMember(edited.id, juazeiro.organisationId), true, 'a recusa não mudou nada');

  await ok(
    people(adminCookie, 'mutation', 'save', {
      ...base,
      primaryOrganisationId: bonfim.organisationId,
      // Sem papel: mantém o atual (Gerente).
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] }],
    }),
  );

  assert.equal(isOrgMember(edited.id, juazeiro.organisationId), false);
  assert.equal(teamRoleOf(edited.id, bonfim.teamId), 'MANAGER');
  assert.equal(choiceOf(edited.id).primary, bonfim.organisationId);
  assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${edited.id}`), '0');

  // O documento levado antes continua no time de Juazeiro (sair da unidade não move documento).
  assert.equal(Number(db(`select "teamId" from "Envelope" where id = '${personalDoc}'`)), juazeiro.teamId);
});

sessionTest('"Diferenças com o RH": a tentativa conta até o TI salvar; a seguinte traz a pessoa de volta', async () => {
  db(
    `insert into "RevalleUnitTeamAttempt" (id, "userId", "organisationId", setor) values ('rspeople_${RUN}', ${edited.id}, '${juazeiro.organisationId}', 'Setor Que Nao Existe ${RUN}')`,
  );

  const row = await listFor(edited.email, 'HR_DIFF');

  assert.ok(row, 'a pessoa aparece em "Diferenças com o RH"');
  assert.equal(row.flags.hrDiff, true);
  assert.deepEqual(
    row.attempts.map((attempt) => [attempt.organisationId, attempt.setor]),
    [[juazeiro.organisationId, `Setor Que Nao Existe ${RUN}`]],
  );

  const list = await ok(people(adminCookie, 'query', 'list', { query: edited.email, filter: 'HR_DIFF' }));

  assert.ok(list.counts.HR_DIFF >= 1);

  await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: edited.id,
      primaryOrganisationId: bonfim.organisationId,
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

  // A tentativa fica gravada (histórico), marcada como vista, e a pessoa sai do filtro.
  assert.equal(db(`select count(*) from "RevalleUnitTeamAttempt" where "userId" = ${edited.id}`), '1');
  assert.equal(await listFor(edited.email, 'HR_DIFF'), null);

  const seen = await ok(people(adminCookie, 'query', 'get', { userId: edited.id }));

  assert.deepEqual(
    seen.person.attempts.map((attempt) => attempt.resolved),
    [true],
  );

  // Uma tentativa depois do "Editar" volta a contar.
  db(
    `insert into "RevalleUnitTeamAttempt" (id, "userId", "organisationId", setor, "createdAt") values ('rspeople2_${RUN}', ${edited.id}, '${juazeiro.organisationId}', 'Outro Setor ${RUN}', now() + interval '2 seconds')`,
  );

  const again = await listFor(edited.email, 'HR_DIFF');

  assert.ok(again, 'a tentativa nova traz a pessoa de volta');
  assert.deepEqual(
    again.attempts.map((attempt) => [attempt.setor, attempt.resolved]),
    [
      [`Outro Setor ${RUN}`, false],
      [`Setor Que Nao Existe ${RUN}`, true],
    ],
  );
});

sessionTest('"Revisar papel": sai quando o TI salva; confirmar "Suas unidades" não traz de volta', async () => {
  await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: edited.id,
      primaryOrganisationId: bonfim.organisationId,
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId, role: 'MEMBER' }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );
  // Como um Membro da v.26 ainda não revisado: entrou na unidade antes da v.27 e o TI nunca salvou.
  db(
    `update "OrganisationMember" set "createdAt" = '2020-01-01' where "userId" = ${edited.id} and "organisationId" = '${bonfim.organisationId}'`,
  );
  db(`update "RevalleUnitChoice" set "adminSavedAt" = null where "userId" = ${edited.id}`);

  assert.ok(await listFor(edited.email, 'REVIEW_ROLE'), 'Membro da v.26 não revisado aparece');

  // O TI revisa (mantém Membro) e salva: sai do filtro.
  await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: edited.id,
      primaryOrganisationId: bonfim.organisationId,
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

  const savedAt = choiceOf(edited.id).adminSavedAt;

  assert.ok(savedAt);
  assert.equal(await listFor(edited.email, 'REVIEW_ROLE'), null);

  // A pessoa confirma a tela "Suas unidades": origem SELF, adminSavedAt intacto, e continua fora do filtro.
  const confirmed = await trpcAs(edited.cookie, 'mutation', 'revalle.unitChoice.save', {
    primaryOrganisationId: bonfim.organisationId,
    setor: 'Compras',
    noTeam: false,
    organisationIds: [bonfim.organisationId],
  });

  assert.equal(confirmed.status, 200, confirmed.text);

  const afterSelf = choiceOf(edited.id);

  assert.equal(afterSelf.source, 'SELF');
  assert.equal(afterSelf.adminSavedAt, savedAt);
  assert.equal(await listFor(edited.email, 'REVIEW_ROLE'), null);
  assert.ok(await listFor(edited.email, 'SELF'), 'aparece em "Escolhido pela pessoa"');
});

sessionTest('a confirmação da pessoa não grava adminSavedAt', async () => {
  // `hrPerson` ainda não foi salva pelo TI: confirma a tela sozinha.
  const confirmed = await trpcAs(hrPerson.cookie, 'mutation', 'revalle.unitChoice.save', {
    primaryOrganisationId: juazeiro.organisationId,
    setor: 'Recursos Humanos',
    noTeam: false,
    organisationIds: [juazeiro.organisationId],
  });

  assert.equal(confirmed.status, 200, confirmed.text);

  const choice = choiceOf(hrPerson.id);

  assert.equal(choice.source, 'SELF');
  assert.equal(choice.adminSavedAt, null);
});

sessionTest('o filtro "Financeiro e Contabilidade" lista quem tem os perfis', async () => {
  await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: edited.id,
      primaryOrganisationId: bonfim.organisationId,
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: true,
      scopeOrganisationIds: [bonfim.organisationId],
    }),
  );

  const row = await listFor(edited.email, 'PROFILES');

  assert.ok(row, 'quem é da Contabilidade aparece');
  assert.deepEqual(row.scopeOrganisationIds, [bonfim.organisationId]);
  assert.equal(await listFor(hrPerson.email, 'PROFILES'), null);
});

sessionTest('"Usar o do RH" põe a pessoa no time do setor do RH e faz dessa a unidade principal', async () => {
  // Começa em Bonfim (o RH diz Juazeiro, Recursos Humanos): diferença com o RH, com o botão.
  await ok(
    people(adminCookie, 'mutation', 'save', {
      userId: hrPerson.id,
      primaryOrganisationId: bonfim.organisationId,
      units: [{ organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId, role: 'MEMBER' }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

  const before = await listFor(hrPerson.email, 'HR_DIFF');

  assert.ok(before, 'quem está fora da unidade do RH aparece em "Diferenças com o RH"');
  assert.equal(before.hr?.organisationId, juazeiro.organisationId);
  assert.equal(before.hr?.teamId, juazeiro.teamId);
  assert.equal(before.hr?.canApply, true);

  const applied = await ok(people(adminCookie, 'mutation', 'useHr', { userId: hrPerson.id }));

  assert.equal(applied.organisationId, juazeiro.organisationId);
  assert.equal(applied.teamId, juazeiro.teamId);
  assert.equal(teamRoleOf(hrPerson.id, juazeiro.teamId), 'MEMBER');
  // Só soma: o time de Bonfim continua.
  assert.equal(teamRoleOf(hrPerson.id, bonfim.teamId), 'MEMBER');

  const choice = choiceOf(hrPerson.id);

  assert.equal(choice.primary, juazeiro.organisationId);
  assert.equal(choice.source, 'ADMIN');
  assert.equal(choice.setor?.toLowerCase(), 'recursos humanos');

  assert.equal(await listFor(hrPerson.email, 'HR_DIFF'), null);

  // Rodar de novo não quebra nada (só soma).
  await ok(people(adminCookie, 'mutation', 'useHr', { userId: hrPerson.id }));
  assert.equal(teamRoleOf(hrPerson.id, juazeiro.teamId), 'MEMBER');
});

sessionTest('conta sem CPF vinculado: "Usar o do RH" recusa (400)', async () => {
  const res = await people(adminCookie, 'mutation', 'useHr', { userId: edited.id });

  assert.equal(res.status, 400, res.text);
  assert.ok(res.text.includes('REVALLE_HR_NOT_APPLICABLE'), res.text);
});
