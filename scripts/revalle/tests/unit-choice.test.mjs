// v.27, Task 3: tela obrigatória "Suas unidades" (`revalle.unitChoice.{get,save}`) e o portão no layout logado (ver
// docs/superpowers/specs/2026-11-30-unidade-do-colaborador-design.md, "Tela Suas unidades" e "Regras de passagem").
//   - conta da empresa sem escolha confirmada vai à tela em qualquer página logada, menos a Caixa de entrada e a própria
//     tela; o admin do sistema ainda sem escolha abre o /admin; a conta de fora da empresa nunca é levada à tela (abrir a
//     tela leva à Caixa de entrada), `get` vem vazio e `save` dá 403;
//   - v.32, com os times padrão criados: o "setor" é um time padrão, obrigatório, e "Meu setor não aparece" não vale (400);
//   - `get` preenche a unidade pelo RH (vínculo de CPF); o time só vem marcado se o setor do RH tiver o nome de um padrão;
//   - salvar: Membro do time padrão, escolha SELF confirmada com `standardTeamChosenAt`, e os documentos do espaço pessoal
//     vão para a unidade; salvar de novo: 403 `UNIT_CHOICE_LOCKED` ("Para mudar, fale com o TI");
//   - duas abas salvando ao mesmo tempo: uma salva, a outra recebe 403; uma entrada só no time;
//   - time que não existe na lista: 400 e nada salvo; quem não é do Financeiro nem da Contabilidade não escolhe notas (403);
//   - o que o TI fez (ADMIN) vence o RH no preenchimento; o Gerente que fica no mesmo time continua Gerente; quem já tinha
//     unidades continua nelas, e o time vale em todas;
//   - Financeiro: as unidades cujas notas acompanha viram `RevalleUnitScope` à parte, sem exigir time nelas;
//   - o portão também nos pedidos de dados (`.data`) da navegação no navegador;
//   - duas abas: o documento do espaço pessoal vai uma vez só (um evento no histórico);
//     (a troca de um time antigo, os documentos que acompanham e o portão antes e depois do botão estão em
//     standard-teams.test.mjs);
//   - I3 (revisão final): o admin do sistema confirma as unidades e os documentos do espaço pessoal dele ficam lá (como
//     no "Organizar pelo RH").
//
// Base do RH de teste (`revalle/colaboradores/dev-seed.sql`, só leitura): "Teste Cadastro" (11144477735) é de Juazeiro,
// Recursos Humanos. Cada cadastro (`createConfirmedAccount`) solta o vínculo desse CPF da conta anterior: a conta do RH
// é a última criada. "Teste Folha Ativo" (42000000320) é de Serrinha, Logística (nome de um time padrão; a suíte hr-inactivation grava e tira o vínculo dela); o
// vínculo dela é posto por SQL numa conta desta suíte e sai no fim.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, de fora da empresa) e REVSIGN_ADMIN_* (rsadmin, ADMIN). Contas desta suíte
// nascem pelo cadastro e ficam (como nas outras suítes de unidade).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  disableAutoUnitChoice,
  disableLegacyUnitScope,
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
const PASSWORD = `Unidades-${RUN}-Senha1`;
const SETOR = 'Departamento Pessoal';
const LOGISTICA_CPF = '42000000320';
const LOCKED_MESSAGE = 'Para mudar, fale com o TI';

const data = (res) => res.body?.result?.data?.json;
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

const getChoice = (cookie) => trpcAs(cookie, 'query', 'revalle.unitChoice.get', undefined);
const saveChoice = (cookie, input) => trpcAs(cookie, 'mutation', 'revalle.unitChoice.save', input);

// Pedido de página pela sessão, sem seguir o redirecionamento.
const page = async (cookie, pathname) => {
  const res = await fetch(`${BASE_URL}${pathname}`, { headers: { Cookie: cookie }, redirect: 'manual' });

  await res.arrayBuffer();

  return { status: res.status, location: res.headers.get('location') };
};

// Pedido de dados da navegação no navegador (`<rota>.data`), sem seguir o redirecionamento. O React Router responde o
// redirecionamento num 202 com o destino no corpo.
const dataRequest = async (cookie, pathname) => {
  const res = await fetch(`${BASE_URL}${pathname}.data`, { headers: { Cookie: cookie }, redirect: 'manual' });

  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
};

const assertDataRedirect = (res, pathname, what) => {
  assert.ok([202, 204, 301, 302, 303, 307].includes(res.status), `${what}: ${res.status}`);
  assert.ok(`${res.location ?? ''} ${res.text}`.includes(pathname), `${what}: ${res.text.slice(0, 200)}`);
};

const locationPath = (location) => (location ? new URL(location, BASE_URL).pathname : null);

const assertRedirect = (res, pathname, what) => {
  assert.ok([301, 302, 303, 307].includes(res.status), `${what}: ${res.status} ${res.location}`);
  assert.equal(locationPath(res.location), pathname, what);
};

const personalTeamOf = (userId) => {
  const [id, url] = db(
    `select t.id || '|' || t.url from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${Number(userId)} order by t.id limit 1`,
  ).split('|');

  return { id: Number(id), url };
};

const choiceOf = (userId) => {
  const row = db(
    `select json_build_object('primary', "primaryOrganisationId", 'setor', setor, 'noTeam', "noTeam", 'source', source, 'confirmedAt', "confirmedAt", 'chosenAt', "standardTeamChosenAt") from "RevalleUnitChoice" where "userId" = ${userId}`,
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

// Entradas da pessoa nos grupos internos de time de uma unidade (uma por time e papel).
const teamEntriesIn = (userId, organisationId) =>
  Number(
    db(
      `select count(*) from "OrganisationGroupMember" ogm
         join "OrganisationGroup" g on g.id = ogm."groupId"
         join "OrganisationMember" om on om.id = ogm."organisationMemberId"
       where g.type = 'INTERNAL_TEAM' and om."userId" = ${userId} and om."organisationId" = '${organisationId}'`,
    ),
  );

const isOrgMember = (userId, organisationId) =>
  db(
    `select count(*) from "OrganisationMember" where "userId" = ${userId} and "organisationId" = '${organisationId}'`,
  ) === '1';

// Põe a pessoa numa unidade como o TI faria (organização e, se vier, o time com o papel), direto no banco.
const placeBySql = (userId, organisationId, { teamId, role } = {}) => {
  const memberId = `rsucm_${RUN}_${userId}_${organisationId.slice(-6)}`;

  db(
    `insert into "OrganisationMember" (id, "userId", "organisationId", "updatedAt") values ('${memberId}', ${userId}, '${organisationId}', now()) on conflict do nothing`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'rsucg_' || md5(random()::text), g.id, '${memberId}' from "OrganisationGroup" g where g."organisationId" = '${organisationId}' and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MEMBER' on conflict do nothing`,
  );

  if (teamId) {
    db(
      `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'rsucg_' || md5(random()::text), tg."organisationGroupId", '${memberId}' from "TeamGroup" tg join "OrganisationGroup" g on g.id = tg."organisationGroupId" where tg."teamId" = ${teamId} and tg."teamRole" = '${role}' and g.type = 'INTERNAL_TEAM' on conflict do nothing`,
    );
  }
};

const movedEvents = (envelopeId) =>
  Number(
    db(
      `select count(*) from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_MOVED_TO_UNIT'`,
    ),
  );

const fx = {};

const ready = () => Boolean(user.email && user.password && admin.email && admin.password);

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!ready()) {
      t.skip('REVSIGN_USER_* e REVSIGN_ADMIN_* são necessários');

      return;
    }

    await fn(t);
  });

after(() => {
  if (ready()) {
    db(`delete from "RevalleEmailLink" where cpf = '${LOGISTICA_CPF}'`);
  }
});

before(async () => {
  if (!ready()) {
    return;
  }

  fx.userCookie = await signIn(user.email, user.password);
  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where email = '${admin.email}'`));

  await ensureStandardTeams(fx.adminCookie);

  fx.juazeiro = standardTeamOf('Juazeiro', SETOR);
  fx.other = standardTeamOf('Petrolina', SETOR);

  // Ordem: a conta do RH é a última (fica com o vínculo do CPF "Teste Cadastro").
  fx.blank = await createConfirmedAccount({
    email: `unidades-vazia-${RUN}@revalle.com.br`,
    name: 'Unidades Vazia',
    password: PASSWORD,
    unitChoice: false,
  });
  fx.twin = await createConfirmedAccount({
    email: `unidades-abas-${RUN}@revalle.com.br`,
    name: 'Unidades Duas Abas',
    password: PASSWORD,
    unitChoice: false,
  });
  fx.finance = await createConfirmedAccount({
    email: `unidades-fin-${RUN}@revalle.com.br`,
    name: 'Unidades Financeiro',
    password: PASSWORD,
    unitChoice: false,
  });
  fx.itPlaced = await createConfirmedAccount({
    email: `unidades-ti-${RUN}@revalle.com.br`,
    name: 'Unidades Pelo TI',
    password: PASSWORD,
    unitChoice: false,
  });
  fx.sysAdmin = await createConfirmedAccount({
    email: `unidades-admin-${RUN}@revalle.com.br`,
    name: 'Unidades Admin do Sistema',
    password: PASSWORD,
    unitChoice: false,
  });
  fx.hr = await createConfirmedAccount({
    email: `unidades-rh-${RUN}@revalle.com.br`,
    name: 'Unidades Pelo RH',
    password: PASSWORD,
    unitChoice: false,
  });

  const financeMember = await trpcAs(fx.adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: fx.finance.id,
    member: true,
  });

  assert.equal(financeMember.status, 200, financeMember.text);

  // Um documento no espaço pessoal (como antes da v.27): sai pela API e vai por SQL ao pessoal da conta.
  const personalDoc = async (account, label) => {
    const created = await retryCreateOnStaleSocket(() =>
      createEnvelope({
        recipients: [{ email: `unidades-dest-${label}-${RUN}@revalle.com.br` }],
        title: `[TESTE] suas unidades ${label} ${RUN}`,
      }),
    );

    assert.equal(created.status, 200, created.text);
    db(
      `update "Envelope" set "teamId" = ${personalTeamOf(account.id).id}, "userId" = ${account.id}, "folderId" = null where id = '${created.id}'`,
    );

    return created.id;
  };

  fx.personalDoc = await personalDoc(fx.hr, 'rh');
  fx.twinDoc = await personalDoc(fx.twin, 'abas');
  fx.sysAdminDoc = await personalDoc(fx.sysAdmin, 'admin');
});

sessionTest(
  'portão: conta da empresa sem escolha vai à tela, menos na Caixa de entrada; a de fora, nunca',
  async () => {
    const account = fx.blank;

    assertRedirect(await page(account.cookie, '/settings/profile'), '/suas-unidades', 'perfil');
    assertRedirect(await page(account.cookie, `/t/${fx.juazeiro.teamUrl}/documents`), '/suas-unidades', 'documentos');
    assertRedirect(
      await page(account.cookie, `/t/${personalTeamOf(account.id).url}/documents`),
      '/suas-unidades',
      'pessoal',
    );
    assert.equal((await page(account.cookie, '/inbox')).status, 200, 'a Caixa de entrada fica aberta');
    assert.equal((await page(account.cookie, '/suas-unidades')).status, 200, 'a tela abre');

    // Pedidos de dados da navegação no navegador: o mesmo portão.
    assertDataRedirect(
      await dataRequest(account.cookie, `/t/${fx.juazeiro.teamUrl}/documents`),
      '/suas-unidades',
      'documentos.data',
    );
    assertDataRedirect(await dataRequest(account.cookie, '/settings/profile'), '/suas-unidades', 'perfil.data');

    const inboxData = await dataRequest(account.cookie, '/inbox');

    assert.equal(inboxData.status, 200, `inbox.data: ${inboxData.status}`);
    assert.ok(!inboxData.text.includes('/suas-unidades'), 'inbox.data não leva à tela');

    // Conta de fora da empresa (admin@hml.local): nunca a tela.
    assert.equal((await page(fx.userCookie, '/settings/profile')).status, 200, 'externa: perfil');
    assertRedirect(await page(fx.userCookie, '/suas-unidades'), '/inbox', 'externa: a tela leva à Caixa de entrada');

    const got = await getChoice(fx.userCookie);

    assert.equal(got.status, 200, got.text);
    assert.equal(data(got).isCompanyAccount, false);

    const refused = await saveChoice(fx.userCookie, {
      primaryOrganisationId: fx.juazeiro.organisationId,
      setor: SETOR,
      noTeam: false,
      organisationIds: [fx.juazeiro.organisationId],
    });

    assert.equal(refused.status, 403, refused.text);

    // O admin do sistema ainda sem escolha abre o /admin, mas não as outras páginas.
    const before = db(
      `select coalesce("standardTeamChosenAt"::text, '') from "RevalleUnitChoice" where "userId" = ${fx.adminId}`,
    );

    try {
      if (before) {
        db(`update "RevalleUnitChoice" set "standardTeamChosenAt" = null where "userId" = ${fx.adminId}`);
      }

      assert.equal((await page(fx.adminCookie, '/admin/stats')).status, 200, 'admin: /admin/stats');

      const adminData = await dataRequest(fx.adminCookie, '/admin/stats');

      assert.equal(adminData.status, 200, `admin: /admin/stats.data ${adminData.status}`);
      assert.ok(!adminData.text.includes('/suas-unidades'), 'admin: /admin.data não leva à tela');
      assertRedirect(await page(fx.adminCookie, '/settings/profile'), '/suas-unidades', 'admin: perfil');
    } finally {
      if (before) {
        db(
          `update "RevalleUnitChoice" set "standardTeamChosenAt" = ${sqlText(before)}::timestamp where "userId" = ${fx.adminId}`,
        );
      }
    }
  },
);

sessionTest('salvar com a unidade do RH e um time padrão: Membro, documentos levados; de novo, 403', async () => {
  const got = await getChoice(fx.hr.cookie);

  assert.equal(got.status, 200, got.text);

  const form = data(got);

  assert.equal(form.isCompanyAccount, true);
  assert.equal(form.confirmedAt, null);
  assert.equal(form.prefillFrom, 'HR');
  assert.equal(form.primaryOrganisationId, fx.juazeiro.organisationId);
  assert.equal(form.standardTeams, true);
  assert.equal(form.setor, null, 'o setor do RH (Recursos Humanos) não é um time padrão: o time fica vazio');
  assert.deepEqual(
    form.setores,
    db(`select string_agg(name, '|' order by position) from "RevalleStandardTeam"`).split('|'),
    'os times padrão, na ordem da lista',
  );

  const saved = await saveChoice(fx.hr.cookie, {
    primaryOrganisationId: form.primaryOrganisationId,
    setor: 'departamento  PESSOAL',
    noTeam: false,
    organisationIds: [form.primaryOrganisationId],
  });

  assert.equal(saved.status, 200, saved.text);
  assert.equal(data(saved).redirectTo, `/t/${fx.juazeiro.teamUrl}/documents`);
  assert.equal(teamRoleOf(fx.hr.id, fx.juazeiro.teamId), 'MEMBER');

  const choice = choiceOf(fx.hr.id);

  assert.equal(choice.source, 'SELF');
  assert.equal(choice.primary, fx.juazeiro.organisationId);
  assert.equal(choice.setor, SETOR);
  assert.ok(choice.confirmedAt, 'escolha confirmada');
  assert.ok(choice.chosenAt, 'time padrão escolhido');

  assert.equal(
    Number(db(`select "teamId" from "Envelope" where id = '${fx.personalDoc}'`)),
    fx.juazeiro.teamId,
    'o documento do espaço pessoal foi para o time da unidade',
  );

  // Depois de salvar, as páginas abrem (a tela não volta).
  assert.equal((await page(fx.hr.cookie, '/settings/profile')).status, 200);
  assertRedirect(await page(fx.hr.cookie, '/suas-unidades'), `/t/${fx.juazeiro.teamUrl}/documents`, 'a tela não volta');

  const again = await saveChoice(fx.hr.cookie, {
    primaryOrganisationId: fx.other.organisationId,
    setor: SETOR,
    noTeam: false,
    organisationIds: [fx.other.organisationId],
  });

  assert.equal(again.status, 403, again.text);
  assert.ok(again.text.includes('UNIT_CHOICE_LOCKED'), again.text);
  assert.ok(again.text.includes(LOCKED_MESSAGE), again.text);
  assert.equal(isOrgMember(fx.hr.id, fx.other.organisationId), false, 'a segunda tentativa não mudou nada');
});

sessionTest('duas abas salvando ao mesmo tempo: uma salva, a outra recebe 403; uma entrada só no time', async () => {
  const input = {
    primaryOrganisationId: fx.juazeiro.organisationId,
    setor: SETOR,
    noTeam: false,
    organisationIds: [fx.juazeiro.organisationId],
  };

  const results = await Promise.all([saveChoice(fx.twin.cookie, input), saveChoice(fx.twin.cookie, input)]);
  const statuses = results.map((res) => res.status).sort();

  assert.deepEqual(statuses, [200, 403], results.map((res) => res.text).join('\n'));
  assert.equal(teamEntriesIn(fx.twin.id, fx.juazeiro.organisationId), 1);
  assert.equal(choiceOf(fx.twin.id).source, 'SELF');

  // O documento do espaço pessoal foi uma vez só.
  assert.equal(Number(db(`select "teamId" from "Envelope" where id = '${fx.twinDoc}'`)), fx.juazeiro.teamId);
  assert.equal(movedEvents(fx.twinDoc), 1, 'um evento de mudança só');
});

sessionTest('o setor do RH com nome de time padrão vem marcado', async () => {
  const account = fx.blank;

  db(`delete from "RevalleEmailLink" where cpf = '${LOGISTICA_CPF}'`);
  db(`insert into "RevalleEmailLink" (id, email, cpf) values ('rsucb_${RUN}', '${account.email}', '${LOGISTICA_CPF}')`);

  try {
    const form = data(await getChoice(account.cookie));

    assert.equal(form.prefillFrom, 'HR');
    assert.equal(form.primaryOrganisationId, standardTeamOf('Serrinha', 'Logística').organisationId);
    assert.equal(form.setor, 'Logística');
  } finally {
    db(`delete from "RevalleEmailLink" where cpf = '${LOGISTICA_CPF}'`);
  }
});

sessionTest(
  'o que o TI fez vence o RH; o Gerente que fica no time continua; o time vale em todas as unidades',
  async () => {
    const account = fx.itPlaced;

    // O vínculo do CPF "Teste Cadastro" (RH: Juazeiro, Recursos Humanos) passa para esta conta; o TI a pôs como Gerente no
    // time em Juazeiro, só na organização da outra unidade, e escolheu a outra unidade como principal.
    db(`delete from "RevalleEmailLink" where cpf = '11144477735'`);
    db(`insert into "RevalleEmailLink" (id, email, cpf) values ('rsucl_${RUN}', '${account.email}', '11144477735')`);
    placeBySql(account.id, fx.juazeiro.organisationId, { teamId: fx.juazeiro.teamId, role: 'MANAGER' });
    placeBySql(account.id, fx.other.organisationId);
    db(
      `insert into "RevalleUnitChoice" ("userId", "primaryOrganisationId", setor, source, "updatedById", "updatedAt") values (${account.id}, '${fx.juazeiro.organisationId}', ${sqlText(SETOR)}, 'ADMIN', ${fx.adminId}, now())`,
    );

    const got = await getChoice(account.cookie);

    assert.equal(got.status, 200, got.text);

    const form = data(got);

    assert.equal(form.prefillFrom, 'CURRENT');
    assert.equal(form.primaryOrganisationId, fx.juazeiro.organisationId);
    assert.equal(form.setor, SETOR, 'o time em que o TI a colocou');
    assert.deepEqual([...form.organisationIds].sort(), [fx.juazeiro.organisationId, fx.other.organisationId].sort());

    // Só Juazeiro no pedido: a outra unidade, de que ela já era, continua e ganha o mesmo time.
    const saved = await saveChoice(account.cookie, {
      primaryOrganisationId: fx.juazeiro.organisationId,
      setor: SETOR,
      noTeam: false,
      organisationIds: [fx.juazeiro.organisationId],
    });

    assert.equal(saved.status, 200, saved.text);
    assert.equal(teamRoleOf(account.id, fx.juazeiro.teamId), 'MANAGER', 'ficou no mesmo time: continua Gerente');
    assert.equal(teamEntriesIn(account.id, fx.juazeiro.organisationId), 1);
    assert.equal(teamRoleOf(account.id, fx.other.teamId), 'MEMBER', 'a outra unidade com o mesmo time');
    assert.equal(teamEntriesIn(account.id, fx.other.organisationId), 1);

    const choice = choiceOf(account.id);

    assert.equal(choice.source, 'SELF');
    assert.equal(choice.primary, fx.juazeiro.organisationId);
  },
);

sessionTest('sem time, ou com um time fora da lista: 400 e nada salvo', async () => {
  const account = fx.blank;
  const base = { primaryOrganisationId: fx.juazeiro.organisationId, organisationIds: [fx.juazeiro.organisationId] };

  for (const input of [
    { ...base, setor: null, noTeam: true },
    { ...base, setor: 'Recursos Humanos', noTeam: false },
  ]) {
    const refused = await saveChoice(account.cookie, input);

    assert.equal(refused.status, 400, refused.text);
    assert.ok(refused.text.includes('Escolha o time.'), refused.text);
  }

  // Com os times padrão não há "setor sem time" para registrar.
  const shown = await trpcAs(account.cookie, 'mutation', 'revalle.unitChoice.recordAttempt', {
    setor: 'Recursos Humanos',
    primaryOrganisationId: fx.juazeiro.organisationId,
    organisationIds: [fx.juazeiro.organisationId],
  });

  assert.equal(shown.status, 200, shown.text);
  assert.equal(data(shown).recorded, 0);

  // Quem não é do Financeiro nem da Contabilidade não escolhe notas.
  const notFinance = await saveChoice(account.cookie, {
    ...base,
    setor: SETOR,
    noTeam: false,
    financeOrganisationIds: [fx.juazeiro.organisationId],
  });

  assert.equal(notFinance.status, 403, notFinance.text);
  assert.equal(isOrgMember(account.id, fx.juazeiro.organisationId), false, 'nada foi salvo');
  assert.equal(choiceOf(account.id)?.confirmedAt ?? null, null);
});

sessionTest('Financeiro: as unidades cujas notas acompanha ficam à parte, sem exigir time nelas', async () => {
  const got = await getChoice(fx.finance.cookie);

  assert.equal(got.status, 200, got.text);
  assert.equal(data(got).isFinance, true);
  assert.deepEqual(data(got).coverageOrganisationIds, []);

  const saved = await saveChoice(fx.finance.cookie, {
    primaryOrganisationId: fx.juazeiro.organisationId,
    setor: SETOR,
    noTeam: false,
    organisationIds: [fx.juazeiro.organisationId],
    financeOrganisationIds: [fx.juazeiro.organisationId, fx.other.organisationId],
  });

  assert.equal(saved.status, 200, saved.text);

  const scopes = db(
    `select string_agg("organisationId", ',' order by "organisationId") from "RevalleUnitScope" where "userId" = ${fx.finance.id}`,
  )
    .split(',')
    .filter(Boolean);

  assert.deepEqual(scopes, [fx.juazeiro.organisationId, fx.other.organisationId].sort());
  assert.equal(teamRoleOf(fx.finance.id, fx.juazeiro.teamId), 'MEMBER');
  assert.equal(teamEntriesIn(fx.finance.id, fx.other.organisationId), 0, 'cobrir não põe em time');
  assert.equal(isOrgMember(fx.finance.id, fx.other.organisationId), false, 'cobrir não põe na unidade');
});

sessionTest('I3: o admin do sistema confirma as unidades e o documento do espaço pessoal fica lá', async () => {
  const account = fx.sysAdmin;
  const personalTeamId = personalTeamOf(account.id).id;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);

  try {
    const saved = await saveChoice(account.cookie, {
      primaryOrganisationId: fx.juazeiro.organisationId,
      setor: SETOR,
      noTeam: false,
      organisationIds: [fx.juazeiro.organisationId],
    });

    assert.equal(saved.status, 200, saved.text);
    assert.ok(choiceOf(account.id).confirmedAt, 'escolha confirmada');
    assert.equal(teamRoleOf(account.id, fx.juazeiro.teamId), 'MEMBER');
    assert.equal(
      Number(db(`select "teamId" from "Envelope" where id = '${fx.sysAdminDoc}'`)),
      Number(personalTeamId),
      'o documento do espaço pessoal do admin foi levado',
    );
    assert.equal(movedEvents(fx.sysAdminDoc), 0, 'nenhum evento de mudança');
  } finally {
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
});
