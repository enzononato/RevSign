// v.20 (docs/superpowers/specs/2026-11-17-menu-documentos-design.md) e v.27 (docs/superpowers/specs/
// 2026-11-30-unidade-do-colaborador-design.md): o item "Documentos" do menu lateral, fora de uma página de time, vai ao
// último time aberto (cookie `revalle_last_team`, gravado ao abrir qualquer página de time) quando ele é um time da
// pessoa fora do espaço pessoal (inclusive outro time de unidade); senão ao time da unidade principal
// (`getPrimaryUnitTeam`: o time do setor na unidade principal, senão o de menor id lá, senão o primeiro time de unidade).
// O espaço pessoal fica escondido e travado: o cookie de um time pessoal é ignorado, e a conta que só tem o pessoal não
// vê o item (a página inicial a leva à Caixa de entrada). A página inicial (`/`) segue a mesma regra, com o cookie
// `preferred-team-url` do upstream no lugar do último time.
//
// Conta sem organização ao carregar a sessão continua voltando à própria organização pessoal (`getOrganisationSession`
// chama `ensurePersonalOrganisation`), ou ganha uma se não tiver (uma vez só, mesmo com pedidos ao mesmo tempo), menos
// conta desativada. Como o pessoal fica escondido, a conta recuperada não vê o item "Documentos".
//
// Montagem: o admin (REVSIGN_ADMIN_*) cria duas organizações pelas rotas do upstream (`organisation.create`,
// `team.create`, sem herdar membros), marcadas como unidade por SQL (`RevalleUnit`): a unidade 1 com os times A e B, a
// unidade 2 com o time C (ids em ordem: A < B < C). A conta "unidades" entra nos três pela rota do painel
// (`revalle.units.addMember`, Membro); a escolha de unidade (confirmada por `createConfirmedAccount`) é ajustada por SQL a
// cada caso. A conta "pessoal" fica só com o espaço pessoal. O HTML do servidor é conferido aqui (o menu sai certo sem
// piscar); o navegador (`browser/menu-documents.browser.mjs`) confere a navegação pelo menu. Sem a imagem do Playwright,
// só a parte do navegador é pulada. Prints em REVSIGN_MENU_SHOTS (pasta já criada), quando definido.

import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { sessionFor } from './account-helpers.mjs';
import {
  BASE_URL,
  createConfirmedAccount,
  db,
  fetchIdempotent,
  hasPlaywrightImage,
  PLAYWRIGHT_IMAGE,
  runBrowserScript,
  signIn,
  trpcAs,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Menu-${RUN}-Senha1`;
const SHOT_DIR = process.env.REVSIGN_MENU_SHOTS;
const LAST_TEAM_COOKIE = 'revalle_last_team';
const PREFERRED_TEAM_COOKIE = 'preferred-team-url';
const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;
const TEAM_B_NAME = 'Time Menu B';

const emailOf = (tag) => `menu-${tag}-${RUN}@revalle.com.br`;
const sql = (value) => (value === null || value === undefined ? 'null' : `'${String(value).replaceAll("'", "''")}'`);

const personalOrgOf = (userId) =>
  db(
    `select o.id from "Organisation" o join "OrganisationMember" m on m."organisationId" = o.id where m."userId" = ${Number(userId)} and o.type = 'PERSONAL' order by o."createdAt" limit 1`,
  );

const firstTeamOf = (orgId) => db(`select url from "Team" where "organisationId" = ${sql(orgId)} order by id limit 1`);

const membershipsOf = (userId) =>
  Number(db(`select count(*) from "OrganisationMember" where "userId" = ${Number(userId)}`));

const ownedPersonalOrgsOf = (userId) =>
  Number(db(`select count(*) from "Organisation" where "ownerUserId" = ${Number(userId)} and type = 'PERSONAL'`));

// Unidade principal e setor da escolha (já confirmada). Sem unidade principal: o primeiro time de unidade.
const setChoice = (userId, { organisationId = null, setor = null } = {}) =>
  db(
    `update "RevalleUnitChoice" set "primaryOrganisationId" = ${sql(organisationId)}, setor = ${sql(setor)} where "userId" = ${Number(userId)}`,
  );

// Sessão da organização como o menu carrega (o mesmo caminho que cria a pessoal quando falta).
const loadSession = (cookie) => trpcAs(cookie, 'query', 'organisation.internal.getOrganisationSession', undefined);

const organisationsOf = (res) => res.body?.result?.data?.json ?? [];

// HTML da página como o servidor manda (sem JavaScript). `extraCookie` soma um cookie ao da sessão.
const serverHtml = (pathname, cookie, extraCookie = '') =>
  fetchIdempotent(
    `${BASE_URL}${pathname}`,
    { headers: { Cookie: extraCookie ? `${cookie}; ${extraCookie}` : cookie } },
    (res) => res.text(),
  );

// Os destinos de "Documentos" no HTML (sem repetir). Fora de página de time, só o menu traz `/t/<time>/documents`.
const documentsHrefs = (html) => [
  ...new Set([...html.matchAll(/href="(\/t\/[^"/]+\/documents)"/g)].map((match) => match[1])),
];

// Para onde a página inicial manda (sem seguir o redirecionamento).
const homeTarget = async (cookie, extraCookie = '') => {
  const res = await fetch(`${BASE_URL}/`, {
    headers: { Cookie: extraCookie ? `${cookie}; ${extraCookie}` : cookie },
    redirect: 'manual',
  });

  await res.arrayBuffer();

  const location = res.headers.get('location');

  return location ? new URL(location, BASE_URL).pathname : `HTTP ${res.status} sem Location`;
};

const href = (teamUrl) => `/t/${teamUrl}/documents`;

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return res.body?.result?.data?.json;
};

let adminCookie;
// Conta nos times de unidade: { id, cookie, personalTeamUrl }.
let member;
// Conta só com o espaço pessoal: { id, cookie, personalTeamUrl }.
let personalOnly;
const units = {};
const teams = {};
// Conta recuperada (sem organização até a sessão carregar), para o navegador.
let healed = null;

const createUnit = async (label) => {
  const name = `Unidade Menu ${label} ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const organisationId = db(
    `select id from "Organisation" where name = ${sql(name)} order by "createdAt" desc limit 1`,
  );

  assert.ok(organisationId, `a organização ${name} não foi criada`);
  db(
    `insert into "RevalleUnit" ("organisationId", "hrUnitName") values (${sql(organisationId)}, 'TESTE MENU ${label} ${RUN}')`,
  );

  return organisationId;
};

const createTeam = async (organisationId, teamName, label) => {
  const teamUrl = `menu-${label}-${RUN}`;

  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', { organisationId, teamName, teamUrl, inheritMembers: false }),
  );

  return { id: Number(db(`select id from "Team" where url = ${sql(teamUrl)}`)), url: teamUrl };
};

before(async () => {
  assert.ok(admin.email && admin.password, 'REVSIGN_ADMIN_EMAIL e REVSIGN_ADMIN_PASSWORD são necessários');

  adminCookie = await signIn(admin.email, admin.password);

  units.one = await createUnit('1');
  units.two = await createUnit('2');
  teams.A = await createTeam(units.one, 'Time Menu A', 'a');
  teams.B = await createTeam(units.one, TEAM_B_NAME, 'b');
  teams.C = await createTeam(units.two, 'Time Menu C', 'c');

  const account = await createConfirmedAccount({
    email: emailOf('unidades'),
    name: 'Teste Menu Unidades',
    password: PASSWORD,
  });

  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
      organisationId: units.one,
      userId: account.id,
      teams: [
        { teamId: teams.A.id, role: 'MEMBER' },
        { teamId: teams.B.id, role: 'MEMBER' },
      ],
    }),
  );
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
      organisationId: units.two,
      userId: account.id,
      teams: [{ teamId: teams.C.id, role: 'MEMBER' }],
    }),
  );

  const memberPersonalOrg = personalOrgOf(account.id);

  assert.ok(memberPersonalOrg, 'a conta nova não tem organização pessoal');
  member = { ...account, personalTeamUrl: firstTeamOf(memberPersonalOrg) };

  const single = await createConfirmedAccount({
    email: emailOf('pessoal'),
    name: 'Teste Menu Pessoal',
    password: PASSWORD,
  });

  personalOnly = { ...single, personalTeamUrl: firstTeamOf(personalOrgOf(single.id)) };
});

test('sem unidade principal: Documentos e a página inicial vão ao time de unidade de menor id', async () => {
  setChoice(member.id);

  const html = await serverHtml('/notas-fiscais', member.cookie);

  assert.deepEqual(documentsHrefs(html), [href(teams.A.url)]);
  assert.equal(await homeTarget(member.cookie), href(teams.A.url));
});

test('unidade principal com o setor: Documentos e a página inicial vão ao time do setor; sem setor, ao de menor id da unidade', async () => {
  setChoice(member.id, { organisationId: units.one, setor: TEAM_B_NAME });

  assert.deepEqual(documentsHrefs(await serverHtml('/notas-fiscais', member.cookie)), [href(teams.B.url)]);
  assert.equal(await homeTarget(member.cookie), href(teams.B.url));

  // Sem setor, o time de menor id da unidade principal (o C, mesmo com A e B de id menor em outra unidade).
  setChoice(member.id, { organisationId: units.two });

  assert.deepEqual(documentsHrefs(await serverHtml('/notas-fiscais', member.cookie)), [href(teams.C.url)]);
  assert.equal(await homeTarget(member.cookie), href(teams.C.url));
});

test('o último time aberto vale quando é outro time de unidade; o do espaço pessoal e o de time alheio são ignorados', async () => {
  setChoice(member.id, { organisationId: units.one, setor: TEAM_B_NAME });

  // Outro time de unidade (de outra unidade e da mesma): o menu vai a ele.
  for (const team of [teams.C, teams.A]) {
    const html = await serverHtml('/notas-fiscais', member.cookie, `${LAST_TEAM_COOKIE}=${team.url}`);

    assert.deepEqual(documentsHrefs(html), [href(team.url)]);
  }

  // O time pessoal da própria conta e o de outra conta não viram link: volta ao time da unidade principal.
  for (const teamUrl of [member.personalTeamUrl, personalOnly.personalTeamUrl]) {
    const html = await serverHtml('/notas-fiscais', member.cookie, `${LAST_TEAM_COOKIE}=${teamUrl}`);

    assert.deepEqual(documentsHrefs(html), [href(teams.B.url)], `cookie ${teamUrl}`);
  }

  // A página inicial: o time preferido do upstream vale se é outro time de unidade; o pessoal é ignorado.
  assert.equal(await homeTarget(member.cookie, `${PREFERRED_TEAM_COOKIE}=${teams.C.url}`), href(teams.C.url));
  assert.equal(
    await homeTarget(member.cookie, `${PREFERRED_TEAM_COOKIE}=${member.personalTeamUrl}`),
    href(teams.B.url),
  );
});

test('conta só com o espaço pessoal: sem Documentos no menu (mesmo com o cookie do pessoal); a página inicial vai à Caixa de entrada', async () => {
  const res = await fetch(`${BASE_URL}/notas-fiscais`, {
    headers: { Cookie: personalOnly.cookie },
    redirect: 'manual',
  });
  const html = await res.text();

  assert.equal(res.status, 200, html.slice(0, 300));
  assert.ok(html.includes('href="/notas-fiscais"'), 'o menu não saiu no HTML');
  assert.deepEqual(documentsHrefs(html), []);

  const withCookie = await serverHtml(
    '/notas-fiscais',
    personalOnly.cookie,
    `${LAST_TEAM_COOKIE}=${personalOnly.personalTeamUrl}`,
  );

  assert.deepEqual(documentsHrefs(withCookie), []);
  assert.equal(await homeTarget(personalOnly.cookie), '/inbox');
});

// v.27: a recuperação da organização pessoal continua (upstream + `ensurePersonalOrganisation`), mas o pessoal fica
// escondido: a conta recuperada, sem time de unidade, não vê Documentos e a página inicial a leva à Caixa de entrada.
test('conta tirada da própria organização pessoal volta a ela ao carregar a sessão, sem criar outra', async () => {
  const account = await createConfirmedAccount({ email: emailOf('zero'), name: 'Teste Menu Zero', password: PASSWORD });
  const orgId = personalOrgOf(account.id);
  const teamUrl = firstTeamOf(orgId);

  db(`delete from "OrganisationMember" where "userId" = ${account.id}`);
  assert.equal(membershipsOf(account.id), 0);

  const ownedBefore = ownedPersonalOrgsOf(account.id);

  // Vários pedidos ao mesmo tempo: a trava por conta deixa só um refazer o vínculo.
  const sessions = await Promise.all(Array.from({ length: 5 }, () => loadSession(account.cookie)));

  for (const res of sessions) {
    assert.equal(res.status, 200, res.text);
    assert.equal(organisationsOf(res).length, 1, res.text);
  }

  assert.equal(membershipsOf(account.id), 1);
  assert.equal(ownedPersonalOrgsOf(account.id), ownedBefore, 'criou outra organização pessoal');
  assert.equal(personalOrgOf(account.id), orgId, 'não voltou para a própria organização pessoal');

  const [organisation] = organisationsOf(sessions[0]);

  assert.equal(organisation.id, orgId);
  assert.equal(organisation.currentOrganisationRole, 'ADMIN');
  assert.deepEqual(
    organisation.teams.map((team) => team.url),
    [teamUrl],
  );

  const res = await fetch(`${BASE_URL}/notas-fiscais`, { headers: { Cookie: account.cookie }, redirect: 'manual' });
  const html = await res.text();

  assert.equal(res.status, 200, html.slice(0, 300));
  assert.deepEqual(documentsHrefs(html), []);
  assert.equal(await homeTarget(account.cookie), '/inbox');

  // A tela também: ao entrar, o menu abre sem Documentos (navegador abaixo, quando houver a imagem).
  healed = { cookie: account.cookie };
});

test('conta sem organização nenhuma (criada fora do cadastro) ganha a pessoal uma vez só', async () => {
  const cookie = await sessionFor(emailOf('nova'));
  const userId = Number(db(`select id from "User" where email = '${emailOf('nova')}'`));

  assert.equal(membershipsOf(userId), 0);
  assert.equal(ownedPersonalOrgsOf(userId), 0);

  const sessions = await Promise.all(Array.from({ length: 5 }, () => loadSession(cookie)));

  for (const res of sessions) {
    assert.equal(res.status, 200, res.text);
    assert.equal(organisationsOf(res).length, 1, res.text);
  }

  assert.equal(membershipsOf(userId), 1);
  assert.equal(ownedPersonalOrgsOf(userId), 1);

  const [organisation] = organisationsOf(sessions[0]);

  assert.equal(organisation.type, 'PERSONAL');
  assert.equal(organisation.teams.length, 1);
});

test('conta desativada sem organização não ganha a pessoal', async () => {
  const account = await createConfirmedAccount({ email: emailOf('off'), name: 'Teste Menu Off', password: PASSWORD });

  db(`delete from "OrganisationMember" where "userId" = ${account.id}`);
  db(`update "User" set disabled = true where id = ${account.id}`);

  try {
    // O tRPC barra a conta desativada (403) antes de carregar a sessão.
    const session = await loadSession(account.cookie);

    assert.equal(session.status, 403, session.text);

    // A página carrega a sessão no servidor (a sessão continua válida depois de desativar), passando pela recuperação:
    // 200, sem o item Documentos, e nenhum vínculo criado.
    const res = await fetch(`${BASE_URL}/notas-fiscais`, { headers: { Cookie: account.cookie }, redirect: 'manual' });
    const html = await res.text();

    assert.equal(res.status, 200, html.slice(0, 300));
    assert.deepEqual(documentsHrefs(html), []);
    assert.equal(membershipsOf(account.id), 0);
    assert.equal(ownedPersonalOrgsOf(account.id), 1);
  } finally {
    db(`update "User" set disabled = false where id = ${account.id}`);
  }
});

test('navegador: Documentos pelo menu nos times de unidade, sem ele no espaço pessoal e na conta recuperada', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip(`imagem ${PLAYWRIGHT_IMAGE} ausente no Docker (docker pull ${PLAYWRIGHT_IMAGE})`);

    return;
  }

  setChoice(member.id, { organisationId: units.one, setor: TEAM_B_NAME });

  const browser = await runBrowserScript({
    script: 'menu-documents.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      lastTeamCookie: LAST_TEAM_COOKIE,
      oneYearInSeconds: ONE_YEAR_IN_SECONDS,
      member: {
        cookie: member.cookie,
        personalTeamUrl: member.personalTeamUrl,
        primaryTeamUrl: teams.B.url,
        otherUnitTeamUrl: teams.C.url,
      },
      personalOnly: { cookie: personalOnly.cookie },
      healed,
    },
    shotDir: SHOT_DIR,
    timeout: 240_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
