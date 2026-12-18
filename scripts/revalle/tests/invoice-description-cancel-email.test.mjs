// v.50: "Descrição da nota" (revalle.invoice.setDescription) e o e-mail a quem enviou quando o Financeiro cancela a nota.
// Confere:
//   - descrição no rascunho: gravada sem os espaços das pontas e com as quebras de linha; volta no estado da nota
//     (`invoice.get`, por arquivo); vazia apaga; 501 caracteres = 400; quem não abre o documento = 404; arquivo de outro
//     envio = 404; sem sessão = 401;
//   - boleto: o arquivo de boleto do envio também tem descrição;
//   - depois do envio: 400 "Depois do envio, a descrição da nota não muda." e nada muda;
//   - o Financeiro vê: a página da NF mostra "Descrição de quem enviou" com o texto; a lista traz `description` e a busca
//     acha a nota pela descrição; a planilha tem `descricao` por último, numa linha só (" / ");
//   - cancelamento: quem enviou recebe UM e-mail "Nota cancelada pelo Financeiro: {título}", com o arquivo, o motivo,
//     quem cancelou e o link da página do documento; cancelar de novo (400) não manda outro; quem assina não recebe;
//   - não sai e-mail quando a conta de quem enviou está desativada nem quando quem cancelou é quem enviou.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, dono do REVSIGN_API_TOKEN, fora dos perfis), REVSIGN_ADMIN_* (rsadmin, ADMIN,
// marcado como Financeiro) e duas contas novas a cada execução: um membro do Financeiro e um terceiro sem perfil. As
// notas "de outro dono" são criadas pelo token e passadas para a conta nova no banco (`Envelope.userId`). Usa o Mailpit
// (localhost:8025). Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';

import './account-autologin.mjs'; // conta obrigatória (16/11/2026): entra na conta de quem assina pelo e-mail da empresa
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  boletoPdfFile,
  chooseInvoice,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  ensureInvoiceAccounts,
  fetchIdempotent,
  invoicePdfFile,
  mailById,
  mailIdsTo,
  mailsTo,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

// Para antes de criar qualquer NF se o app puder chamar o Gemini de verdade (pago). Ver helpers.mjs.
assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Descricao-${RUN}-Senha!9`;
const REASON = 'Nota de teste enviada por engano pelo remetente.';
const AFTER_SEND = 'Depois do envio, a descrição da nota não muda.';
const TOO_LONG = 'A descrição pode ter até 500 caracteres.';
const ALREADY_CANCELLED = 'Essa nota já foi cancelada.';
const SUBJECT = (title) => `Nota cancelada pelo Financeiro: ${title}`;
// Palavra única por execução: a busca da lista acha a nota só pela descrição.
const MARKER = `ventilador${RUN}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json ?? {};
const flat = (text) => (text ?? '').replace(/\s+/g, ' ');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());

let userCookie;
let adminCookie;
let financeOnly;
let outsider;

const setDescription = (cookie, envelopeId, envelopeItemId, description) =>
  trpcAs(cookie, 'mutation', 'revalle.invoice.setDescription', { envelopeId, envelopeItemId, description });
const storedDescription = (envelopeItemId) =>
  db(`select coalesce(description, '<nulo>') from "RevalleInvoiceFile" where "envelopeItemId" = '${envelopeItemId}'`);
const cancel = (envelopeId, cookie = adminCookie) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.cancel', { envelopeId, reason: REASON });
const firstItemId = (envelopeId) =>
  db(`select id from "EnvelopeItem" where "envelopeId" = '${envelopeId}' order by "order" limit 1`);

const refused = (res, status, message, label) => {
  assert.equal(res.status, status, `${label}: ${res.text}`);

  if (message) {
    assert.ok(errorOf(res).message?.includes(message), `${label}: ${res.text}`);
  }
};

// NF de uma nota (um DANFE novo) do usuário comum, classificada; `send` escolhe a conta e o centro e envia.
const newInvoice = async (label, { send = false } = {}) => {
  const email = `v50-desc-${label}-${RUN}@revalle.com.br`;
  const title = `[TESTE NF] descricao ${label} ${RUN}`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email }], pdf: invoicePdfFile({ variant: `v50-${label}-${RUN}` }), title }),
  );

  assert.equal(created.status, 200, created.text);

  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: created.id });

  assert.equal(classified.status, 200, classified.text);
  assert.equal(data(classified).isInvoice, 'YES', 'o DANFE não foi detectado como nota');

  const doc = { id: created.id, title, itemId: firstItemId(created.id), signerEmail: email };

  if (send) {
    await sendInvoice(doc);
  }

  return doc;
};

const sendInvoice = async (doc) => {
  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: doc.id });

  assert.equal(chosen.status, 200, chosen.text);
  assert.equal((await distribute(doc.id)).length, 1);
  assert.equal(
    db(`select "financeStatus" from "RevalleInvoiceClassification" where "envelopeId" = '${doc.id}'`),
    'PENDING_APPROVAL',
  );
};

// Envelope com um DANFE e um boleto (API v2, um campo de assinatura em cada arquivo).
const newInvoiceWithBoleto = async (label) => {
  const files = [
    invoicePdfFile({ variant: `v50-${label}-nf-${RUN}` }),
    boletoPdfFile({ variant: `v50-${label}-boleto-${RUN}`, amountCents: 15000, dueDate: '2030-01-10' }),
  ];
  const form = new FormData();

  form.append(
    'payload',
    JSON.stringify({
      title: `[TESTE NF] descricao ${label} ${RUN}`,
      type: 'DOCUMENT',
      meta: { distributionMethod: 'NONE' },
      recipients: [
        {
          role: 'SIGNER',
          name: 'Teste',
          email: `v50-desc-${label}-${RUN}@revalle.com.br`,
          fields: files.map((_, identifier) => ({
            type: 'SIGNATURE',
            identifier,
            page: 1,
            positionX: 10,
            positionY: 80,
            width: 30,
            height: 8,
          })),
        },
      ],
    }),
  );

  for (const file of files) {
    form.append('files', new File([readFileSync(file)], path.basename(file), { type: 'application/pdf' }));
  }

  const created = await retryCreateOnStaleSocket(async () => {
    const res = await fetch(`${BASE_URL}/api/v2-beta/envelope/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.REVSIGN_API_TOKEN}` },
      body: form,
    });

    return { status: res.status, body: await res.json() };
  });

  assert.equal(created.status, 200, JSON.stringify(created.body));

  const envelope = (await api('GET', `/envelope/${created.body.id}`)).body;

  return { id: created.body.id, itemIds: envelope.envelopeItems.map((item) => item.id) };
};

const csv = (cookie, query = '') =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?de=${today()}${query}`,
    { headers: { Cookie: cookie }, redirect: 'manual' },
    async (res) => ({
      status: res.status,
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()),
    }),
  );

// E-mails do aviso de cancelamento de `title` que chegaram a `to` depois do retrato `seen`.
const cancelMailsSince = async (to, seen, title) =>
  (await mailsTo(to)).filter((message) => !seen.has(message.ID) && message.Subject === SUBJECT(title));

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);

  const adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  const userId = Number(db(`select id from "User" where email = '${user.email}'`));
  const marked = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: adminId,
    member: true,
  });

  assert.equal(marked.status, 200, marked.text);
  // Quem enviou não é do Financeiro (senão o aviso não sairia: seria ele mesmo cancelando).
  db(`delete from "RevalleFinanceMember" where "userId" = ${userId}`);
  await ensureInvoiceAccounts(adminCookie);
  db('delete from "RateLimit"');

  const account = (label) =>
    createConfirmedAccount({
      email: `v50-desc-${label}-${RUN}@revalle.com.br`,
      name: `Descricao Teste ${label}`,
      password: PASSWORD,
    });

  financeOnly = await account('financeiro');
  outsider = await account('terceiro');

  const added = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: financeOnly.id,
    member: true,
  });

  assert.equal(added.status, 200, added.text);
});

after(() => {
  if (financeOnly) {
    db(`delete from "RevalleFinanceMember" where "userId" = ${financeOnly.id}`);
  }
});

sessionTest('descrição no rascunho: grava, normaliza, apaga, recusa o longo e quem não abre o documento', async () => {
  const doc = await newInvoice('rascunho');

  const saved = await setDescription(userCookie, doc.id, doc.itemId, `  Conserto do ar\r\ndo armazém ${MARKER}  `);

  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(data(saved), { description: `Conserto do ar\ndo armazém ${MARKER}` });
  assert.equal(storedDescription(doc.itemId), `Conserto do ar\ndo armazém ${MARKER}`);

  const state = await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: doc.id });

  assert.equal(state.status, 200, state.text);
  assert.equal(
    data(state).documents.find((file) => file.envelopeItemId === doc.itemId)?.description,
    `Conserto do ar\ndo armazém ${MARKER}`,
  );

  // Vazia apaga; a seguinte grava de novo.
  assert.deepEqual(data(await setDescription(userCookie, doc.id, doc.itemId, '   ')), { description: null });
  assert.equal(storedDescription(doc.itemId), '<nulo>');

  refused(await setDescription(userCookie, doc.id, doc.itemId, 'x'.repeat(501)), 400, TOO_LONG, '501 caracteres');
  assert.equal(storedDescription(doc.itemId), '<nulo>');

  // 500 depois de tirar os espaços das pontas passa.
  assert.equal((await setDescription(userCookie, doc.id, doc.itemId, ` ${'y'.repeat(500)} `)).status, 200);
  assert.equal(storedDescription(doc.itemId).length, 500);

  // Quem não abre o documento, arquivo de outro envio e sem sessão.
  refused(await setDescription(outsider.cookie, doc.id, doc.itemId, 'invasão'), 404, null, 'terceiro');

  const other = await newInvoice('outro');

  refused(await setDescription(userCookie, doc.id, other.itemId, 'arquivo de outro envio'), 404, null, 'outro envio');
  assert.equal(storedDescription(other.itemId), '<nulo>');

  const anonymous = await fetchIdempotent(
    `${BASE_URL}/api/trpc/revalle.invoice.setDescription`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(BASE_URL).origin },
      body: JSON.stringify({ json: { envelopeId: doc.id, envelopeItemId: doc.itemId, description: 'x' } }),
    },
    async (res) => res.status,
  );

  assert.equal(anonymous, 401);
  assert.equal(storedDescription(doc.itemId).length, 500);
});

sessionTest('boleto do envio também tem descrição', async () => {
  const env = await newInvoiceWithBoleto('boleto');
  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: env.id });

  assert.equal(classified.status, 200, classified.text);

  const boleto = data(classified).documents.find((file) => file.kind === 'BOLETO');

  assert.ok(boleto, `o boleto não foi detectado: ${JSON.stringify(data(classified).documents.map((d) => d.kind))}`);

  const saved = await setDescription(userCookie, env.id, boleto.envelopeItemId, 'Parcela 1 de 2 do conserto');

  assert.equal(saved.status, 200, saved.text);
  assert.equal(storedDescription(boleto.envelopeItemId), 'Parcela 1 de 2 do conserto');
});

sessionTest(
  'enviada: a descrição não muda mais; o Financeiro a vê na página, na lista, na busca e na planilha',
  async () => {
    const doc = await newInvoice('enviada');
    const text = `Troca do compressor\ndo ar do armazém ${MARKER}`;

    assert.equal((await setDescription(userCookie, doc.id, doc.itemId, text)).status, 200);

    await sendInvoice(doc);

    refused(await setDescription(userCookie, doc.id, doc.itemId, 'outra'), 400, AFTER_SEND, 'depois do envio');
    refused(await setDescription(adminCookie, doc.id, doc.itemId, 'outra'), 400, AFTER_SEND, 'admin depois do envio');
    assert.equal(storedDescription(doc.itemId), text);

    // A página da NF (HTML do servidor) mostra o rótulo e o texto.
    const page = await fetchIdempotent(
      `${BASE_URL}/notas-fiscais/${doc.id}`,
      { headers: { Cookie: financeOnly.cookie } },
      async (res) => ({ status: res.status, html: await res.text() }),
    );

    assert.equal(page.status, 200);
    assert.ok(page.html.includes('Descrição de quem enviou'), 'a página da NF não mostra a descrição');
    assert.ok(page.html.includes(`do ar do armazém ${MARKER}`), 'a página da NF não traz o texto da descrição');

    // A lista traz a descrição, e a busca acha a nota por ela.
    const found = await trpcAs(financeOnly.cookie, 'query', 'revalle.invoice.find', {
      perPage: 100,
      from: today(),
      query: MARKER,
    });

    assert.equal(found.status, 200, found.text);

    const rows = data(found).data.filter((row) => row.id === doc.id);

    assert.equal(rows.length, 1, 'a busca pela descrição não achou a nota');
    assert.equal(rows[0].description, text);

    // Planilha: `descricao` por último, numa linha só.
    const sheet = await csv(financeOnly.cookie, `&busca=${MARKER}`);

    assert.equal(sheet.status, 200);

    const [header, ...lines] = sheet.text.replace(/^﻿/, '').trim().split('\r\n');

    assert.equal(header.split(';').at(-1), 'descricao');

    const line = lines.find((row) => row.startsWith(`${doc.id};`));

    assert.ok(line, 'a nota não está na planilha');
    assert.ok(line.endsWith(`;Troca do compressor / do ar do armazém ${MARKER}`), line);
  },
);

sessionTest('cancelada: quem enviou recebe um e-mail só, com o arquivo, o motivo, quem e o link', async () => {
  const doc = await newInvoice('cancelada', { send: true });
  const seenOwner = await mailIdsTo(user.email);
  const seenSigner = await mailIdsTo(doc.signerEmail);

  const res = await cancel(doc.id, financeOnly.cookie);

  assert.equal(res.status, 200, res.text);

  const mail = await waitNewMail(user.email, seenOwner, {
    matches: (message) => message.Subject === SUBJECT(doc.title),
    what: 'E-mail do cancelamento',
  });
  const text = flat(mail.Text);
  const fileName = db(`select title from "EnvelopeItem" where id = '${doc.itemId}'`);
  const teamUrl = db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${doc.id}'`);
  const byName = db(`select coalesce(nullif(trim(name), ''), email) from "User" where id = ${financeOnly.id}`);

  assert.ok(text.includes('O Financeiro cancelou uma nota fiscal que você enviou'), text);
  assert.ok(text.includes(fileName), `sem o nome do arquivo: ${text}`);
  assert.ok(!text.includes('Nota 1 de 1'), 'uma nota só não leva a posição');
  assert.ok(text.includes(`Motivo: ${REASON}`), text);
  assert.ok(text.includes(`Cancelada por ${byName} em `), text);
  assert.ok(text.includes('(horário de Brasília)'), text);
  assert.ok(text.includes(`/t/${teamUrl}/documents/${doc.id}`), `sem o link do documento: ${text}`);

  // Cancelar de novo é recusado e não manda outro; quem assina não recebe nada.
  refused(await cancel(doc.id, financeOnly.cookie), 400, ALREADY_CANCELLED, 'cancelar de novo');
  await sleep(5000);

  assert.equal((await cancelMailsSince(user.email, seenOwner, doc.title)).length, 1, 'saiu mais de um aviso');
  assert.deepEqual(
    [...(await mailIdsTo(doc.signerEmail))].filter((id) => !seenSigner.has(id)),
    [],
    'quem assina recebeu e-mail do cancelamento',
  );
  assert.ok((await mailById(mail.ID)).HTML?.includes(`/t/${teamUrl}/documents/${doc.id}`), 'o botão não leva à página');
});

sessionTest('sem e-mail: dono com a conta desativada e dono que cancelou a própria nota', async () => {
  // Dono desativado: a nota passa para uma conta nova, desativada antes do cancelamento.
  const disabledOwner = await createConfirmedAccount({
    email: `v50-desc-desativado-${RUN}@revalle.com.br`,
    name: 'Descricao Teste desativado',
    password: PASSWORD,
  });
  const first = await newInvoice('dono-desativado', { send: true });

  db(`update "Envelope" set "userId" = ${disabledOwner.id} where id = '${first.id}'`);
  db(`update "User" set disabled = true where id = ${disabledOwner.id}`);

  const seenDisabled = await mailIdsTo(disabledOwner.email);

  assert.equal((await cancel(first.id, financeOnly.cookie)).status, 200);

  // Dono que é do Financeiro e cancela a própria nota.
  const second = await newInvoice('dono-cancela', { send: true });

  db(`update "Envelope" set "userId" = ${financeOnly.id} where id = '${second.id}'`);

  const seenSelf = await mailIdsTo(financeOnly.email);

  assert.equal((await cancel(second.id, financeOnly.cookie)).status, 200);

  // Uma nota de controle depois: quando o aviso dela chega, os jobs anteriores já rodaram.
  const control = await newInvoice('controle', { send: true });
  const seenUser = await mailIdsTo(user.email);

  assert.equal((await cancel(control.id, financeOnly.cookie)).status, 200);
  await waitNewMail(user.email, seenUser, {
    matches: (message) => message.Subject === SUBJECT(control.title),
    what: 'E-mail do cancelamento de controle',
  });
  await sleep(2000);

  assert.deepEqual(
    await cancelMailsSince(disabledOwner.email, seenDisabled, first.title),
    [],
    'avisou a conta desativada',
  );
  assert.deepEqual(await cancelMailsSince(financeOnly.email, seenSelf, second.title), [], 'avisou quem cancelou');

  db(`update "User" set disabled = false where id = ${disabledOwner.id}`);
});
