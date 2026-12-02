// v.26, Task 1: Admin → "Unidades e times" (`revalle.units.*`). Confere:
//   - usuário comum recebe 403 (lista e "Criar as 7 unidades"); nada é criado;
//   - "Criar as 7 unidades" é idempotente pela chave do RH (`RevalleUnit.hrUnitName`): rodar de novo não cria nada;
//   - v.32: os times são os padrão (ver standard-teams.test.mjs), na ordem da lista; nenhum vem dos setores do RH;
//   - v.32: o time antigo só sai vazio (sem pessoas, documentos e tokens de API); o padrão não sai pela unidade;
//   - uma pessoa entra na unidade como MEMBRO da organização e de um time só (dois, ou outro nome noutra unidade: 400);
//     salvar mantém o papel de quem continua no time; trocar de time e tirar da unidade;
//   - as unidades do Financeiro ligam e desligam, e uma organização que não é unidade é recusada;
//   - v.27: a chave "Ver só o que enviou ou recebeu para assinar" saiu (a visibilidade vem do papel no time; ver
//     role-visibility.test.mjs): a rota `setOwnOnly` não existe mais.
//
// Sessões: REVSIGN_ADMIN_* (rsadmin, ADMIN) e REVSIGN_USER_* (usuário comum). A pessoa adicionada é uma conta de teste
// criada direto no banco a cada execução. As 7 unidades ficam no banco (outros testes da v.26 usam). Ver
// revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { ensureTestAccount } from './account-helpers.mjs';
import {
  createOldTeam,
  db,
  disableLegacyUnitScope,
  ensureStandardTeams,
  signIn,
  standardTeamOf,
  trpcAs,
} from './helpers.mjs';

disableLegacyUnitScope();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const UNITS = ['Juazeiro', 'Bonfim', 'Petrolina', 'Ribeira do Pombal', 'Paulo Afonso', 'Alagoinhas', 'Serrinha'];
const UNITS_SQL = UNITS.map((name) => `'${name.replaceAll("'", "''")}'`).join(', ');

let userCookie;
let adminCookie;
let person;

const data = (res) => res.body?.result?.data?.json;
const units = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.units.${name}`, input);

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const unitCount = () => Number(db(`select count(*) from "RevalleUnit" where "hrUnitName" in (${UNITS_SQL})`));
const orgIdOf = (hrUnitName) => db(`select "organisationId" from "RevalleUnit" where "hrUnitName" = '${hrUnitName}'`);
const getUnit = (organisationId) => ok(units(adminCookie, 'query', 'get', { organisationId }));

before(async () => {
  assert.ok(user.email && user.password, 'defina REVSIGN_USER_EMAIL e REVSIGN_USER_PASSWORD');
  assert.ok(admin.email && admin.password, 'defina REVSIGN_ADMIN_EMAIL e REVSIGN_ADMIN_PASSWORD');

  [userCookie, adminCookie] = await Promise.all([
    signIn(user.email, user.password),
    signIn(admin.email, admin.password),
  ]);

  const email = ensureTestAccount(`t1-unidades-${RUN}@revalle.com.br`, 'Pessoa Unidades T1');

  person = { email, id: Number(db(`select id from "User" where email = '${email}'`)) };
});

after(() => {
  if (person?.id) {
    db(`delete from "RevalleUnitScope" where "userId" = ${person.id}`);
    db(`delete from "RevalleUserVisibility" where "userId" = ${person.id}`);
    db(`delete from "RevalleFinanceMember" where "userId" = ${person.id}`);
  }
});

test('usuário comum recebe 403 e nada é criado', async () => {
  const before = unitCount();

  const list = await units(userCookie, 'query', 'list', undefined);
  assert.equal(list.status, 403, list.text);

  const create = await units(userCookie, 'mutation', 'createDefaults', undefined);
  assert.equal(create.status, 403, create.text);

  const scope = await units(userCookie, 'mutation', 'setScope', { userId: person.id, organisationIds: [] });
  assert.equal(scope.status, 403, scope.text);

  assert.equal(unitCount(), before);
  assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${person.id}`), '0');
});

test('"Criar as 7 unidades" é idempotente e não repete time', async () => {
  const first = await ok(units(adminCookie, 'mutation', 'createDefaults', undefined));

  assert.equal(first.created.length + first.existing.length, 7);
  assert.equal(unitCount(), 7);

  await ensureStandardTeams(adminCookie);

  const teamsBefore = db(
    `select count(*) from "Team" t join "RevalleUnit" u on u."organisationId" = t."organisationId"`,
  );
  const second = await ok(units(adminCookie, 'mutation', 'createDefaults', undefined));

  assert.deepEqual(second.created, []);
  assert.equal(second.existing.length, 7);
  assert.equal(second.teamsCreated, 0, 'rodar de novo não repete time');
  assert.equal(unitCount(), 7);
  assert.equal(
    db(`select count(*) from "Team" t join "RevalleUnit" u on u."organisationId" = t."organisationId"`),
    teamsBefore,
  );

  const list = await ok(units(adminCookie, 'query', 'list', undefined));
  assert.deepEqual(list.missingDefaultUnits, []);
  assert.deepEqual(
    list.units.filter((unit) => UNITS.includes(unit.hrUnitName)).map((unit) => unit.hrUnitName),
    UNITS,
    'as 7 na ordem da tela',
  );

  // v.32: os times padrão primeiro, na ordem da lista central, cada um com pessoas e documentos.
  const standard = await ok(units(adminCookie, 'query', 'standardTeams.overview', undefined));
  const juazeiro = await getUnit(orgIdOf('Juazeiro'));

  assert.equal(juazeiro.standardTeamsActive, true);
  assert.deepEqual(
    juazeiro.teams.filter((team) => team.isStandard).map((team) => team.name),
    standard.teams.map((team) => team.name),
  );

  // Os times da unidade não herdam os membros da organização (cada pessoa só entra nos times escolhidos).
  assert.equal(
    db(
      `select count(*) from "TeamGroup" tg join "OrganisationGroup" og on og.id = tg."organisationGroupId"
       where og."organisationId" = '${orgIdOf('Juazeiro')}' and og.type = 'INTERNAL_ORGANISATION'
       and og."organisationRole" = 'MEMBER'`,
    ),
    '0',
  );
});

test('time antigo: só sai vazio e sem token; o padrão não sai pela unidade', async () => {
  const organisationId = orgIdOf('Serrinha');
  const { teamId } = await createOldTeam(adminCookie, organisationId, `Teste T1 ${RUN}`);

  await ok(units(adminCookie, 'mutation', 'addMember', { organisationId, userId: person.id, teams: [{ teamId }] }));

  const withPeople = await units(adminCookie, 'mutation', 'deleteTeam', { teamId });
  assert.equal(withPeople.status, 409, withPeople.text);
  assert.ok(withPeople.text.includes('REVALLE_TEAM_HAS_PEOPLE'), withPeople.text);

  await ok(units(adminCookie, 'mutation', 'removeMember', { organisationId, userId: person.id }));
  db(
    `insert into "ApiToken" (name, token, "userId", "teamId") values ('t1 ${RUN}', 'rst1_${RUN}', ${person.id}, ${teamId})`,
  );

  const withToken = await units(adminCookie, 'mutation', 'deleteTeam', { teamId });
  assert.equal(withToken.status, 409, withToken.text);
  assert.ok(withToken.text.includes('REVALLE_TEAM_HAS_API_TOKENS'), withToken.text);

  const { tokens } = await ok(units(adminCookie, 'query', 'oldTeams.tokens', { teamId }));
  assert.deepEqual(
    tokens.map((token) => token.name),
    [`t1 ${RUN}`],
  );

  await ok(
    units(adminCookie, 'mutation', 'oldTeams.revokeTokens', { teamId, tokenIds: tokens.map((token) => token.id) }),
  );
  await ok(units(adminCookie, 'mutation', 'deleteTeam', { teamId }));
  assert.equal(db(`select count(*) from "Team" where id = ${teamId}`), '0');

  const standard = standardTeamOf('Serrinha', 'Puxada');
  const refused = await units(adminCookie, 'mutation', 'deleteTeam', { teamId: standard.teamId });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(db(`select count(*) from "Team" where id = ${standard.teamId}`), '1');
});

test('pessoa entra como membro da unidade e de um time só; troca de time, mantém o papel e sai', async () => {
  const organisationId = orgIdOf('Juazeiro');
  const [teamA, teamB] = ['Vendas', 'Frota'].map((name) => ({ id: standardTeamOf('Juazeiro', name).teamId, name }));

  const search = await ok(units(adminCookie, 'query', 'searchUsers', { organisationId, query: `t1-unidades-${RUN}` }));
  assert.deepEqual(
    search.users.map((found) => found.id),
    [person.id],
  );
  assert.equal(search.users[0].isMember, false);

  // Dois times: recusado, e a pessoa não fica em nenhum.
  const two = await units(adminCookie, 'mutation', 'addMember', {
    organisationId,
    userId: person.id,
    teams: [{ teamId: teamA.id }, { teamId: teamB.id }],
  });
  assert.equal(two.status, 400, two.text);
  assert.ok(two.text.includes('REVALLE_ONE_TEAM'), two.text);

  const add = () =>
    ok(
      units(adminCookie, 'mutation', 'addMember', {
        organisationId,
        userId: person.id,
        teams: [{ teamId: teamA.id, role: 'MEMBER' }],
      }),
    );

  await add();
  // Adicionar de novo não duplica nada.
  await add();

  const member = (await getUnit(organisationId)).members.find((row) => row.userId === person.id);
  assert.ok(member, 'a pessoa aparece na unidade');
  assert.equal(member.organisationRole, 'MEMBER');
  assert.deepEqual(member.teams, [{ teamId: teamA.id, role: 'MEMBER' }]);

  // Pelo caminho do upstream (grupo → time), a pessoa alcança exatamente esse time, como MEMBRO.
  assert.equal(
    db(
      `select string_agg(distinct tg."teamId" || ':' || tg."teamRole", ',')
       from "OrganisationMember" om
       join "OrganisationGroupMember" ogm on ogm."organisationMemberId" = om.id
       join "TeamGroup" tg on tg."organisationGroupId" = ogm."groupId"
       where om."userId" = ${person.id} and om."organisationId" = '${organisationId}'`,
    ),
    `${teamA.id}:MEMBER`,
  );
  assert.equal(
    db(
      `select count(*) from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${organisationId}'`,
    ),
    '1',
  );

  const setTeams = (teams) =>
    units(adminCookie, 'mutation', 'setMemberTeams', { organisationId, userId: person.id, teams });
  const teamsOf = async () => (await getUnit(organisationId)).members.find((row) => row.userId === person.id).teams;

  // Trocar de time: sai do A e entra no B, como gerente; salvar sem papel mantém.
  await ok(setTeams([{ teamId: teamB.id, role: 'MANAGER' }]));
  assert.deepEqual(await teamsOf(), [{ teamId: teamB.id, role: 'MANAGER' }]);
  await ok(setTeams([{ teamId: teamB.id }]));
  assert.deepEqual(await teamsOf(), [{ teamId: teamB.id, role: 'MANAGER' }]);

  // Administrador do time dado fora do painel (tela do upstream): continuar no time não rebaixa; trocar tira.
  const memberId = db(
    `select id from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${organisationId}'`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
     select 't1_gm_${RUN}', tg."organisationGroupId", '${memberId}' from "TeamGroup" tg
     join "OrganisationGroup" og on og.id = tg."organisationGroupId"
     where tg."teamId" = ${teamB.id} and tg."teamRole" = 'ADMIN' and og.type = 'INTERNAL_TEAM'`,
  );
  await ok(setTeams([{ teamId: teamB.id, role: 'MEMBER' }]));
  assert.deepEqual(await teamsOf(), [{ teamId: teamB.id, role: 'ADMIN' }]);
  await ok(setTeams([{ teamId: teamA.id }]));
  assert.deepEqual(await teamsOf(), [{ teamId: teamA.id, role: 'MEMBER' }]);

  // Em outra unidade, só o mesmo time.
  const petrolina = orgIdOf('Petrolina');
  const otherName = await units(adminCookie, 'mutation', 'addMember', {
    organisationId: petrolina,
    userId: person.id,
    teams: [{ teamId: standardTeamOf('Petrolina', teamB.name).teamId }],
  });
  assert.equal(otherName.status, 400, otherName.text);
  assert.ok(otherName.text.includes('REVALLE_ONE_TEAM'), otherName.text);

  // Time de outra unidade é recusado.
  const strange = await setTeams([{ teamId: standardTeamOf('Petrolina', teamA.name).teamId }]);
  assert.equal(strange.status, 400, strange.text);

  // O dono da unidade não sai.
  const ownerId = Number(db(`select "ownerUserId" from "Organisation" where id = '${organisationId}'`));
  const ownerOut = await units(adminCookie, 'mutation', 'removeMember', { organisationId, userId: ownerId });
  assert.equal(ownerOut.status, 400, ownerOut.text);

  await ok(units(adminCookie, 'mutation', 'removeMember', { organisationId, userId: person.id }));
  assert.equal(
    db(
      `select count(*) from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${organisationId}'`,
    ),
    '0',
  );
});

test('a chave "ver só o seu" saiu; as unidades do Financeiro ligam e desligam', async () => {
  // v.27: a visibilidade vem do papel no time. A rota da chave não existe mais (tRPC responde 404) e nada é gravado.
  const gone = await units(adminCookie, 'mutation', 'setOwnOnly', { userId: person.id, ownOnly: true });
  assert.equal(gone.status, 404, gone.text);
  assert.equal(db(`select count(*) from "RevalleUserVisibility" where "userId" = ${person.id}`), '0');

  const setFinance = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: person.id,
    member: true,
  });
  assert.equal(setFinance.status, 200, setFinance.text);

  const scope = [orgIdOf('Juazeiro'), orgIdOf('Petrolina')];

  await ok(units(adminCookie, 'mutation', 'setScope', { userId: person.id, organisationIds: scope }));
  assert.deepEqual(
    db(`select string_agg("organisationId", ',') from "RevalleUnitScope" where "userId" = ${person.id}`)
      .split(',')
      .sort(),
    [...scope].sort(),
  );

  const profiles = await ok(units(adminCookie, 'query', 'listProfiles', undefined));
  const row = profiles.users.find((profile) => profile.userId === person.id);
  assert.ok(row?.isFinanceMember);
  assert.deepEqual([...row.scopeOrganisationIds].sort(), [...scope].sort());

  // Trocar a lista inteira: fica só Juazeiro.
  await ok(units(adminCookie, 'mutation', 'setScope', { userId: person.id, organisationIds: [orgIdOf('Juazeiro')] }));
  assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${person.id}`), '1');

  // Organização que não é unidade (a pessoal do admin) é recusada, e nada muda.
  const personalOrg = db(
    `select o.id from "Organisation" o where o.type = 'PERSONAL'
     and not exists (select 1 from "RevalleUnit" u where u."organisationId" = o.id) limit 1`,
  );
  if (personalOrg) {
    const refused = await units(adminCookie, 'mutation', 'setScope', {
      userId: person.id,
      organisationIds: [personalOrg],
    });
    assert.equal(refused.status, 400, refused.text);
    assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${person.id}`), '1');
  }

  await ok(units(adminCookie, 'mutation', 'setScope', { userId: person.id, organisationIds: [] }));
  assert.equal(db(`select count(*) from "RevalleUnitScope" where "userId" = ${person.id}`), '0');
});
