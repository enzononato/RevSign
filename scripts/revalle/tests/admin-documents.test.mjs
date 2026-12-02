// v.33: Admin → Documentos para todo admin, e o conteúdo (PDF) só para quem tem "Ver o conteúdo de todos os documentos".
//
// A suíte vê como o app está configurado (`revalle.content.me`) e roda os testes daquele modo; os do outro modo são pulados:
//   - LIGADO: o app subiu com NEXT_PRIVATE_REVALLE_CONTENT_OWNERS igual ao REVSIGN_ADMIN_EMAIL (a conta do admin da suíte).
//     Com outro e-mail na variável, a suíte falha logo no começo e diz o valor certo.
//   - DESLIGADO: variável vazia ou ausente.
// Para cobrir tudo, rode uma vez em cada modo. O `compose.test.yml` já repassa a variável do terminal:
//   NEXT_PRIVATE_REVALLE_CONTENT_OWNERS="$REVSIGN_ADMIN_EMAIL" docker compose -f … -f revalle/deploy/compose.test.yml … up -d
//
// Nos dois modos:
//   - quem não é admin: 403 na lista, na planilha, no conteúdo, na permissão e nos acessos; sem sessão: 401 no tRPC;
//   - a lista: do mais recente para o mais antigo pelo envio, sem rascunho nem excluído por padrão, filtros, busca (também
//     `envelope_`, `user:` e `team:`), quem já assinou e quem falta; a planilha sem fórmula;
//   - nem a página do documento nem a lista antiga levam o token de quem assina ou o do QR.
// LIGADO:
//   - admin sem a permissão (Membro do time ou fora dele): 403 no conteúdo, nos arquivos, no download e na API v1 e v2; não
//     lê o PDF pelo tRPC, não duplica nem marca como nota o documento do colega; o dele continua abrindo;
//   - o dono abre e baixa, com quem, o quê, quando e IP registrados; sem o registro, o arquivo não abre (500);
//   - só o dono dá, tira e vê os acessos; com a permissão, o time inteiro abre e fica registrado; tirada, volta a 403; deixar
//     de ser admin tira;
//   - o e-mail de um dono, o papel dele e a conta dele não mudam por outro admin; o e-mail de um destinatário não vai para um
//     admin sem a permissão, e a troca fica registrada;
//   - o admin que se põe como Gerente em Pessoas fica registrado.
// DESLIGADO: ninguém tem a permissão (403 também para o admin no conteúdo), o admin só Membro continua vendo o time inteiro
// (v.27) e nada é registrado.
//
// Montagem como em `role-visibility`: unidade e time pelas rotas do upstream, a marca de unidade por SQL, as contas pelo
// cadastro e o papel ADMIN do sistema por SQL. As telas, a 1280 e 390 px, no `browser/admin-documents.browser.mjs` (sem a
// imagem do Playwright, só essa parte é pulada). Prints em REVSIGN_ADMIN_DOCS_SHOTS (pasta já criada), quando definido.
//
// Sessões: REVSIGN_ADMIN_* (admin). Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  fetchIdempotent,
  hasPlaywrightImage,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `AdminDocs-${RUN}-Senha1`;
const IP = '203.0.113.77';
const FORBIDDEN = 'O conteúdo só abre para quem tem a permissão Ver o conteúdo de todos os documentos.';

const data = (res) => res.body?.result?.data?.json;

let adminCookie;
let adminId;
let controlled = false;
let organisationId;
let teamId;
/** Quem envia (Membro), o admin sem a permissão (Membro do time), o admin de fora do time e uma conta comum. */
let sender;
let limited;
let outsider;
let common;
const docs = {};

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const setAdmin = (account, isAdmin) =>
  db(`update "User" set roles = array[${isAdmin ? `'USER','ADMIN'` : `'USER'`}]::"Role"[] where id = ${account.id}`);

// Token de API exige papel de gerente no time e conta ADMIN: só para esta chamada, como em `role-visibility`.
const tokenFor = async (account) => {
  const tempId = `rsadmdoc_${account.id}_${RUN}`;

  setAdmin(account, true);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId}
     on conflict do nothing`,
  );

  try {
    const created = await ok(
      trpcAs(account.cookie, 'mutation', 'apiToken.create', { teamId, tokenName: `docs-${RUN}`, expirationDate: null }),
    );

    return created.token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    setAdmin(account, false);
  }
};

const newEnvelope = async (title, { apiToken, recipients }) => {
  const created = await retryCreateOnStaleSocket(() => createEnvelope({ recipients, title, apiToken }));

  assert.equal(created.status, 200, created.text);

  return {
    id: created.id,
    title,
    itemId: created.envelope.envelopeItems[0].id,
    dataId: created.envelope.envelopeItems[0].documentDataId,
    number: Number(db(`select replace("secondaryId", 'document_', '') from "Envelope" where id = '${created.id}'`)),
  };
};

/** Pedido GET: status, tipo e o começo do corpo (o bastante para saber se saiu um PDF). */
const get = (pathname, { cookie, apiToken, headers = {} } = {}) =>
  fetchIdempotent(
    `${BASE_URL}${pathname}`,
    {
      redirect: 'manual',
      headers: {
        'X-Forwarded-For': IP,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}),
        ...headers,
      },
    },
    async (res) => {
      const bytes = Buffer.from(await res.arrayBuffer());

      return { status: res.status, headers: res.headers, text: bytes.toString('utf8'), isPdf: bytes.includes('%PDF-') };
    },
  );

const contentPath = (doc, download = false) =>
  `/admin/documents/${doc.id}/conteudo/${doc.itemId}${download ? '?download=1' : ''}`;

const sessionPaths = (doc) => [
  contentPath(doc),
  contentPath(doc, true),
  `/api/files/envelope/${doc.id}/envelopeItem/${doc.itemId}`,
  `/api/files/envelope/${doc.id}/envelopeItem/${doc.itemId}/download/original`,
  `/api/files/envelope/${doc.id}/envelopeItem/${doc.itemId}/dataId/${doc.dataId}/current/item.pdf`,
];

const apiPaths = (doc) => [
  `/api/v2-beta/envelope/item/${doc.itemId}/download?version=original`,
  `/api/v2/envelope/item/${doc.itemId}/download`,
  `/api/v2-beta/document/${doc.number}/download`,
  `/api/v1/documents/${doc.number}/download`,
];

const logCount = (where) => Number(db(`select count(*) from "RevalleContentAccessLog" where ${where}`));

const listRows = async (filters, cookie = adminCookie) =>
  await ok(trpcAs(cookie, 'query', 'revalle.adminDocuments.find', { query: RUN, perPage: 100, ...filters }));

const sessionTest = (name, fn, mode) =>
  test(name, { timeout: 300_000 }, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    if (mode && (mode === 'ON') !== controlled) {
      t.skip(
        mode === 'ON'
          ? `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS vazia no app: suba com ${admin.email} para rodar este teste`
          : 'NEXT_PRIVATE_REVALLE_CONTENT_OWNERS preenchida no app: suba sem ela para rodar este teste',
      );

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  adminCookie = await signIn(admin.email, admin.password);
  adminId = Number(db(`select id from "User" where lower(email) = lower('${admin.email}')`));

  const me = await ok(trpcAs(adminCookie, 'query', 'revalle.content.me', undefined));

  controlled = me.controlled;

  assert.ok(
    !me.controlled || me.isOwner,
    `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS está preenchida no app com outro e-mail. Use ${admin.email} (REVSIGN_ADMIN_EMAIL) ou deixe vazia.`,
  );

  const name = `Unidade Documentos ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));
  organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);
  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE DOCS ${RUN}')`);
  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      teamName: 'Time Documentos',
      teamUrl: `docs-${RUN}`,
      inheritMembers: false,
    }),
  );
  teamId = Number(db(`select id from "Team" where url = 'docs-${RUN}'`));

  const account = (label) =>
    createConfirmedAccount({
      email: `docs-${label}-${RUN}@revalle.com.br`,
      name: `Docs ${label}`,
      password: PASSWORD,
    });

  sender = await account('remetente');
  limited = await account('limitado');
  outsider = await account('fora');
  common = await account('comum');

  for (const member of [sender, limited]) {
    await ok(
      trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
        organisationId,
        userId: member.id,
        teams: [{ teamId, role: 'MEMBER' }],
      }),
    );
  }

  sender.token = await tokenFor(sender);
  limited.token = await tokenFor(limited);

  const recipient = (label, extra = {}) => ({
    email: `docs-${label}-${RUN}@revalle.com.br`,
    name: `${label} Teste`,
    ...extra,
  });

  docs.older = await newEnvelope(`[TESTE] docs antigo ${RUN}`, {
    apiToken: sender.token,
    recipients: [recipient('Maria'), recipient('Joana'), recipient('Copia', { role: 'CC', fields: [] })],
  });
  docs.newer = await newEnvelope(`=HYPERLINK("x") docs novo ${RUN}`, {
    apiToken: sender.token,
    recipients: [recipient('Paula')],
  });
  docs.draft = await newEnvelope(`[TESTE] docs rascunho ${RUN}`, {
    apiToken: sender.token,
    recipients: [recipient('Rita')],
  });
  docs.mine = await newEnvelope(`[TESTE] docs do limitado ${RUN}`, {
    apiToken: limited.token,
    recipients: [recipient('Nina')],
  });

  for (const doc of [docs.older, docs.newer]) {
    await distribute(doc.id, { apiToken: sender.token });
  }

  // As datas do envio por SQL: o relógio da máquina pode saltar (ver helpers.mjs). O `older` é criado depois do `newer`.
  const sentAt = (doc, date) =>
    db(
      `update "DocumentAuditLog" set "createdAt" = '${date}' where "envelopeId" = '${doc.id}' and type = 'DOCUMENT_SENT'`,
    );

  sentAt(docs.older, '2026-01-10 12:00:00');
  sentAt(docs.newer, '2026-01-20 12:00:00');
  db(`update "Envelope" set "createdAt" = '2026-01-09 12:00:00' where id = '${docs.newer.id}'`);
  db(`update "Envelope" set "createdAt" = '2026-01-10 11:00:00' where id = '${docs.older.id}'`);

  // Daqui em diante, os dois são administradores do sistema (a sessão é relida do banco a cada pedido).
  setAdmin(limited, true);
  setAdmin(outsider, true);
});

after(() => {
  for (const account of [sender, limited, outsider, common]) {
    if (account?.id) {
      db(`delete from "RevalleContentGrant" where "userId" = ${account.id}`);
      setAdmin(account, false);
    }
  }
});

sessionTest('quem não é admin: 403 na lista, na planilha, no conteúdo, na permissão e nos acessos', async () => {
  const calls = [
    ['query', 'revalle.adminDocuments.find', {}],
    ['query', 'revalle.adminDocuments.options', undefined],
    ['query', 'revalle.content.me', undefined],
    ['query', 'revalle.content.accesses', {}],
    ['query', 'revalle.content.getPermission', { userId: limited.id }],
    ['mutation', 'revalle.content.setPermission', { userId: common.id, allowed: true }],
  ];

  for (const [kind, procedure, input] of calls) {
    assert.equal((await trpcAs(common.cookie, kind, procedure, input)).status, 403, procedure);
    assert.equal((await trpcAs('', kind, procedure, input)).status, 401, `${procedure} sem sessão`);
  }

  for (const path of ['/admin/documents/csv', contentPath(docs.older), contentPath(docs.older, true)]) {
    const res = await get(path, { cookie: common.cookie });

    assert.equal(res.status, 403, `${path}: ${res.status}`);
    assert.ok(!res.isPdf);

    const anonymous = await get(path);

    assert.notEqual(anonymous.status, 200, `${path} sem sessão`);
    assert.ok(!anonymous.isPdf);
  }
});

sessionTest('lista: ordem pelo envio, sem rascunho por padrão, filtros e quem falta assinar', async () => {
  const titles = (result) => result.rows.map((row) => row.title);

  const sent = await listRows({});

  assert.deepEqual(titles(sent), [docs.newer.title, docs.older.title], 'a ordem não é a do envio (ou entrou rascunho)');

  // O envio decide, não a criação.
  db(
    `update "DocumentAuditLog" set "createdAt" = '2026-01-25 12:00:00' where "envelopeId" = '${docs.older.id}' and type = 'DOCUMENT_SENT'`,
  );
  assert.deepEqual(titles(await listRows({})), [docs.older.title, docs.newer.title]);

  // Assinaturas: a cópia não conta.
  db(
    `update "Recipient" set "signingStatus" = 'SIGNED' where "envelopeId" = '${docs.older.id}' and email ilike 'docs-joana%'`,
  );

  const [row] = (await listRows({ query: docs.older.id })).rows;

  assert.equal(row.id, docs.older.id, 'a busca por envelope_ não achou');
  assert.equal(row.signers.length, 2);
  assert.equal(row.signers.filter((signer) => signer.signingStatus === 'SIGNED').length, 1);
  assert.equal(row.type, 'APENAS_ASSINAR');
  assert.equal(row.senderEmail, sender.email);
  assert.equal(row.teamName, 'Time Documentos');
  assert.ok(!JSON.stringify(row).includes('token'), 'a linha leva token');

  // Situação.
  const drafts = new Set(titles(await listRows({ situation: 'DRAFT' })));

  assert.ok(drafts.has(docs.draft.title) && drafts.has(docs.mine.title) && drafts.size === 2, [...drafts].join());
  assert.equal((await listRows({ situation: 'TODOS' })).count, 4);
  assert.equal((await listRows({ situation: 'COMPLETED' })).count, 0);

  db(`update "Envelope" set "deletedAt" = now() where id = '${docs.newer.id}'`);

  try {
    assert.deepEqual(titles(await listRows({})), [docs.older.title], 'o excluído ficou na lista');
    assert.deepEqual(titles(await listRows({ situation: 'DELETED' })), [docs.newer.title]);
  } finally {
    db(`update "Envelope" set "deletedAt" = null where id = '${docs.newer.id}'`);
  }

  // Período, unidade, time e tipo.
  assert.deepEqual(titles(await listRows({ from: '2026-01-20', to: '2026-01-20' })), [docs.newer.title]);
  assert.equal((await listRows({ organisationId, team: 'time documentos' })).count, 2);
  assert.equal((await listRows({ organisationId: 'pessoal' })).count, 0);
  assert.equal((await listRows({ team: 'Outro time' })).count, 0);
  assert.equal((await listRows({ type: 'NOTA_FISCAL' })).count, 0);
  assert.equal((await listRows({ type: 'APENAS_ASSINAR' })).count, 2);

  // Busca: quem assina, quem enviou e os códigos de sempre.
  assert.deepEqual(titles(await listRows({ query: `docs-paula-${RUN}` })), [docs.newer.title]);
  assert.equal((await listRows({ query: sender.email.toUpperCase() })).count, 2);
  assert.equal((await listRows({ query: `user:${sender.id}` })).count, 3, 'user: mostra também os rascunhos');
  assert.equal((await listRows({ query: `team:${teamId}` })).count, 4);
  assert.equal((await listRows({ query: 'user:abc' })).count, 0);

  const wrongDates = await trpcAs(adminCookie, 'query', 'revalle.adminDocuments.find', {
    from: '2026-02-01',
    to: '2026-01-01',
  });

  assert.equal(wrongDates.status, 400);

  // Todo admin vê a lista, com ou sem a permissão.
  assert.equal((await listRows({}, outsider.cookie)).count, 2);
});

sessionTest('planilha: os filtros da tela, sem célula que o Excel execute', async () => {
  const res = await get(`/admin/documents/csv?busca=${RUN}`, { cookie: limited.cookie });

  assert.equal(res.status, 200, res.text);
  assert.match(res.headers.get('content-type') ?? '', /text\/csv/);

  const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');

  assert.equal(lines.length, 3, res.text);
  assert.ok(res.text.includes(`'=HYPERLINK(`), 'o título com fórmula saiu sem a proteção');
  assert.ok(!/(^|;)"?[=+@]/m.test(res.text), 'uma célula começa como fórmula');
  assert.ok(res.text.includes('1 de 2, falta Maria'), res.text);

  assert.equal((await get('/admin/documents/csv?situacao=NADA', { cookie: limited.cookie })).status, 400);
});

sessionTest('a página do documento e a lista antiga não levam o token de quem assina nem o do QR', async () => {
  const secrets = db(
    `select token from "Recipient" where "envelopeId" = '${docs.older.id}' union select "qrToken" from "Envelope" where id = '${docs.older.id}' and "qrToken" is not null`,
  ).split('\n');

  assert.ok(secrets.length >= 2 && secrets.every((secret) => secret.length > 5));

  for (const cookie of [adminCookie, limited.cookie]) {
    const page = await get(`/admin/documents/${docs.older.id}`, { cookie });
    const list = await trpcAs(cookie, 'query', 'admin.document.find', { query: docs.older.id });

    assert.equal(page.status, 200);
    assert.ok(page.text.includes('Conteúdo'), 'a página não trouxe o bloco do conteúdo');
    assert.equal(list.status, 200, list.text);

    for (const secret of secrets) {
      assert.ok(!page.text.includes(secret), 'a página do documento levou um token');
      assert.ok(!list.text.includes(secret), 'a lista antiga levou um token');
    }
  }
});

sessionTest(
  'LIGADO: admin sem a permissão recebe 403 em toda rota de conteúdo, Membro do time ou fora dele',
  async () => {
    const before = logCount('true');

    for (const account of [limited, outsider]) {
      for (const doc of [docs.older, docs.draft]) {
        for (const path of sessionPaths(doc)) {
          const res = await get(path, { cookie: account.cookie });

          assert.equal(res.status, 403, `${account.email} ${path}: ${res.status}`);
          assert.ok(!res.isPdf, path);
        }
      }

      const page = await get(`/admin/documents/${docs.older.id}`, { cookie: account.cookie });

      assert.ok(page.text.includes(FORBIDDEN), 'faltou o aviso na página do documento');
      assert.ok(!page.text.includes(`${docs.older.id}/conteudo/`), 'a página mostrou o botão de abrir');
    }

    // API com o token do admin Membro do time.
    for (const path of apiPaths(docs.older)) {
      const res = await get(path, { apiToken: limited.token });

      assert.equal(res.status, 403, `${path}: ${res.status} ${res.text.slice(0, 200)}`);
      assert.ok(!res.isPdf, path);
    }

    // O PDF também sai no corpo do tRPC, na cópia e na nota fiscal.
    const header = { 'x-team-id': String(teamId) };
    const denied = [
      ['query', 'document.get', { documentId: docs.older.number }],
      ['query', 'envelope.item.getMany', { envelopeId: docs.older.id }],
      ['query', 'envelope.get', { envelopeId: docs.older.id }],
      ['mutation', 'envelope.duplicate', { envelopeId: docs.older.id }],
      ['mutation', 'revalle.invoice.markAsInvoice', { envelopeId: docs.older.id }],
      ['query', 'revalle.invoice.get', { envelopeId: docs.older.id }],
      ['mutation', 'revalle.collaboratorContract.createFromEnvelope', { envelopeId: docs.older.id, teamId }],
      [
        'mutation',
        'revalle.collaboratorContract.page.saveDraft',
        { data: { title: `docs ${RUN}`, documentDataId: docs.older.dataId } },
      ],
    ];

    for (const [kind, procedure, input] of denied) {
      const res = await trpcAs(limited.cookie, kind, procedure, input, header);

      assert.ok(res.status >= 400 && res.status < 500, `${procedure}: ${res.status} ${res.text.slice(0, 200)}`);
      assert.ok(!res.text.includes('JVBERi0'), `${procedure} levou o PDF`);
    }

    // O dele continua abrindo, pela sessão e pela API.
    const ownFile = await get(sessionPaths(docs.mine)[2], { cookie: limited.cookie });
    const ownApi = await get(apiPaths(docs.mine)[0], { apiToken: limited.token });

    assert.ok(ownFile.status === 200 && ownFile.isPdf, `o próprio documento: ${ownFile.status}`);
    assert.ok(ownApi.status === 200 && ownApi.isPdf, `o próprio documento pela API: ${ownApi.status}`);

    assert.equal(logCount('true'), before, 'uma recusa (ou o próprio documento) entrou no registro');
  },
  'ON',
);

sessionTest(
  'LIGADO: o dono abre e baixa, com tudo registrado; sem o registro, o arquivo não abre',
  async () => {
    const where = (kind) =>
      `"actorId" = ${adminId} and kind = '${kind}' and "envelopeId" = '${docs.older.id}' and "envelopeItemId" = '${docs.older.itemId}' and "ipAddress" = '${IP}'`;

    const view = await get(contentPath(docs.older), { cookie: adminCookie });

    assert.ok(view.status === 200 && view.isPdf, `ver: ${view.status}`);
    assert.match(view.headers.get('content-disposition') ?? '', /^inline/);
    assert.match(view.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(logCount(where('VIEW')), 1);

    const download = await get(contentPath(docs.older, true), { cookie: adminCookie });

    assert.ok(download.status === 200 && download.isPdf, `baixar: ${download.status}`);
    assert.match(download.headers.get('content-disposition') ?? '', /^attachment/);
    assert.equal(logCount(where('DOWNLOAD')), 1);

    // Só leitura: nada no histórico do documento.
    assert.equal(
      db(`select count(*) from "DocumentAuditLog" where "envelopeId" = '${docs.older.id}' and "userId" = ${adminId}`),
      '0',
      'a abertura entrou no histórico do documento',
    );

    // Arquivo de outro documento: 404, sem registro.
    const mixed = await get(`/admin/documents/${docs.newer.id}/conteudo/${docs.older.itemId}`, { cookie: adminCookie });

    assert.equal(mixed.status, 404);

    const accesses = await ok(trpcAs(adminCookie, 'query', 'revalle.content.accesses', { personId: adminId }));
    const [latest, previous] = accesses.rows;

    assert.equal(latest.kind, 'DOWNLOAD', 'o mais recente não veio primeiro');
    assert.equal(previous.kind, 'VIEW');
    assert.equal(latest.envelopeTitle, docs.older.title);
    assert.equal(latest.ipAddress, IP);

    db('alter table "RevalleContentAccessLog" rename to "RevalleContentAccessLogOff"');

    try {
      const blocked = await get(contentPath(docs.older), { cookie: adminCookie });

      assert.equal(blocked.status, 500, 'abriu sem registrar');
      assert.ok(!blocked.isPdf, 'o arquivo saiu sem registro');
    } finally {
      db('alter table "RevalleContentAccessLogOff" rename to "RevalleContentAccessLog"');
    }
  },
  'ON',
);

sessionTest(
  'LIGADO: só o dono dá, tira e vê os acessos; a permissão abre e registra; deixar de ser admin tira',
  async () => {
    const set = (cookie, userId, allowed) =>
      trpcAs(cookie, 'mutation', 'revalle.content.setPermission', { userId, allowed });

    // O admin comum não dá a si mesmo nem a outro, nem vê os acessos.
    assert.equal((await set(limited.cookie, limited.id, true)).status, 403);
    assert.equal((await set(limited.cookie, outsider.id, true)).status, 403);
    assert.equal((await trpcAs(limited.cookie, 'query', 'revalle.content.accesses', {})).status, 403);
    assert.equal((await trpcAs(limited.cookie, 'query', 'revalle.content.getPermission', { userId: 1 })).status, 403);
    assert.notEqual((await get('/admin/acessos-conteudo', { cookie: limited.cookie })).status, 200);

    // Só para admin; a do dono não muda aqui.
    assert.equal((await set(adminCookie, common.id, true)).status, 400);
    assert.equal((await set(adminCookie, adminId, false)).status, 400);

    await ok(set(adminCookie, limited.id, true));
    await ok(set(adminCookie, limited.id, true));
    assert.equal(
      logCount(`kind = 'PERMISSION_GRANTED' and "actorId" = ${adminId} and "targetUserId" = ${limited.id}`),
      1,
      'dar duas vezes registrou duas vezes (ou nenhuma)',
    );

    // Abre pela rota própria e pelas do time, sempre com registro e sem cache.
    const own = `"actorId" = ${limited.id} and "envelopeId" = '${docs.older.id}' and "ipAddress" = '${IP}'`;

    for (const path of sessionPaths(docs.older)) {
      const before = logCount(own);
      const res = await get(path, { cookie: limited.cookie });

      assert.ok(res.status === 200 && res.isPdf, `${path}: ${res.status}`);
      assert.match(res.headers.get('cache-control') ?? '', /no-store/, path);
      assert.equal(logCount(own), before + 1, `${path} abriu sem um registro`);
    }

    const beforeApi = logCount(own);
    const viaApi = await get(apiPaths(docs.older)[0], { apiToken: limited.token });

    assert.ok(viaApi.status === 200 && viaApi.isPdf, `API: ${viaApi.status}`);
    assert.equal(logCount(own), beforeApi + 1, 'a API abriu sem registro');

    // O próprio documento não é registrado.
    await get(sessionPaths(docs.mine)[2], { cookie: limited.cookie });
    assert.equal(logCount(`"actorId" = ${limited.id} and "envelopeId" = '${docs.mine.id}'`), 0);

    // Tirada, volta a 403.
    await ok(set(adminCookie, limited.id, false));
    assert.equal((await get(contentPath(docs.older), { cookie: limited.cookie })).status, 403);
    assert.equal((await get(sessionPaths(docs.older)[2], { cookie: limited.cookie })).status, 403);
    assert.equal(logCount(`kind = 'PERMISSION_REVOKED' and "targetUserId" = ${limited.id}`), 1);

    // Deixar de ser admin tira, e voltar a ser não devolve.
    await ok(set(adminCookie, outsider.id, true));
    assert.equal((await get(contentPath(docs.older), { cookie: outsider.cookie })).status, 200);
    await ok(trpcAs(adminCookie, 'mutation', 'admin.user.update', { id: outsider.id, roles: ['USER'] }));
    assert.equal((await get(contentPath(docs.older), { cookie: outsider.cookie })).status, 403);
    await ok(trpcAs(adminCookie, 'mutation', 'admin.user.update', { id: outsider.id, roles: ['USER', 'ADMIN'] }));
    assert.equal((await get(contentPath(docs.older), { cookie: outsider.cookie })).status, 403);
    assert.equal(logCount(`kind = 'PERMISSION_REVOKED' and "targetUserId" = ${outsider.id}`), 1);
  },
  'ON',
);

sessionTest(
  'LIGADO: ninguém vira dono pelo e-mail, e o e-mail de quem assina não vai para um admin sem a permissão',
  async () => {
    const asLimited = (procedure, input) => trpcAs(limited.cookie, 'mutation', procedure, input);

    for (const [procedure, input] of [
      ['admin.user.update', { id: limited.id, email: admin.email }],
      ['admin.user.update', { id: limited.id, email: admin.email.toUpperCase() }],
      ['admin.user.update', { id: adminId, email: `docs-outro-${RUN}@revalle.com.br` }],
      ['admin.user.update', { id: adminId, roles: ['USER'] }],
      ['admin.user.disable', { id: adminId }],
      ['admin.user.delete', { id: adminId }],
    ]) {
      assert.equal((await asLimited(procedure, input)).status, 403, `${procedure} ${JSON.stringify(input)}`);
    }

    assert.equal(
      db(`select email || ' ' || disabled from "User" where id = ${adminId}`).toLowerCase(),
      `${admin.email.toLowerCase()} false`,
      'a conta do dono mudou',
    );

    // Uma conta comum pode mudar, com registro.
    const renamed = `docs-renomeado-${RUN}@revalle.com.br`;

    await ok(asLimited('admin.user.update', { id: common.id, email: renamed }));
    assert.equal(
      logCount(
        `kind = 'ACCOUNT_EMAIL_CHANGED' and "actorId" = ${limited.id} and "targetEmail" = '${common.email}' and detail = '${renamed}'`,
      ),
      1,
    );

    const recipientId = Number(db(`select id from "Recipient" where "envelopeId" = '${docs.newer.id}' limit 1`));

    for (const email of [limited.email, outsider.email]) {
      assert.equal((await asLimited('admin.recipient.update', { id: recipientId, email })).status, 403, email);
    }

    await ok(asLimited('admin.recipient.update', { id: recipientId, email: `docs-trocado-${RUN}@revalle.com.br` }));
    assert.equal(
      logCount(`kind = 'RECIPIENT_EMAIL_CHANGED' and "actorId" = ${limited.id} and "envelopeId" = '${docs.newer.id}'`),
      1,
    );
  },
  'ON',
);

sessionTest(
  'LIGADO: o admin que se põe como Gerente em Pessoas fica registrado',
  async () => {
    const gained = `kind = 'TEAM_ROLE_GAINED' and "actorId" = ${limited.id} and "targetUserId" = ${limited.id}`;
    const save = (role) =>
      trpcAs(limited.cookie, 'mutation', 'revalle.people.save', {
        userId: limited.id,
        primaryOrganisationId: organisationId,
        units: [{ organisationId, teams: [{ teamId, role }] }],
        isFinanceMember: false,
        isAccountingMember: false,
        scopeOrganisationIds: [],
      });

    await ok(save('MEMBER'));
    assert.equal(logCount(gained), 0, 'salvar sem mudar o papel registrou');

    try {
      await ok(save('MANAGER'));
      assert.equal(logCount(gained), 1, 'virar Gerente não foi registrado');
      assert.ok(db(`select detail from "RevalleContentAccessLog" where ${gained}`).includes('Time Documentos'));

      // Limite conhecido: como Gerente, vê o time pelo papel (sem a permissão).
      assert.equal((await get(sessionPaths(docs.older)[2], { cookie: limited.cookie })).status, 200);

      const accesses = await ok(trpcAs(adminCookie, 'query', 'revalle.content.accesses', { personId: limited.id }));

      assert.ok(
        accesses.rows.some((row) => row.kind === 'TEAM_ROLE_GAINED'),
        'o dono não vê a mudança',
      );
    } finally {
      await ok(save('MEMBER'));
    }

    assert.equal((await get(sessionPaths(docs.older)[2], { cookie: limited.cookie })).status, 403);
  },
  'ON',
);

sessionTest(
  'DESLIGADO: ninguém tem a permissão, o admin Membro vê o time inteiro (v.27) e nada é registrado',
  async () => {
    const before = logCount('true');
    const me = await ok(trpcAs(adminCookie, 'query', 'revalle.content.me', undefined));

    assert.deepEqual(me, { controlled: false, isOwner: false, canView: false });

    // Nem uma linha gravada antes vale sem a variável.
    db(
      `insert into "RevalleContentGrant" ("userId", "grantedById") values (${limited.id}, ${adminId}) on conflict do nothing`,
    );

    for (const cookie of [adminCookie, limited.cookie, outsider.cookie]) {
      assert.equal((await get(contentPath(docs.older), { cookie })).status, 403);
      assert.equal((await trpcAs(cookie, 'query', 'revalle.content.accesses', {})).status, 403);
      assert.equal(
        (await trpcAs(cookie, 'mutation', 'revalle.content.setPermission', { userId: limited.id, allowed: true }))
          .status,
        403,
      );
    }

    // O acesso da v.32: o admin Membro abre o documento do colega; o de fora do time, não.
    for (const path of sessionPaths(docs.older).slice(2)) {
      const res = await get(path, { cookie: limited.cookie });

      assert.ok(res.status === 200 && res.isPdf, `${path}: ${res.status}`);
    }

    assert.equal((await get(apiPaths(docs.older)[0], { apiToken: limited.token })).status, 200);
    assert.equal((await get(sessionPaths(docs.older)[2], { cookie: outsider.cookie })).status, 403);
    assert.equal((await get(sessionPaths(docs.older)[4], { cookie: outsider.cookie })).status, 404);

    assert.equal(logCount('true'), before, 'registrou com a variável vazia');
  },
  'OFF',
);

sessionTest('telas a 1280 e 390 px', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('sem a imagem do Playwright');

    return;
  }

  const browser = await runBrowserScript({
    script: 'admin-documents.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      adminCookie,
      limitedCookie: limited.cookie,
      limitedEmail: limited.email,
      controlled,
      run: RUN,
      envelopeId: docs.older.id,
      title: docs.older.title,
      forbidden: FORBIDDEN,
    },
    shotDir: process.env.REVSIGN_ADMIN_DOCS_SHOTS,
    timeout: 300_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
