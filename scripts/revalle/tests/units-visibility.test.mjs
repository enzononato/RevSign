// v.26, Task 2: visibilidade "ver só o que enviou ou recebeu para assinar" e nota fiscal só do time da unidade.
// v.27: a chave `ownOnly` saiu; o limite vem do papel no time (Membro só o seu; Gerente e Administrador, o time todo).
//   - um membro vê os seus documentos do time e não os de outro time (API v2, lista da tela);
//   - como Membro, o documento do colega some da lista, dos contadores, da busca, da API v2 (lista e por id = 404), do
//     download pela API e do arquivo pela sessão; o documento em que a pessoa é destinatária continua; o colega, acima de
//     Membro no time, vê tudo; o admin vê tudo;
//   - v.27: o espaço pessoal está travado: criar e enviar por ele dão `PERSONAL_SPACE_LOCKED` (antes, "Apenas assinar"
//     no pessoal passava); marcar como NF depois do envio um documento que está no pessoal continua recusado com a
//     mensagem da unidade; a nota do time da unidade passa.
//
// Montagem: o admin cria as duas organizações e os times pelas rotas do upstream (`organisation.create`, `team.create`).
// A marca de unidade (`RevalleUnit`) e a entrada das duas contas na organização A (membro, no grupo interno MEMBER, que o
// time herda; o colega sobe de papel só durante um passo) são gravadas por SQL, só para preparar o cenário: as rotas do
// painel de unidades são de outra tarefa. Os tokens de API das contas comuns seguem o aceite da Fase 7 (promoção a ADMIN só na criação do token).
//
// Sessões: REVSIGN_USER_* (dono do REVSIGN_API_TOKEN, espaço pessoal) e REVSIGN_ADMIN_* (admin). As duas contas do time
// nascem pelo cadastro. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { before, test } from 'node:test';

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

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Visao-${RUN}-Senha1`;
const UNIT_MESSAGE = 'Nota fiscal deve ser enviada pelo time da sua unidade. Troque para o time no topo da tela.';

const data = (res) => res.body?.result?.data?.json;

let userCookie;
let adminCookie;
let member;
let colleague;
const units = {};
const docs = {};

const createUnit = async (label) => {
  const name = `Unidade Visao ${label} ${RUN}`;
  const created = await trpcAs(adminCookie, 'mutation', 'organisation.create', { name });

  assert.equal(created.status, 200, created.text);

  const organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);
  const teamUrl = `visao-${label.toLowerCase()}-${RUN}`;
  const team = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId,
    teamName: `Time Visao ${label}`,
    teamUrl,
    inheritMembers: true,
  });

  assert.equal(team.status, 200, team.text);

  db(
    `insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE VISAO ${label} ${RUN}')`,
  );

  return { organisationId, teamId: Number(db(`select id from "Team" where url = '${teamUrl}'`)) };
};

// Membro comum da organização (grupo interno MEMBER): o time criado com `inheritMembers` herda o grupo.
const joinOrganisation = (organisationId, account) => {
  const memberId = `rsvis_${account.id}_${RUN}`;

  db(
    `insert into "OrganisationMember" (id, "userId", "organisationId", "updatedAt") values ('${memberId}', ${account.id}, '${organisationId}', now())`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select 'rsvisg_${account.id}_${RUN}', g.id, '${memberId}' from "OrganisationGroup" g
       where g."organisationId" = '${organisationId}' and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MEMBER'`,
  );
};

// Token de API exige papel de gerente no time (MANAGE_TEAM) e, no RevSign, conta ADMIN. Só para esta chamada a conta
// entra no grupo MANAGER da organização e vira ADMIN; depois volta a membro comum (o token continua valendo).
const tokenFor = async (account, teamId) => {
  const tempId = `rsvism_${account.id}_${teamId}_${RUN}`;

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
    const token = await trpcAs(account.cookie, 'mutation', 'apiToken.create', {
      teamId,
      tokenName: `visao-${RUN}`,
      expirationDate: null,
    });

    assert.equal(token.status, 200, token.text);

    return data(token).token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

// v.27: durante `fn`, a conta não é limitada no time: entra no grupo interno MANAGER da organização, que o time tem como
// Administrador (o upstream liga gerente e admin da organização ao papel ADMIN do time).
const asTeamManager = async (account, teamId, fn) => {
  const tempId = `rsvisgm_${account.id}_${teamId}_${RUN}`;

  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId}
     on conflict do nothing`,
  );

  try {
    return await fn();
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
  }
};

const newDoc = async (label, { apiToken, recipientEmail }) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: recipientEmail ?? `visao-${label}-${RUN}@revalle.com.br` }],
      title: `[TESTE] visao ${label} ${RUN}`,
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

const screenList = async (cookie, teamId) => {
  const res = await trpcAs(
    cookie,
    'query',
    'document.findDocumentsInternal',
    { perPage: 100, query: RUN },
    { 'x-team-id': String(teamId) },
  );

  return {
    status: res.status,
    ids: new Set((data(res)?.data ?? []).map((row) => row.envelopeId)),
    stats: data(res)?.stats,
  };
};

const searchTitles = async (cookie) => {
  const res = await trpcAs(cookie, 'query', 'document.search', { query: `visao` });

  assert.equal(res.status, 200, res.text);

  return data(res).map((row) => row.title);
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
  await ensureInvoiceAccounts(adminCookie);

  units.A = await createUnit('A');
  units.B = await createUnit('B');

  member = await createConfirmedAccount({
    email: `visao-membro-${RUN}@revalle.com.br`,
    name: 'Visao Membro',
    password: PASSWORD,
  });
  colleague = await createConfirmedAccount({
    email: `visao-colega-${RUN}@revalle.com.br`,
    name: 'Visao Colega',
    password: PASSWORD,
  });

  joinOrganisation(units.A.organisationId, member);
  joinOrganisation(units.A.organisationId, colleague);

  member.token = await tokenFor(member, units.A.teamId);
  colleague.token = await tokenFor(colleague, units.A.teamId);

  const adminTeamBToken = data(
    await trpcAs(adminCookie, 'mutation', 'apiToken.create', {
      teamId: units.B.teamId,
      tokenName: `visao-b-${RUN}`,
      expirationDate: null,
    }),
  )?.token;

  assert.ok(adminTeamBToken, 'token do admin no time B não foi criado');

  docs.mine = await newDoc('meu', { apiToken: member.token });
  docs.colleague = await newDoc('colega', { apiToken: colleague.token });
  docs.toMe = await newDoc('para-mim', { apiToken: colleague.token, recipientEmail: member.email });
  docs.otherTeam = await newDoc('outro-time', { apiToken: adminTeamBToken });
});

sessionTest('membro vê os seus documentos do time e não os de outro time', async () => {
  const ids = await apiListIds(member.token);

  assert.ok(ids.has(docs.mine.id) && ids.has(docs.toMe.id), 'faltou documento do time');
  assert.ok(!ids.has(docs.otherTeam.id), 'documento do outro time apareceu na API');
  assert.equal((await api('GET', `/envelope/${docs.otherTeam.id}`, undefined, { apiToken: member.token })).status, 404);

  const screen = await screenList(member.cookie, units.A.teamId);

  assert.equal(screen.status, 200);
  assert.ok(screen.ids.has(docs.mine.id), 'a lista da tela não trouxe o próprio documento');
  assert.notEqual((await screenList(member.cookie, units.B.teamId)).status, 200, 'abriu a lista de um time de fora');
});

sessionTest('Membro do time: o documento do colega some da lista, da busca, da API e do download', async () => {
  const ids = await apiListIds(member.token);

  assert.ok(ids.has(docs.mine.id), 'o próprio documento sumiu');
  assert.ok(ids.has(docs.toMe.id), 'o documento em que é destinatário sumiu');
  assert.ok(!ids.has(docs.colleague.id), 'o documento do colega continuou na lista da API');

  assert.equal((await api('GET', `/envelope/${docs.colleague.id}`, undefined, { apiToken: member.token })).status, 404);
  assert.equal((await api('GET', `/envelope/${docs.toMe.id}`, undefined, { apiToken: member.token })).status, 200);

  const download = await fetchIdempotent(
    `${BASE_URL}/api/v2-beta/envelope/item/${docs.colleague.itemId}/download?version=original`,
    { headers: { Authorization: `Bearer ${member.token}` } },
    (res) => res.status,
  );

  assert.equal(download, 404, 'o download do documento do colega pela API passou');

  const file = await fetchIdempotent(
    `${BASE_URL}/api/files/envelope/${docs.colleague.id}/envelopeItem/${docs.colleague.itemId}`,
    { headers: { Cookie: member.cookie } },
    (res) => res.status,
  );

  assert.equal(file, 403, 'o arquivo do documento do colega abriu pela sessão');

  const screen = await screenList(member.cookie, units.A.teamId);

  assert.equal(screen.status, 200);
  assert.ok(!screen.ids.has(docs.colleague.id), 'o documento do colega continuou na lista da tela');
  assert.ok(screen.ids.has(docs.mine.id) && screen.ids.has(docs.toMe.id));
  assert.equal(screen.stats.DRAFT, 2, 'o contador de rascunhos contou o documento do colega');

  const titles = await searchTitles(member.cookie);

  assert.ok(!titles.includes(`[TESTE] visao colega ${RUN}`), 'a busca trouxe o documento do colega');

  // O colega como Membro também não vê o do outro; com papel acima de Membro no time, vê tudo.
  assert.ok(!(await apiListIds(colleague.token)).has(docs.mine.id), 'o colega Membro viu o documento do outro');
  assert.ok(
    await asTeamManager(colleague, units.A.teamId, async () => (await apiListIds(colleague.token)).has(docs.mine.id)),
    'o colega acima de Membro não viu o documento do membro',
  );
});

sessionTest('admin vê tudo do time', async () => {
  const screen = await screenList(adminCookie, units.A.teamId);

  assert.equal(screen.status, 200, 'o admin não abriu a lista do time A');
  assert.ok(screen.ids.has(docs.colleague.id) && screen.ids.has(docs.mine.id), 'o admin foi limitado');
});

sessionTest(
  'espaço pessoal travado (v.27): criar e enviar pelo pessoal são recusados; NF marcada depois de sair do pessoal também; NF da unidade passa',
  async () => {
    const PERSONAL_LOCKED_MESSAGE = 'O espaço pessoal foi desativado. Use o time da sua unidade.';
    const draft = async (label, apiToken) => {
      const created = await retryCreateOnStaleSocket(() =>
        createEnvelope({
          recipients: [{ email: `visao-nf-${label}-${RUN}@revalle.com.br` }],
          pdf: danfePdfFile(`visao ${label} ${RUN}`),
          title: `[TESTE NF] visao ${label} ${RUN}`,
          apiToken,
        }),
      );

      assert.equal(created.status, 200, created.text);

      return created.id;
    };
    const classify = async (cookie, envelopeId) =>
      data(await trpcAs(cookie, 'mutation', 'revalle.invoice.classify', { envelopeId }))?.isInvoice;

    // Time pessoal do membro (conta nova desta suíte) e um token dele (promoção a ADMIN só na criação do token).
    const personalTeamId = Number(
      db(
        `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${member.id} order by t.id limit 1`,
      ),
    );
    const personalToken = await tokenFor(member, personalTeamId);
    const toPersonal = (envelopeId) =>
      db(`update "Envelope" set "teamId" = ${personalTeamId} where id = '${envelopeId}'`);

    // v.27: criar pelo pessoal é recusado (antes, "Apenas assinar" no pessoal passava).
    const created = await createEnvelope({
      recipients: [{ email: `visao-nf-pessoal-${RUN}@revalle.com.br` }],
      pdf: danfePdfFile(`visao pessoal ${RUN}`),
      title: `[TESTE NF] visao pessoal ${RUN}`,
      apiToken: personalToken,
    });

    assert.equal(created.status, 400, created.text);
    assert.ok(created.text.includes('PERSONAL_SPACE_LOCKED'), created.text);
    assert.ok(created.text.includes(PERSONAL_LOCKED_MESSAGE), created.text);

    // Rascunho antigo do pessoal (de antes da v.27, que o "Organizar pelo RH" não levou): enviar é recusado pelo
    // pessoal travado, antes da regra da nota fiscal, e o rascunho fica DRAFT.
    const personal = await draft('pessoal-antigo', member.token);

    assert.equal(await classify(member.cookie, personal), 'YES');
    toPersonal(personal);

    const refused = await api('POST', '/envelope/distribute', { envelopeId: personal }, { apiToken: personalToken });

    assert.equal(refused.status, 400, refused.text);
    assert.ok(refused.text.includes(PERSONAL_LOCKED_MESSAGE), refused.text);
    assert.equal(db(`select status from "Envelope" where id = '${personal}'`), 'DRAFT');

    // Enviado como "Apenas assinar" (no time da unidade) e depois de volta ao pessoal, como as notas de antes da v.26:
    // marcar como nota fiscal continua recusado com a mensagem da unidade.
    const signOnlyDoc = await draft('pessoal-enviado', member.token);

    assert.equal(await classify(member.cookie, signOnlyDoc), 'YES');

    const signOnly = await trpcAs(member.cookie, 'mutation', 'revalle.invoice.setInvoiceFlag', {
      envelopeId: signOnlyDoc,
      isInvoice: false,
    });

    assert.equal(signOnly.status, 200, signOnly.text);

    const sent = await api('POST', '/envelope/distribute', { envelopeId: signOnlyDoc }, { apiToken: member.token });

    assert.equal(sent.status, 200, sent.text);
    toPersonal(signOnlyDoc);

    const marked = await trpcAs(member.cookie, 'mutation', 'revalle.invoice.markAsInvoice', {
      envelopeId: signOnlyDoc,
    });

    assert.equal(marked.status, 400, marked.text);
    assert.ok(marked.text.includes(UNIT_MESSAGE), marked.text);

    // NF do time da unidade passa.
    const unitInvoice = await draft('unidade', member.token);
    const teamHeader = { 'x-team-id': String(units.A.teamId) };

    assert.equal(await classify(member.cookie, unitInvoice), 'YES');
    assert.equal(
      (await chooseInvoice({ cookie: member.cookie, envelopeId: unitInvoice, headers: teamHeader })).status,
      200,
    );

    const unitSent = await api('POST', '/envelope/distribute', { envelopeId: unitInvoice }, { apiToken: member.token });

    assert.equal(unitSent.status, 200, unitSent.text);
  },
);
