// v.27, Task 1: visibilidade pelo papel no time (substitui a chave `ownOnly` da v.26).
//   - a pessoa U é Membro do time A (unidade A) e Gerente do time B (unidade B). v.32: um time só por pessoa, com o mesmo
//     nome em cada unidade; por isso os dois times estão em unidades diferentes;
//   - no A, U lista só o que enviou e o que recebeu para assinar; o documento do colega dá 404 na API v2 (por id) e no
//     download pela API, e some da lista da tela;
//   - no B, U lista o documento do colega (e abre pela API);
//   - o admin do sistema, mesmo só Membro do time A, vê tudo (v.33: com NEXT_PRIVATE_REVALLE_CONTENT_OWNERS preenchida no app,
//     só com a permissão; sem ela, segue o papel dele no time);
//   - os modelos do time A continuam visíveis para U;
//   - a marca `RevalleUserVisibility.ownOnly` da v.26 não decide mais nada;
//   - a busca do menu (vários times) traz o documento do colega no B (Gerente) e não o do A (Membro); o arquivo pela
//     sessão do documento do colega no B abre;
//   - R1: quem é do Financeiro, só Membro do A e com a unidade no escopo, abre pelo time a nota fiscal enviada do colega
//     (estado da nota, bloco de conta, situação de envio, arquivo pela sessão, download pela API); o documento comum do
//     colega segue 404; sem a unidade no escopo, a nota também dá 404.
//   - I2 (revisão final): o Gerente do time B não promove o colega a Gerente (nem tira do time) pelas configurações do
//     time do upstream: numa unidade, membros, papéis e grupos só o admin do sistema muda (em Pessoas).
//
// Montagem: o admin cria as duas organizações e um time em cada pelas rotas do upstream (`organisation.create`, `team.create`,
// sem herdar membros); a marca de unidade (`RevalleUnit`) é gravada por SQL; as contas entram pelos times com o papel de
// cada um pela rota do painel (`revalle.units.addMember`). Os tokens de API das contas comuns seguem o aceite da Fase 7
// (promoção a ADMIN e a gerente só na criação do token).
//
// A nota fiscal é detectada pelo texto do PDF (DANFE) e enviada com conta e centro, como em units-visibility; a sugestão
// de conta só chama o Gemini falso da stack (assertNoPaidGeminiCalls).
//
// Sessões: REVSIGN_ADMIN_* (admin). As contas do teste nascem pelo cadastro. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  createConfirmedAccount,
  createEnvelope,
  danfePdfFile,
  db,
  ensureInvoiceAccounts,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Papel-${RUN}-Senha1`;

const data = (res) => res.body?.result?.data?.json;

let adminCookie;
let person;
let colleague;
let boss;
let finance;
let unitOrganisationId;
let unitBOrganisationId;
const teams = {};
const docs = {};

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const createTeam = async (organisationId, label) => {
  const teamUrl = `papel-${label.toLowerCase()}-${RUN}`;

  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      // v.32: um time só por pessoa, com o mesmo nome em todas as unidades.
      teamName: 'Time Papel',
      teamUrl,
      inheritMembers: false,
    }),
  );

  return Number(db(`select id from "Team" where url = '${teamUrl}'`));
};

// Token de API exige papel de gerente no time e, no RevSign, conta ADMIN. Só para esta chamada a conta entra no grupo
// MANAGER da organização (o time o tem como ADMIN) e vira ADMIN; depois volta ao papel que tinha.
const tokenFor = async (account, teamId) => {
  const tempId = `rspapm_${account.id}_${teamId}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId}
     on conflict do nothing`,
  );

  try {
    const token = await ok(
      trpcAs(account.cookie, 'mutation', 'apiToken.create', {
        teamId,
        tokenName: `papel-${RUN}`,
        expirationDate: null,
      }),
    );

    return token.token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

const newEnvelope = async (label, { apiToken, recipientEmail, type = 'DOCUMENT', pdf }) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: recipientEmail ?? `papel-${label}-${RUN}@revalle.com.br` }],
      title: `[TESTE] papel ${label} ${RUN}`,
      type,
      pdf,
      apiToken,
    }),
  );

  assert.equal(created.status, 200, created.text);

  return { id: created.id, itemId: created.envelope.envelopeItems[0].id };
};

const apiListIds = async (apiToken) => {
  const res = await api('GET', '/envelope?perPage=100', undefined, { apiToken });

  assert.equal(res.status, 200, res.text);

  return new Set(res.body.data.map((row) => row.id));
};

const apiGetStatus = async (apiToken, envelopeId) =>
  (await api('GET', `/envelope/${envelopeId}`, undefined, { apiToken })).status;

const apiDownloadStatus = (apiToken, itemId) =>
  fetchIdempotent(
    `${BASE_URL}/api/v2-beta/envelope/item/${itemId}/download?version=original`,
    { headers: { Authorization: `Bearer ${apiToken}` } },
    (res) => res.status,
  );

const sessionFileStatus = (cookie, { id, itemId }) =>
  fetchIdempotent(
    `${BASE_URL}/api/files/envelope/${id}/envelopeItem/${itemId}`,
    { headers: { Cookie: cookie } },
    (res) => res.status,
  );

const pageStatus = (cookie, pathname) =>
  fetchIdempotent(`${BASE_URL}${pathname}`, { headers: { Cookie: cookie }, redirect: 'manual' }, (res) => res.status);

const screenIds = async (cookie, teamId) => {
  const res = await trpcAs(
    cookie,
    'query',
    'document.findDocumentsInternal',
    { perPage: 100, query: RUN },
    { 'x-team-id': String(teamId) },
  );

  assert.equal(res.status, 200, res.text);

  return new Set((data(res)?.data ?? []).map((row) => row.envelopeId));
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  adminCookie = await signIn(admin.email, admin.password);

  const name = `Unidade Papel ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);

  unitOrganisationId = organisationId;

  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE PAPEL ${RUN}')`);

  teams.A = await createTeam(organisationId, 'A');

  // v.32: cada pessoa fica num time só por unidade. O time B (onde a pessoa é Gerente) é o da segunda unidade.
  const nameB = `Unidade Papel B ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name: nameB }));
  unitBOrganisationId = db(`select id from "Organisation" where name = '${nameB}' order by "createdAt" desc limit 1`);
  db(
    `insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${unitBOrganisationId}', 'TESTE PAPEL B ${RUN}')`,
  );
  teams.B = await createTeam(unitBOrganisationId, 'B');

  const account = (label) =>
    createConfirmedAccount({
      email: `papel-${label}-${RUN}@revalle.com.br`,
      name: `Papel ${label}`,
      password: PASSWORD,
    });

  person = await account('pessoa');
  colleague = await account('colega');
  boss = await account('chefe');
  finance = await account('financeiro');

  const addMember = (account, unitId, choice) =>
    ok(
      trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
        organisationId: unitId,
        userId: account.id,
        teams: [choice],
      }),
    );

  await addMember(person, organisationId, { teamId: teams.A, role: 'MEMBER' });
  await addMember(person, unitBOrganisationId, { teamId: teams.B, role: 'MANAGER' });
  await addMember(colleague, organisationId, { teamId: teams.A, role: 'MEMBER' });
  await addMember(colleague, unitBOrganisationId, { teamId: teams.B, role: 'MEMBER' });
  await addMember(boss, organisationId, { teamId: teams.A, role: 'MEMBER' });
  await addMember(finance, organisationId, { teamId: teams.A, role: 'MEMBER' });
  await ok(trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', { userId: finance.id, member: true }));
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.units.setScope', {
      userId: finance.id,
      organisationIds: [organisationId],
    }),
  );

  person.tokenA = await tokenFor(person, teams.A);
  person.tokenB = await tokenFor(person, teams.B);
  colleague.tokenA = await tokenFor(colleague, teams.A);
  colleague.tokenB = await tokenFor(colleague, teams.B);
  boss.tokenA = await tokenFor(boss, teams.A);
  finance.tokenA = await tokenFor(finance, teams.A);

  docs.mineA = await newEnvelope('meu-a', { apiToken: person.tokenA });
  docs.colleagueA = await newEnvelope('colega-a', { apiToken: colleague.tokenA });
  docs.toMeA = await newEnvelope('para-mim-a', { apiToken: colleague.tokenA, recipientEmail: person.email });
  docs.colleagueB = await newEnvelope('colega-b', { apiToken: colleague.tokenB });
  docs.templateA = await newEnvelope('modelo-a', { apiToken: colleague.tokenA, type: 'TEMPLATE' });

  // Nota fiscal do colega no A, já enviada (o rascunho comum é trabalho do dono e fica fora do perfil).
  await ensureInvoiceAccounts(adminCookie);
  docs.invoiceA = await newEnvelope('nf-a', { apiToken: colleague.tokenA, pdf: danfePdfFile(`papel nf ${RUN}`) });

  const classified = await ok(
    trpcAs(colleague.cookie, 'mutation', 'revalle.invoice.classify', { envelopeId: docs.invoiceA.id }),
  );

  assert.equal(classified?.isInvoice, 'YES', 'o PDF de teste não foi reconhecido como nota fiscal');

  const chosen = await chooseInvoice({
    cookie: colleague.cookie,
    envelopeId: docs.invoiceA.id,
    headers: { 'x-team-id': String(teams.A) },
  });

  assert.equal(chosen.status, 200, chosen.text);

  const sent = await api(
    'POST',
    '/envelope/distribute',
    { envelopeId: docs.invoiceA.id },
    { apiToken: colleague.tokenA },
  );

  assert.equal(sent.status, 200, sent.text);
});

after(() => {
  if (person?.id) {
    db(`delete from "RevalleUserVisibility" where "userId" = ${person.id}`);
  }

  if (boss?.id) {
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${boss.id}`);
  }

  if (finance?.id) {
    db(`delete from "RevalleUnitScope" where "userId" = ${finance.id}`);
    db(`delete from "RevalleFinanceMember" where "userId" = ${finance.id}`);
  }
});

sessionTest('Membro do time A: só o que enviou e o que recebeu; o do colega dá 404', async () => {
  const ids = await apiListIds(person.tokenA);

  assert.ok(ids.has(docs.mineA.id), 'o próprio documento sumiu');
  assert.ok(ids.has(docs.toMeA.id), 'o documento em que é destinatária sumiu');
  assert.ok(!ids.has(docs.colleagueA.id), 'o documento do colega apareceu na lista da API');

  assert.equal(await apiGetStatus(person.tokenA, docs.colleagueA.id), 404, 'abriu o documento do colega pela API');
  assert.equal(await apiGetStatus(person.tokenA, docs.toMeA.id), 200);
  assert.equal(await apiDownloadStatus(person.tokenA, docs.colleagueA.itemId), 404, 'baixou o documento do colega');
  assert.equal(await apiDownloadStatus(person.tokenA, docs.mineA.itemId), 200, 'não baixou o próprio documento');

  const screen = await screenIds(person.cookie, teams.A);

  assert.ok(screen.has(docs.mineA.id) && screen.has(docs.toMeA.id), 'faltou documento na lista da tela');
  assert.ok(!screen.has(docs.colleagueA.id), 'o documento do colega apareceu na lista da tela');
});

sessionTest('Gerente do time B: vê o documento do colega', async () => {
  assert.ok((await apiListIds(person.tokenB)).has(docs.colleagueB.id), 'o Gerente não listou o documento do colega');
  assert.equal(await apiGetStatus(person.tokenB, docs.colleagueB.id), 200);
  assert.equal(await apiDownloadStatus(person.tokenB, docs.colleagueB.itemId), 200);
  assert.ok((await screenIds(person.cookie, teams.B)).has(docs.colleagueB.id), 'faltou na lista da tela do time B');
});

sessionTest(
  'o admin do sistema vê tudo, mesmo só Membro do time (v.33: com a variável, só com a permissão)',
  async () => {
    const { controlled } = await ok(trpcAs(adminCookie, 'query', 'revalle.content.me', undefined));

    // Antes: o chefe é só Membro do A e não vê o documento do colega.
    assert.ok(!(await apiListIds(boss.tokenA)).has(docs.colleagueA.id), 'o Membro viu o documento do colega');

    db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${boss.id}`);

    try {
      const ids = await apiListIds(boss.tokenA);

      if (controlled) {
        // v.33: admin sem a permissão de ver o conteúdo: como Membro, mas continua vendo as notas fiscais.
        assert.ok(!ids.has(docs.colleagueA.id), 'o admin sem a permissão viu o documento do colega');
        assert.ok(ids.has(docs.invoiceA.id), 'o admin sem a permissão deixou de ver a nota fiscal');
        assert.equal(await apiGetStatus(boss.tokenA, docs.colleagueA.id), 404);
        assert.equal(await apiDownloadStatus(boss.tokenA, docs.colleagueA.itemId), 403);
        assert.equal(await apiDownloadStatus(boss.tokenA, docs.invoiceA.itemId), 200);
      } else {
        assert.ok(ids.has(docs.colleagueA.id) && ids.has(docs.mineA.id), 'o admin do sistema foi limitado');
        assert.equal(await apiGetStatus(boss.tokenA, docs.colleagueA.id), 200);
        assert.equal(await apiDownloadStatus(boss.tokenA, docs.colleagueA.itemId), 200);
      }
    } finally {
      db(`update "User" set roles = array['USER']::"Role"[] where id = ${boss.id}`);
    }

    // O admin da tela (dono da unidade) também vê tudo.
    const screen = await screenIds(adminCookie, teams.A);

    assert.ok(screen.has(docs.colleagueA.id) && screen.has(docs.mineA.id), 'o admin foi limitado na lista da tela');
  },
);

sessionTest('os modelos do time A continuam visíveis para o Membro', async () => {
  assert.ok((await apiListIds(person.tokenA)).has(docs.templateA.id), 'o modelo do time sumiu da lista');
  assert.equal(await apiGetStatus(person.tokenA, docs.templateA.id), 200, 'o modelo do time não abriu');
});

sessionTest('a marca ownOnly da v.26 não decide mais nada', async () => {
  db(
    `insert into "RevalleUserVisibility" ("userId", "ownOnly", "updatedAt") values (${person.id}, true, now())
       on conflict ("userId") do update set "ownOnly" = true, "updatedAt" = now()`,
  );

  try {
    assert.ok((await apiListIds(person.tokenB)).has(docs.colleagueB.id), 'a marca antiga limitou o Gerente');
  } finally {
    db(`delete from "RevalleUserVisibility" where "userId" = ${person.id}`);
  }
});

sessionTest('busca do menu e arquivo pela sessão: Gerente no B vê o do colega; Membro no A não', async () => {
  const res = await trpcAs(person.cookie, 'query', 'document.search', { query: RUN });

  assert.equal(res.status, 200, res.text);

  const titles = data(res).map((row) => row.title);

  assert.ok(titles.includes(`[TESTE] papel colega-b ${RUN}`), 'a busca não trouxe o documento do colega no B');
  assert.ok(!titles.includes(`[TESTE] papel colega-a ${RUN}`), 'a busca trouxe o documento do colega no A');
  assert.ok(titles.includes(`[TESTE] papel meu-a ${RUN}`), 'a busca não trouxe o próprio documento');

  assert.equal(await sessionFileStatus(person.cookie, docs.colleagueB), 200, 'o Gerente não abriu o arquivo do colega');
  assert.equal(await sessionFileStatus(person.cookie, docs.colleagueA), 403, 'o Membro abriu o arquivo do colega');
});

sessionTest(
  'R1: Financeiro só Membro do A abre pelo time a nota da unidade que cobre, não o documento comum',
  async () => {
    const invoiceGet = () => trpcAs(finance.cookie, 'query', 'revalle.invoice.get', { envelopeId: docs.invoiceA.id });
    const teamHeader = { 'x-team-id': String(teams.A) };
    const envios = `/t/papel-a-${RUN}/documents/${docs.invoiceA.id}/envios`;

    assert.equal((await invoiceGet()).status, 200, 'o Financeiro não leu o estado da nota');

    const boxes = await trpcAs(
      finance.cookie,
      'query',
      'revalle.invoice.annotationBox.find',
      { envelopeId: docs.invoiceA.id },
      teamHeader,
    );

    assert.equal(boxes.status, 200, boxes.text);
    assert.equal(await pageStatus(finance.cookie, envios), 200, 'o Financeiro não viu a situação de envio');
    assert.equal(
      await sessionFileStatus(finance.cookie, docs.invoiceA),
      200,
      'o Financeiro não abriu o arquivo da nota',
    );
    assert.equal(await apiGetStatus(finance.tokenA, docs.invoiceA.id), 200, 'o Financeiro não abriu a nota pela API');
    assert.equal(await apiDownloadStatus(finance.tokenA, docs.invoiceA.itemId), 200, 'o Financeiro não baixou a nota');

    // Documento comum do colega: como qualquer Membro.
    assert.equal(await apiGetStatus(finance.tokenA, docs.colleagueA.id), 404, 'o Financeiro abriu o documento comum');
    assert.equal(await apiDownloadStatus(finance.tokenA, docs.colleagueA.itemId), 404);

    // Sem a unidade no escopo, a nota também some.
    await ok(trpcAs(adminCookie, 'mutation', 'revalle.units.setScope', { userId: finance.id, organisationIds: [] }));

    try {
      assert.equal((await invoiceGet()).status, 404, 'a nota abriu fora do escopo');
      assert.equal(await apiGetStatus(finance.tokenA, docs.invoiceA.id), 404, 'a nota abriu pela API fora do escopo');
      assert.equal(await apiDownloadStatus(finance.tokenA, docs.invoiceA.itemId), 404);
      assert.equal(await sessionFileStatus(finance.cookie, docs.invoiceA), 403);
    } finally {
      await ok(
        trpcAs(adminCookie, 'mutation', 'revalle.units.setScope', {
          userId: finance.id,
          organisationIds: [unitOrganisationId],
        }),
      );
    }
  },
);

sessionTest('I2: o Gerente do time B não promove o colega nem o tira do time; só o admin muda (Pessoas)', async () => {
  const MESSAGE = 'Nas unidades, só o administrador do sistema muda membros, papéis e grupos. Fale com o TI.';
  const colleagueMemberId = db(
    `select id from "OrganisationMember" where "userId" = ${colleague.id} and "organisationId" = '${unitBOrganisationId}'`,
  );
  const colleagueRolesInB = () =>
    db(
      `select coalesce(string_agg(tg."teamRole"::text, ',' order by tg."teamRole"), '') from "OrganisationGroupMember" gm
         join "TeamGroup" tg on tg."organisationGroupId" = gm."groupId"
         where gm."organisationMemberId" = '${colleagueMemberId}' and tg."teamId" = ${teams.B}`,
    );

  assert.ok(colleagueMemberId, 'o colega não está na unidade');
  assert.equal(colleagueRolesInB(), 'MEMBER', 'o colega devia começar Membro do time B');

  const promote = await trpcAs(person.cookie, 'mutation', 'team.member.update', {
    teamId: teams.B,
    memberId: colleagueMemberId,
    data: { role: 'MANAGER' },
  });

  assert.equal(promote.status, 403, promote.text);
  assert.ok(promote.text.includes(MESSAGE), promote.text);

  const remove = await trpcAs(person.cookie, 'mutation', 'team.member.delete', {
    teamId: teams.B,
    memberId: colleagueMemberId,
  });

  assert.equal(remove.status, 403, remove.text);
  assert.equal(colleagueRolesInB(), 'MEMBER', 'o papel do colega no time B mudou');
});
