// v.27, Task 5: página Pessoas do admin (`revalle.people.{list,get,save,useHr}`).
//   - quem não é admin: 403; sem sessão: 401 (lista, abrir, salvar e "Usar o do RH");
//   - "Editar" grava tudo de uma vez: unidade principal, um time só (v.32: o mesmo em todas as unidades; dois times ou nomes
//     diferentes: 400), com o papel, o perfil Financeiro e as unidades que cobre; o `get` mostra o que foi gravado; a
//     escolha fica com origem ADMIN, quem salvou e sem confirmação (a pessoa ainda passa pela tela "Suas unidades");
//   - salvar com unidade principal leva o documento do espaço pessoal para o time da unidade principal (um evento
//     REVALLE_MOVED_TO_UNIT);
//   - a unidade marcada sem time ganha o mesmo time; a unidade principal precisa ter time quando há algum (400
//     `REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED`); só vale time padrão (400 `REVALLE_TEAM_NOT_STANDARD`);
//   - v.32: o time escolhido na linha (`setTeam`), também de quem ainda não tem unidade; "Falta o time padrão" e a contagem;
//   - o TI tira a pessoa de uma unidade (a pessoa não pode); a unidade principal precisa estar entre as marcadas (400);
//   - "Diferenças com o RH": só a unidade, e só de quem ainda não confirmou (v.32); o setor e as tentativas não contam;
//   - "Revisar papel": sai quando o TI salva (`adminSavedAt`), e a confirmação da tela "Suas unidades" (origem SELF) não
//     a traz de volta nem grava `adminSavedAt`;
//   - "Usar o do RH" (v.32: só a unidade): a unidade do RH vira a principal e o time continua; depois que a pessoa confirma,
//     o servidor recusa (400).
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
  createOldTeam,
  db,
  disableAutoUnitChoice,
  disableLegacyUnitScope,
  distribute,
  ensureStandardTeams,
  retryCreateOnStaleSocket,
  signIn,
  standardTeamOf,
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
let bonfimOther;

const people = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.people.${name}`, input);

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const TEAM = 'Vendas';
const OTHER_TEAM = 'Frota';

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

  await ensureStandardTeams(adminCookie);

  juazeiro = standardTeamOf('Juazeiro', TEAM);
  bonfim = standardTeamOf('Bonfim', TEAM);
  juazeiroOther = standardTeamOf('Juazeiro', OTHER_TEAM);
  bonfimOther = standardTeamOf('Bonfim', OTHER_TEAM);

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
  assert.equal((await people(userCookie, 'mutation', 'setTeam', { userId: edited.id, teamName: TEAM })).status, 403);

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

sessionTest('um time só, o mesmo em todas as unidades; a principal precisa ter time; só time padrão', async () => {
  const base = { userId: edited.id, isFinanceMember: true, isAccountingMember: false, scopeOrganisationIds: [] };
  const unitOf = (unit, teamIds) => ({
    organisationId: unit.organisationId,
    teams: teamIds.map((teamId) => ({ teamId })),
  });
  const save = (units) =>
    people(adminCookie, 'mutation', 'save', { ...base, primaryOrganisationId: juazeiro.organisationId, units });
  const refused = async (units, code) => {
    const res = await save(units);

    assert.equal(res.status, 400, res.text);
    assert.ok(res.text.includes(code), res.text);
    assert.equal(teamRoleOf(edited.id, juazeiro.teamId), 'MEMBER', 'a recusa não mudou nada');
    assert.equal(teamRoleOf(edited.id, juazeiroOther.teamId), null);
    assert.equal(teamRoleOf(edited.id, bonfim.teamId), 'MANAGER');
  };

  // Dois times na mesma unidade; nomes diferentes entre as unidades.
  await refused(
    [unitOf(juazeiro, [juazeiro.teamId, juazeiroOther.teamId]), unitOf(bonfim, [bonfim.teamId])],
    'REVALLE_ONE_TEAM',
  );
  await refused([unitOf(juazeiro, [juazeiro.teamId]), unitOf(bonfim, [bonfimOther.teamId])], 'REVALLE_ONE_TEAM');
  // Unidade principal sem time, com time em outra unidade.
  await refused([unitOf(juazeiro, []), unitOf(bonfim, [bonfim.teamId])], 'REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED');
  // Time de outra unidade.
  await refused([unitOf(juazeiro, [bonfim.teamId]), unitOf(bonfim, [bonfim.teamId])], 'INVALID_BODY');

  // Um time antigo (fora da lista) não entra mais.
  const old = await createOldTeam(adminCookie, juazeiro.organisationId, `Pessoas Antigo ${RUN}`);

  await refused([unitOf(juazeiro, [old.teamId])], 'REVALLE_TEAM_NOT_STANDARD');

  // A unidade marcada sem time ganha o mesmo; a pessoa sai do time anterior nas duas.
  await ok(save([unitOf(juazeiro, [juazeiroOther.teamId]), unitOf(bonfim, [])]));
  assert.equal(teamRoleOf(edited.id, juazeiroOther.teamId), 'MEMBER');
  assert.equal(teamRoleOf(edited.id, juazeiro.teamId), null);
  assert.equal(teamRoleOf(edited.id, bonfimOther.teamId), 'MEMBER');
  assert.equal(teamRoleOf(edited.id, bonfim.teamId), null);
  assert.equal(choiceOf(edited.id).setor, OTHER_TEAM);
  // O documento que era dela no time anterior foi junto, na mesma unidade.
  assert.equal(Number(db(`select "teamId" from "Envelope" where id = '${personalDoc}'`)), juazeiroOther.teamId);

  // Volta ao time de antes, Gerente em Bonfim, para os casos seguintes.
  await ok(
    save([
      unitOf(juazeiro, [juazeiro.teamId]),
      { organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId, role: 'MANAGER' }] },
    ]),
  );
});

sessionTest(
  'o time na linha: vale em todas as unidades; sem unidade, precisa da unidade; a contagem baixa',
  async () => {
    const fresh = await createConfirmedAccount({
      email: `pessoas-linha-${RUN}@revalle.com.br`,
      name: 'Pessoas Linha',
      password: PASSWORD,
      unitChoice: false,
    });

    // O vínculo do CPF "Teste Cadastro" continua com `hrPerson`.
    db(`update "RevalleEmailLink" set email = '${hrPerson.email}' where cpf = '11144477735'`);

    const row = await listFor(fresh.email, 'NO_STANDARD_TEAM');

    assert.ok(row, 'a conta nova está em "Falta o time padrão"');
    assert.equal(row.standardTeamName, null);

    const set = (input) => people(adminCookie, 'mutation', 'setTeam', { userId: fresh.id, ...input });
    const noUnit = await set({ teamName: TEAM });

    assert.equal(noUnit.status, 400, noUnit.text);

    const strange = await set({ teamName: 'Recursos Humanos', organisationId: juazeiro.organisationId });

    assert.equal(strange.status, 400, strange.text);
    assert.equal(isOrgMember(fresh.id, juazeiro.organisationId), false, 'a recusa não mudou nada');

    const placed = await ok(set({ teamName: TEAM, organisationId: juazeiro.organisationId }));

    assert.equal(placed.person.standardTeamName, TEAM);
    assert.equal(placed.person.flags.noStandardTeam, false);
    assert.equal(placed.person.primaryOrganisationId, juazeiro.organisationId);
    assert.equal(teamRoleOf(fresh.id, juazeiro.teamId), 'MEMBER');
    assert.equal(await listFor(fresh.email, 'NO_STANDARD_TEAM'), null);

    const choice = choiceOf(fresh.id);

    assert.equal(choice.source, 'ADMIN');
    assert.equal(choice.setor, TEAM);
    assert.equal(choice.confirmedAt, null, 'a pessoa ainda passa pela tela');
    assert.equal(choice.adminSavedAt, null, 'a linha não conta como revisão do papel');

    // Gerente que muda de time pela linha entra como Membro e fica em "Revisar papel".
    await ok(
      people(adminCookie, 'mutation', 'save', {
        userId: fresh.id,
        primaryOrganisationId: juazeiro.organisationId,
        units: [
          { organisationId: juazeiro.organisationId, teams: [{ teamId: juazeiro.teamId, role: 'MANAGER' }] },
          { organisationId: bonfim.organisationId, teams: [{ teamId: bonfim.teamId, role: 'MEMBER' }] },
        ],
        isFinanceMember: false,
        isAccountingMember: false,
        scopeOrganisationIds: [],
      }),
    );
    assert.equal(await listFor(fresh.email, 'REVIEW_ROLE'), null);

    const changed = await ok(set({ teamName: OTHER_TEAM }));

    assert.equal(changed.person.standardTeamName, OTHER_TEAM);
    assert.equal(teamRoleOf(fresh.id, juazeiroOther.teamId), 'MEMBER');
    assert.equal(teamRoleOf(fresh.id, bonfimOther.teamId), 'MEMBER');
    assert.equal(teamRoleOf(fresh.id, juazeiro.teamId), null);
    assert.ok(await listFor(fresh.email, 'REVIEW_ROLE'), 'era Gerente: "Revisar papel"');
  },
);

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

sessionTest('"Diferenças com o RH": as tentativas de setor sem time da v.27 são só histórico', async () => {
  db(
    `insert into "RevalleUnitTeamAttempt" (id, "userId", "organisationId", setor) values ('rspeople_${RUN}', ${edited.id}, '${juazeiro.organisationId}', 'Setor Que Nao Existe ${RUN}')`,
  );

  assert.equal(await listFor(edited.email, 'HR_DIFF'), null);

  const seen = await ok(people(adminCookie, 'query', 'get', { userId: edited.id }));

  assert.deepEqual(
    seen.person.attempts.map((attempt) => [attempt.setor, attempt.resolved]),
    [[`Setor Que Nao Existe ${RUN}`, true]],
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
    setor: TEAM,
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
    setor: TEAM,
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

sessionTest(
  '"Usar o do RH": a unidade do RH vira a principal e o time continua; confirmada, não vale mais',
  async () => {
    // `hrPerson` confirmou Juazeiro (a unidade do RH). O TI a põe em Bonfim: já escolheu, então o RH não acusa nada.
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
    assert.equal(await listFor(hrPerson.email, 'HR_DIFF'), null, 'depois da escolha, o RH não acusa diferença');

    const locked = await people(adminCookie, 'mutation', 'useHr', { userId: hrPerson.id });

    assert.equal(locked.status, 400, locked.text);
    assert.ok(locked.text.includes('REVALLE_HR_NOT_APPLICABLE'), locked.text);

    // Como quem ainda não confirmou: a diferença de unidade aparece, com o botão.
    db(
      `update "RevalleUnitChoice" set "confirmedAt" = null, "standardTeamChosenAt" = null where "userId" = ${hrPerson.id}`,
    );

    const before = await listFor(hrPerson.email, 'HR_DIFF');

    assert.ok(before, 'quem está fora da unidade do RH aparece em "Diferenças com o RH"');
    assert.equal(before.hr?.organisationId, juazeiro.organisationId);
    assert.equal(before.hr?.teamId, null, 'Recursos Humanos não é um time padrão');
    assert.equal(before.hr?.canApply, true);

    const applied = await ok(people(adminCookie, 'mutation', 'useHr', { userId: hrPerson.id }));

    assert.equal(applied.organisationId, juazeiro.organisationId);
    assert.equal(applied.teamId, juazeiro.teamId, 'o mesmo time, na unidade do RH');
    assert.equal(teamRoleOf(hrPerson.id, juazeiro.teamId), 'MEMBER');
    // A outra unidade continua, com o mesmo time.
    assert.equal(teamRoleOf(hrPerson.id, bonfim.teamId), 'MEMBER');

    const choice = choiceOf(hrPerson.id);

    assert.equal(choice.primary, juazeiro.organisationId);
    assert.equal(choice.source, 'ADMIN');
    assert.equal(choice.setor, TEAM);
    assert.equal(await listFor(hrPerson.email, 'HR_DIFF'), null);
  },
);

sessionTest('conta sem CPF vinculado: "Usar o do RH" recusa (400)', async () => {
  const res = await people(adminCookie, 'mutation', 'useHr', { userId: edited.id });

  assert.equal(res.status, 400, res.text);
  assert.ok(res.text.includes('REVALLE_HR_NOT_APPLICABLE'), res.text);
});
