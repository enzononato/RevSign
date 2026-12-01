// v.28: a unidade ligada ao código do RH ("Unidade no RH", `revalle.units.hrUnits` e `revalle.units.setHrUnitName`).
// Confere:
//   - usuário comum recebe 403 na lista e na troca; nada muda;
//   - a lista traz os valores distintos de unidade da base do RH com as pessoas ativas (sem dado pessoal);
//   - o admin troca a Unidade no RH de uma unidade de teste para "RV-TS" (código do seed) e "Criar times a partir dos
//     setores do RH" cria os times com o nome ajustado ("ESTAGIO - TS" → "Estágio", "ARMAZEM - TS" → "Armazém"), sem
//     repetir o time "ESTAGIO" feito à mão (que não é renomeado) e sem o setor só de desligados;
//   - outra unidade não pode usar o mesmo código (409 `REVALLE_HR_UNIT_IN_USE`, sem acento nem maiúsculas).
//
// Base do RH de teste: bloco `unidade-codigo-rh` de `revalle/colaboradores/dev-seed.sql` (pessoas FICTÍCIAS 15 a 18,
// exclusivas deste teste), aplicado no `before` (idempotente). Nada é gravado na base do RH além desse bloco do seed.
// Sessões: REVSIGN_ADMIN_* (rsadmin, ADMIN) e REVSIGN_USER_* (usuário comum). As unidades de teste são apagadas no fim.
// Nunca imprime CPF, nome, senha nem token.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { db, disableLegacyUnitScope, signIn, trpcAs } from './helpers.mjs';

disableLegacyUnitScope();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const CODE = 'RV-TS';

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;

const baseSql = (query) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'revsign-hml-colaboradores-db-1',
      'psql',
      '-U',
      'postgres',
      '-d',
      'colaboradores',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { encoding: 'utf8', input: query },
  ).trim();

const data = (res) => res.body?.result?.data?.json;
const errorCode = (res) => res.body?.error?.json?.data?.code;
const units = (cookie, kind, name, input) => trpcAs(cookie, kind, `revalle.units.${name}`, input);

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const hrNameOf = (organisationId) =>
  db(`select "hrUnitName" from "RevalleUnit" where "organisationId" = ${sql(organisationId)}`);
const teamNamesOf = (organisationId) =>
  db(`select name from "Team" where "organisationId" = ${sql(organisationId)} order by name`)
    .split('\n')
    .filter(Boolean);

let userCookie;
let adminCookie;
const created = [];

const createUnit = async (label) => {
  const { organisationId } = await ok(
    units(adminCookie, 'mutation', 'create', {
      name: `Unidade Codigo ${label} ${RUN}`,
      hrUnitName: `TESTE CODIGO ${label} ${RUN}`,
      createTeamsFromHr: false,
    }),
  );

  created.push(organisationId);

  return organisationId;
};

before(async () => {
  assert.ok(user.email && user.password, 'defina REVSIGN_USER_EMAIL e REVSIGN_USER_PASSWORD');
  assert.ok(admin.email && admin.password, 'defina REVSIGN_ADMIN_EMAIL e REVSIGN_ADMIN_PASSWORD');

  // Bloco idempotente do dev-seed (só a base FICTÍCIA de teste do RH).
  const seed = readFileSync('revalle/colaboradores/dev-seed.sql', 'utf8');
  const block = seed.match(/-- unidade-codigo-rh:inicio\n([\s\S]*?)-- unidade-codigo-rh:fim/)?.[1];

  assert.ok(block, 'bloco unidade-codigo-rh ausente do dev-seed.sql');
  baseSql(block);

  // Uma execução anterior interrompida pode ter deixado o código preso numa unidade de teste: solta.
  db(
    `update "RevalleUnit" set "hrUnitName" = 'TESTE CODIGO ANTIGO ' || "organisationId"
     where lower("hrUnitName") = lower(${sql(CODE)})
       and "organisationId" in (select id from "Organisation" where name like 'Unidade Codigo %')`,
  );

  [userCookie, adminCookie] = await Promise.all([
    signIn(user.email, user.password),
    signIn(admin.email, admin.password),
  ]);
});

after(() => {
  for (const organisationId of created) {
    // A unidade de teste sai inteira (times, membros e a marca de unidade vão junto). Se a organização não puder sair,
    // pelo menos o código fica livre para a próxima execução.
    try {
      // As linhas de configuração, claim e portal que `createOrganisation` cria junto saem também (como no desfazer de
      // `createUnit`).
      const [settingsId, claimId, portalId] = db(
        `select "organisationGlobalSettingsId" || '|' || "organisationClaimId" || '|' || "organisationAuthenticationPortalId"
         from "Organisation" where id = ${sql(organisationId)}`,
      ).split('|');

      db(`delete from "Organisation" where id = ${sql(organisationId)}`);

      if (settingsId) {
        db(`delete from "OrganisationGlobalSettings" where id = ${sql(settingsId)}`);
        db(`delete from "OrganisationClaim" where id = ${sql(claimId)}`);
        db(`delete from "OrganisationAuthenticationPortal" where id = ${sql(portalId)}`);
      }
    } catch {
      db(
        `update "RevalleUnit" set "hrUnitName" = 'TESTE CODIGO ANTIGO ' || "organisationId" where "organisationId" = ${sql(organisationId)}`,
      );
    }
  }
});

test('usuário comum recebe 403 na lista e na troca; nada muda', async () => {
  const organisationId = await createUnit('A');

  const list = await units(userCookie, 'query', 'hrUnits', undefined);
  assert.equal(list.status, 403, list.text);

  const change = await units(userCookie, 'mutation', 'setHrUnitName', { organisationId, hrUnitName: CODE });
  assert.equal(change.status, 403, change.text);

  assert.equal(hrNameOf(organisationId), `TESTE CODIGO A ${RUN}`);
});

test('a lista traz as unidades do RH com as pessoas ativas, sem dado pessoal', async () => {
  const result = await ok(units(adminCookie, 'query', 'hrUnits', undefined));

  assert.equal(result.hrAvailable, true, 'a base do RH de teste precisa responder');

  const option = result.options.find((item) => item.unidade === CODE);

  assert.ok(option, `${CODE} na lista`);
  // Seed: 2 ativos + 1 afastado contam; o desligado não.
  assert.equal(option.activePeople, 3);
  assert.equal(option.usedBy, null);
  assert.deepEqual(Object.keys(option).sort(), ['activePeople', 'unidade', 'usedBy']);

  // As unidades por nome da base de teste continuam na lista.
  assert.ok(result.options.some((item) => item.unidade === 'Juazeiro'));
});

test('admin troca a Unidade no RH e os times saem com o nome ajustado, sem repetir', async () => {
  const organisationId = await createUnit('B');

  // Time feito à mão antes: não é renomeado e conta como o "Estágio".
  await ok(units(adminCookie, 'mutation', 'createTeam', { organisationId, name: 'ESTAGIO' }));

  await ok(units(adminCookie, 'mutation', 'setHrUnitName', { organisationId, hrUnitName: ` ${CODE} ` }));
  assert.equal(hrNameOf(organisationId), CODE);

  const detail = await ok(units(adminCookie, 'query', 'get', { organisationId }));
  assert.equal(detail.unit.hrUnitName, CODE);

  const first = await ok(units(adminCookie, 'mutation', 'createTeamsFromHr', { organisationId }));

  assert.equal(first.hrAvailable, true);
  assert.equal(first.setorCount, 2, 'Estágio e Armazém (o setor só de desligados não conta)');
  assert.deepEqual(first.created, ['Armazém']);

  const names = teamNamesOf(organisationId);
  assert.ok(names.includes('ESTAGIO'), names.join(', '));
  assert.ok(names.includes('Armazém'), names.join(', '));
  const fold = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  assert.ok(!names.some((name) => fold(name) === 'estagio' && name !== 'ESTAGIO'), names.join(', '));
  assert.ok(!names.some((name) => /- TS$/i.test(name)), names.join(', '));
  assert.ok(!names.some((name) => /comercial/i.test(name)), names.join(', '));

  // Rodar de novo não cria nada.
  const again = await ok(units(adminCookie, 'mutation', 'createTeamsFromHr', { organisationId }));
  assert.deepEqual(again.created, []);
  assert.deepEqual(teamNamesOf(organisationId), names);

  // A lista mostra quem usa o código.
  const list = await ok(units(adminCookie, 'query', 'hrUnits', undefined));
  assert.equal(list.options.find((item) => item.unidade === CODE)?.usedBy?.organisationId, organisationId);

  // Salvar o mesmo valor de novo na mesma unidade não é recusado.
  await ok(units(adminCookie, 'mutation', 'setHrUnitName', { organisationId, hrUnitName: CODE }));
});

test('outra unidade não pode usar o mesmo código', async () => {
  const owner = db(`select "organisationId" from "RevalleUnit" where "hrUnitName" = ${sql(CODE)}`);
  assert.ok(owner, 'o teste anterior liga uma unidade a RV-TS');

  const organisationId = await createUnit('C');

  for (const hrUnitName of [CODE, 'rv-ts']) {
    const res = await units(adminCookie, 'mutation', 'setHrUnitName', { organisationId, hrUnitName });

    assert.equal(res.status, 409, res.text);
    assert.equal(errorCode(res), 'REVALLE_HR_UNIT_IN_USE', res.text);
  }

  assert.equal(hrNameOf(organisationId), `TESTE CODIGO C ${RUN}`);

  // Criar uma unidade nova com o código já usado também é recusado.
  const duplicate = await units(adminCookie, 'mutation', 'create', {
    name: `Unidade Codigo D ${RUN}`,
    hrUnitName: 'Rv-Ts',
    createTeamsFromHr: false,
  });
  assert.equal(duplicate.status, 409, duplicate.text);
});
