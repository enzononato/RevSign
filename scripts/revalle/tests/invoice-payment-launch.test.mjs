// v.61: forma de pagamento da nota e a etapa "A lançar → Lançada" do Financeiro. Confere:
//   - envio pela tela (sessão) sem a forma = recusado, o rascunho fica; o mesmo rascunho pela API pública sai e a nota
//     chega "Não informada" (automação que envia NF pela API não quebra);
//   - depois do envio, só o Financeiro (ou o admin) muda a forma: o dono leva 403, a chave inválida 400; a mudança fica
//     no histórico (REVALLE_INVOICE_PAYMENT_CHANGED); a chave sai inteira para o Financeiro e mascarada para o dono;
//   - lançamento: só depois da aprovação; a Contabilidade leva 403; o Financeiro marca com texto e print, a nota sai de
//     "A lançar" e entra em "Lançadas", a prova abre para ele; marcar de novo não regrava; desfazer volta a "A lançar";
//     print que não é imagem nem PDF = 400;
//   - boleto no mesmo PDF da nota: com a forma Boleto e sem arquivo de boleto, o envio pede o arquivo; marcada a caixa, o
//     vencimento vem da linha digitável do texto da nota, o envio pela tela sai e a nota entra em "Boletos por vencimento";
//   - a linha do backfill existe depois da subida;
//   - no navegador (`browser/invoice-payment-launch.browser.mjs`): o diálogo de envio (tipo da chave, chave inválida, caixa
//     do boleto no PDF), a página da nota "Não informada" preenchida pelo Financeiro, o dono sem o botão, e a fila
//     "A lançar" → "Lançadas" pelo diálogo, com prints em REVSIGN_F9_SHOTS.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, dono do REVSIGN_API_TOKEN, sem perfil), REVSIGN_ADMIN_* (rsadmin, ADMIN,
// marcado como Financeiro) e uma conta nova a cada execução na Contabilidade. Dados fictícios. Sem Gemini pago.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  boletoLines,
  chooseInvoice,
  createConfirmedAccount,
  createEnvelope,
  db,
  drawingPng,
  ensureInvoiceAccounts,
  fetchIdempotent,
  hasPlaywrightImage,
  invoicePdfFile,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  TEST_PIX_KEY,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Pagamento-${RUN}-Senha!9`;
const PIX_FULL = '11.222.333/0001-81';
const PIX_MASKED = '11.***.***/****-81';

let userCookie;
let adminCookie;
let accountant;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json ?? {};

// 'AAAA-MM-DD' em Brasília, `days` dias a partir de hoje.
const brasiliaDay = (days) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Bahia' });

const status = (envelopeId) => db(`select status from "Envelope" where id = '${envelopeId}'`);
const fileRow = (envelopeId, columns) =>
  db(`select ${columns} from "RevalleInvoiceFile" where "envelopeId" = '${envelopeId}' and kind = 'NF'`);

const getState = async (envelopeId) => {
  const res = await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId });

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const isReading = (state) =>
  state.suggestionStatus === 'PENDING' || state.documents.some((doc) => doc.suggestionStatus === 'PENDING');

// Classifica e espera a leitura (servidor falso do Gemini, ou sem IA) assentar.
const classifyAndSettle = async (envelopeId) => {
  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId });

  assert.equal(classified.status, 200, classified.text);

  const deadline = performance.now() + 40_000;
  let state = await getState(envelopeId);

  while (isReading(state) && performance.now() < deadline) {
    await sleep(400);
    state = await getState(envelopeId);
  }

  assert.ok(!isReading(state), 'a leitura não terminou');

  return state;
};

const noteOf = (state) => state.documents.find((doc) => doc.kind === 'NF');

// Rascunho de uma NF (com a conta e o centro, sem a forma de pagamento). `extraLines` entra no texto do DANFE.
const newDraft = async (label, { extraLines = [] } = {}) => {
  const title = `[TESTE NF] pagamento ${label} ${RUN}`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `v61-pagamento-${label}-${RUN}@revalle.com.br` }],
      pdf: invoicePdfFile({ variant: `nf-${label}`, extraLines }),
      title,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const state = await classifyAndSettle(created.id);
  const note = noteOf(state);

  assert.ok(note, `sem nota: ${JSON.stringify(state.documents.map((doc) => doc.kind))}`);

  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: created.id, payment: null });

  assert.equal(chosen.status, 200, chosen.text);

  return { id: created.id, title, itemId: note.envelopeItemId };
};

// O envio como o diálogo da tela faz (tRPC com a sessão) e como uma automação faz (API pública com o token).
const sendFromScreen = (envelopeId) =>
  trpcAs(
    userCookie,
    'mutation',
    'envelope.distribute',
    { envelopeId },
    { 'x-team-id': db(`select "teamId" from "Envelope" where id = '${envelopeId}'`) },
  );
const sendFromApi = (envelopeId) => api('POST', '/envelope/distribute', { envelopeId });

const setPayment = (cookie, input) => trpcAs(cookie, 'mutation', 'revalle.invoice.setPayment', input);
const approve = (envelopeId) => trpcAs(adminCookie, 'mutation', 'revalle.finance.approve', { envelopeId });
const launch = (cookie, doc, extra = {}) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.launch', {
    notes: [{ envelopeId: doc.id, envelopeItemId: doc.itemId }],
    ...extra,
  });

const findRows = async (cookie, filters) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', { perPage: 100, query: RUN, ...filters });

  assert.equal(res.status, 200, res.text);

  return data(res).data;
};

const rowOf = async (cookie, doc, filters = {}) => (await findRows(cookie, filters)).find((row) => row.id === doc.id);

const auditOf = (envelopeId, type) =>
  db(
    `select coalesce(data->>'previousMethod', '-') || '|' || (data->>'method') from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = '${type}' order by "createdAt"`,
  );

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
  db(`delete from "RevalleFinanceMember" where "userId" = ${userId}`);
  db(`delete from "RevalleAccountingMember" where "userId" in (${userId}, ${adminId})`);
  await ensureInvoiceAccounts(adminCookie);
  db('delete from "RateLimit"');

  accountant = await createConfirmedAccount({
    email: `v61-contab-${RUN}@revalle.com.br`,
    name: 'Contabilidade Pagamento Teste',
    password: PASSWORD,
  });

  const added = await trpcAs(adminCookie, 'mutation', 'revalle.accounting.adminSetMember', {
    userId: accountant.id,
    isMember: true,
  });

  assert.equal(added.status, 200, added.text);
});

after(() => {
  if (accountant) {
    db(`delete from "RevalleAccountingMember" where "userId" = ${accountant.id}`);
  }
});

test('a subida da v.61 grava a linha única do backfill', () => {
  assert.equal(db(`select count(*) from "RevalleInvoiceLaunchBackfill" where id = 1`), '1');
});

let apiNote;

sessionTest('envio pela tela exige a forma de pagamento; pela API a nota sai "Não informada"', async () => {
  const doc = await newDraft('api');
  const refusedSend = await sendFromScreen(doc.id);

  assert.equal(refusedSend.ok, false, refusedSend.text);
  assert.ok(/forma de pagamento/i.test(errorOf(refusedSend).message ?? ''), refusedSend.text);
  assert.equal(status(doc.id), 'DRAFT');

  const sent = await sendFromApi(doc.id);

  assert.equal(sent.status, 200, sent.text);
  assert.equal(status(doc.id), 'PENDING');
  assert.equal(fileRow(doc.id, `coalesce("paymentMethod"::text, '-')`), '-');

  const row = await rowOf(adminCookie, doc);

  assert.deepEqual(row?.payment, { method: null, pixKeyType: null, pixKey: null, dueDate: null });

  apiNote = doc;
});

sessionTest(
  'depois do envio, só o Financeiro muda a forma; fica no histórico e a chave sai mascarada ao dono',
  async () => {
    assert.ok(apiNote, 'depende do teste anterior');

    const input = { envelopeId: apiNote.id, envelopeItemId: apiNote.itemId, method: 'PIX', pixKey: TEST_PIX_KEY };
    const byOwner = await setPayment(userCookie, input);

    assert.equal(byOwner.status, 403, byOwner.text);
    assert.equal(fileRow(apiNote.id, `coalesce("paymentMethod"::text, '-')`), '-');

    const byAccountant = await setPayment(accountant.cookie, input);

    assert.ok([403, 404].includes(byAccountant.status), byAccountant.text);

    const invalid = await setPayment(adminCookie, { ...input, pixKey: '123' });

    assert.equal(invalid.status, 400, invalid.text);
    assert.equal(fileRow(apiNote.id, `coalesce("paymentMethod"::text, '-')`), '-');

    const byFinance = await setPayment(adminCookie, input);

    assert.equal(byFinance.status, 200, byFinance.text);
    assert.equal(
      fileRow(apiNote.id, `"paymentMethod" || '|' || "pixKey" || '|' || "pixKeyType"`),
      'PIX|11222333000181|CNPJ',
    );
    assert.equal(auditOf(apiNote.id, 'REVALLE_INVOICE_PAYMENT_CHANGED'), '-|PIX');

    assert.equal((await rowOf(adminCookie, apiNote))?.payment.pixKey, PIX_FULL);
    assert.equal((await rowOf(userCookie, apiNote))?.payment.pixKey, PIX_MASKED);
    assert.equal((await rowOf(userCookie, apiNote))?.launch, null, 'o dono não vê a etapa do lançamento');
  },
);

sessionTest(
  'lançamento: depois da aprovação, com prova; Contabilidade só lê; desfazer volta para "A lançar"',
  async () => {
    const doc = await newDraft('lancar');

    assert.equal(
      (
        await setPayment(userCookie, {
          envelopeId: doc.id,
          envelopeItemId: doc.itemId,
          method: 'PIX',
          pixKey: TEST_PIX_KEY,
        })
      ).status,
      200,
    );
    assert.equal((await sendFromScreen(doc.id)).status, 200);

    const early = await launch(adminCookie, doc);

    assert.equal(early.ok, false, 'lançar antes da aprovação');
    assert.equal(fileRow(doc.id, `("launchedAt" is null)::text`), 'true');

    assert.equal((await approve(doc.id)).status, 200);
    assert.ok(await rowOf(adminCookie, doc, { finance: 'a-lancar' }), 'a aprovada não está em "A lançar"');
    assert.equal((await rowOf(adminCookie, doc, { finance: 'a-lancar' }))?.launch?.stage, 'TO_LAUNCH');

    const byAccountant = await launch(accountant.cookie, doc);

    assert.equal(byAccountant.status, 403, byAccountant.text);
    assert.ok(await rowOf(accountant.cookie, doc, { finance: 'a-lancar' }), 'a Contabilidade consulta a fila');

    const notAnImage = await launch(adminCookie, doc, {
      proof: { fileName: 'prova.png', base64: Buffer.from('não é imagem').toString('base64') },
    });

    assert.equal(notAnImage.status, 400, notAnImage.text);
    assert.equal(fileRow(doc.id, `("launchedAt" is null)::text`), 'true');

    const png = drawingPng().replace(/^data:image\/png;base64,/, '');
    const launched = await launch(adminCookie, doc, {
      note: '  Lançada no sistema, lançamento nº 4242 (teste)  ',
      proof: { fileName: 'print.png', base64: png },
    });

    assert.equal(launched.status, 200, launched.text);
    assert.deepEqual(data(launched), { launched: 1, skipped: 0 });
    assert.equal(fileRow(doc.id, `"launchNote"`), 'Lançada no sistema, lançamento nº 4242 (teste)');
    assert.equal(await rowOf(adminCookie, doc, { finance: 'a-lancar' }), undefined);
    assert.equal((await rowOf(adminCookie, doc, { finance: 'lancadas' }))?.launch?.stage, 'LAUNCHED');

    const proofId = fileRow(doc.id, `"launchProofId"`);
    const proof = (cookie) =>
      fetchIdempotent(
        `${BASE_URL}/notas-fiscais/${doc.id}/prova/${proofId}`,
        { headers: { Cookie: cookie }, redirect: 'manual' },
        async (res) => ({ status: res.status, type: res.headers.get('content-type') }),
      );

    assert.deepEqual(await proof(adminCookie), { status: 200, type: 'image/png' });

    const again = await launch(adminCookie, doc);

    assert.deepEqual(data(again), { launched: 0, skipped: 1 });

    const undone = await trpcAs(adminCookie, 'mutation', 'revalle.finance.undoLaunch', {
      envelopeId: doc.id,
      envelopeItemId: doc.itemId,
    });

    assert.equal(undone.status, 200, undone.text);
    assert.ok(await rowOf(adminCookie, doc, { finance: 'a-lancar' }), 'desfeito, volta para "A lançar"');
    assert.equal(
      Number(
        db(
          `select count(*) from "DocumentAuditLog" where "envelopeId" = '${doc.id}' and type like 'REVALLE_INVOICE_LAUNCH%'`,
        ),
      ),
      2,
    );
  },
);

let pdfBoletoNote;

sessionTest('boleto no mesmo PDF da nota: a caixa libera o envio e o vencimento vem da linha digitável', async () => {
  const dueDate = brasiliaDay(12);
  const doc = await newDraft('boleto-no-pdf', { extraLines: boletoLines({ amountCents: 15000, dueDate }) });
  const base = { envelopeId: doc.id, envelopeItemId: doc.itemId };

  assert.equal((await setPayment(userCookie, { ...base, method: 'BOLETO' })).status, 200);

  const withoutFile = noteOf(await getState(doc.id)).payment;

  assert.ok(/arquivo do boleto/.test(withoutFile.problem ?? ''), JSON.stringify(withoutFile));
  assert.equal(withoutFile.hasBoletoFile, false);

  const refusedSend = await sendFromScreen(doc.id);

  assert.equal(refusedSend.ok, false, refusedSend.text);
  assert.equal(status(doc.id), 'DRAFT');

  const checked = await setPayment(userCookie, { ...base, method: 'BOLETO', boletoInInvoicePdf: true });

  assert.equal(checked.status, 200, checked.text);

  const payment = noteOf(await getState(doc.id)).payment;

  assert.equal(payment.problem, null, JSON.stringify(payment));
  assert.equal(payment.boletoInInvoicePdf, true);
  assert.equal(payment.suggestedDueDate, dueDate);

  const sent = await sendFromScreen(doc.id);

  assert.equal(sent.status, 200, sent.text);
  assert.equal(
    fileRow(doc.id, `"paymentDueDate"::text || '|' || "paymentDueDateFromBoleto" || '|' || "boletoInInvoicePdf"`),
    `${dueDate}|true|true`,
  );

  const row = await rowOf(adminCookie, doc, { finance: 'boletos' });

  assert.equal(row?.payment.method, 'BOLETO');
  assert.equal(row?.payment.dueDate, dueDate);

  pdfBoletoNote = doc;
});

sessionTest('no navegador: envio, página da nota e fila de lançamento', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('imagem do Playwright ausente no Docker');

    return;
  }

  assert.ok(apiNote && pdfBoletoNote, 'depende dos testes anteriores');

  const draft = await newDraft('tela', { extraLines: boletoLines({ amountCents: 15000, dueDate: brasiliaDay(20) }) });

  // A nota da API volta a "Não informada" para o Financeiro preencher pela página.
  db(
    `update "RevalleInvoiceFile" set "paymentMethod" = null, "pixKey" = null, "pixKeyType" = null where "envelopeId" = '${apiNote.id}'`,
  );

  const toLaunch = await newDraft('fila');

  assert.equal(
    (
      await setPayment(userCookie, {
        envelopeId: toLaunch.id,
        envelopeItemId: toLaunch.itemId,
        method: 'PIX',
        pixKey: TEST_PIX_KEY,
      })
    ).status,
    200,
  );
  assert.equal((await sendFromScreen(toLaunch.id)).status, 200);
  assert.equal((await approve(toLaunch.id)).status, 200);

  const teamUrl = db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${draft.id}'`);
  const browser = await runBrowserScript({
    script: 'invoice-payment-launch.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl,
      run: RUN,
      ownerCookie: userCookie,
      financeCookie: adminCookie,
      draftId: draft.id,
      draftDueDate: brasiliaDay(20),
      apiNoteId: apiNote.id,
      toLaunchId: toLaunch.id,
      toLaunchTitle: toLaunch.title,
      boletoNoteTitle: pdfBoletoNote.title,
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
    timeout: 300_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
  assert.equal(fileRow(apiNote.id, `"paymentMethod"::text`), 'PIX');
  assert.equal(fileRow(toLaunch.id, `("launchedAt" is not null)::text`), 'true');
  assert.equal(status(draft.id), 'DRAFT', 'o navegador não envia o rascunho');
});
