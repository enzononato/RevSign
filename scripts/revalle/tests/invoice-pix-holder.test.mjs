// v.65: titular da chave PIX, chave guardada por fornecedor e Novidades em destaque. Confere:
//   - no rascunho, o alerta do titular sai pelo CNPJ lido da nota: chave de outro CNPJ = OTHER_CNPJ (forte), chave de CPF
//     = PERSON_KEY (forte), e-mail = UNVERIFIABLE (só informa), outra filial do mesmo fornecedor = SAME_ROOT (leve). O
//     envio NÃO é barrado pelo alerta e nada é guardado no envio;
//   - o Financeiro aprova uma nota de alerta forte só com "Conferi o titular da chave PIX" (`pixHolderChecked`): sem ele
//     400 `PIX_HOLDER_CHECK_REQUIRED` e nada muda; com ele, a conferência fica na nota e no histórico
//     (REVALLE_INVOICE_PIX_HOLDER_CHECKED) e a chave fica guardada como a do fornecedor;
//   - num rascunho novo do mesmo fornecedor, "Usar a chave PIX já aprovada" copia a chave no servidor: quem envia a vê
//     mascarada (mesmo no rascunho), o admin inteira; digitar outra chave desfaz a cópia, e o Financeiro vê "chave
//     diferente da última aprovada"; aprovar a chave da filial (alerta leve) não pede a conferência e troca a guardada;
//   - o admin lista e apaga as chaves guardadas; quem não é admin leva 403;
//   - Novidades: o selo "Novo" e o aviso por pessoa (fechar o aviso não tira o selo; abrir a página tira os dois).
//
// Sessões: REVSIGN_USER_* (admin@hml.local, quem envia) e REVSIGN_ADMIN_* (rsadmin, ADMIN e Financeiro). Dados fictícios.
// Sem Gemini pago.

import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  createEnvelope,
  db,
  ensureInvoiceAccounts,
  hasPlaywrightImage,
  invoicePdfFile,
  makeAccessKey,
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
const OTHER_CNPJ_FULL = '11.222.333/0001-81';
const OTHER_CNPJ_MASKED = '11.***.***/****-81';
const PERSON_KEY = '52998224725';

const checkDigit = (digits) => {
  let weight = digits.length - 7;
  let sum = 0;

  for (const digit of digits) {
    sum += digit * weight;
    weight = weight === 2 ? 9 : weight - 1;
  }

  const rest = sum % 11;

  return rest < 2 ? 0 : 11 - rest;
};

const cnpjOf = (base12) => {
  const digits = [...base12].map(Number);
  const first = checkDigit(digits);

  return `${base12}${first}${checkDigit([...digits, first])}`;
};

// O fornecedor desta execução (raiz nova, fora da do TEST_PIX_KEY) e uma filial dele.
const ROOT = `${7 + Math.floor(Math.random() * 2)}${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`;
const ISSUER = cnpjOf(`${ROOT}0001`);
const BRANCH = cnpjOf(`${ROOT}0002`);

let userCookie;
let adminCookie;
let userId;
let adminId;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json ?? {};

const fileRow = (envelopeId, columns) =>
  db(`select ${columns} from "RevalleInvoiceFile" where "envelopeId" = '${envelopeId}' and kind = 'NF'`);
const storedKey = (columns) => db(`select ${columns} from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);
const storedCount = () => storedKey('count(*)');
const checkedAudits = (envelopeId) =>
  db(
    `select count(*) from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_INVOICE_PIX_HOLDER_CHECKED'`,
  );

const getState = async (cookie, envelopeId) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.get', { envelopeId });

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const isReading = (state) =>
  state.suggestionStatus === 'PENDING' || state.documents.some((doc) => doc.suggestionStatus === 'PENDING');

const noteOf = (state) => state.documents.find((doc) => doc.kind === 'NF');

const classifyAndSettle = async (envelopeId) => {
  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId });

  assert.equal(classified.status, 200, classified.text);

  const deadline = performance.now() + 40_000;
  let state = await getState(userCookie, envelopeId);

  while (isReading(state) && performance.now() < deadline) {
    await sleep(400);
    state = await getState(userCookie, envelopeId);
  }

  assert.ok(!isReading(state), 'a leitura não terminou');

  return state;
};

// Rascunho de uma NF do fornecedor ISSUER, com a conta, o centro e a forma dada (null = sem a forma).
const newDraft = async (label, payment) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `v65-pix-${label}-${RUN}@revalle.com.br` }],
      pdf: invoicePdfFile({ variant: `nf-v65-${label}`, accessKey: makeAccessKey({ cnpj: ISSUER }) }),
      title: `[TESTE NF] titular pix ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const state = await classifyAndSettle(created.id);
  const note = noteOf(state);

  assert.ok(note, 'sem nota');

  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: created.id, payment });

  assert.equal(chosen.status, 200, chosen.text);

  return { id: created.id, itemId: note.envelopeItemId };
};

const setPayment = (cookie, doc, input) =>
  trpcAs(cookie, 'mutation', 'revalle.invoice.setPayment', {
    envelopeId: doc.id,
    envelopeItemId: doc.itemId,
    ...input,
  });

const paymentOf = async (cookie, doc) => noteOf(await getState(cookie, doc.id)).payment;

const sendFromScreen = (envelopeId) =>
  trpcAs(
    userCookie,
    'mutation',
    'envelope.distribute',
    { envelopeId },
    { 'x-team-id': db(`select "teamId" from "Envelope" where id = '${envelopeId}'`) },
  );

const approve = (doc, pixHolderChecked) =>
  trpcAs(adminCookie, 'mutation', 'revalle.finance.approve', { envelopeId: doc.id, pixHolderChecked });

const financeCard = async (doc) => {
  const res = await trpcAs(adminCookie, 'query', 'revalle.finance.get', { envelopeId: doc.id });

  assert.equal(res.status, 200, res.text);

  return data(res);
};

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
  adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  userId = Number(db(`select id from "User" where email = '${user.email}'`));

  const marked = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: adminId,
    member: true,
  });

  assert.equal(marked.status, 200, marked.text);
  db(`delete from "RevalleFinanceMember" where "userId" = ${userId}`);
  await ensureInvoiceAccounts(adminCookie);
  db('delete from "RateLimit"');
});

let firstNote;

sessionTest('no rascunho, o alerta do titular segue o CNPJ da nota e não barra o envio', async () => {
  assert.notEqual(ROOT, '11222333');

  const doc = await newDraft('outro-cnpj', { method: 'PIX', pixKey: TEST_PIX_KEY });
  let payment = await paymentOf(userCookie, doc);

  assert.equal(payment.supplierCnpj, ISSUER);
  assert.equal(payment.pixHolder?.code, 'OTHER_CNPJ');
  assert.equal(payment.pixHolder?.level, 'STRONG');
  assert.equal(payment.pixHolder?.requiresCheck, true);
  assert.equal(payment.supplierPixKey, null, 'sem chave guardada ainda');

  assert.equal((await setPayment(userCookie, doc, { method: 'PIX', pixKey: PERSON_KEY })).status, 200);
  payment = await paymentOf(userCookie, doc);
  assert.equal(payment.pixHolder?.code, 'PERSON_KEY');
  assert.equal(payment.pixHolder?.level, 'STRONG');

  assert.equal((await setPayment(userCookie, doc, { method: 'PIX', pixKey: `pix-${RUN}@revalle.com.br` })).status, 200);
  payment = await paymentOf(userCookie, doc);
  assert.equal(payment.pixHolder?.code, 'UNVERIFIABLE');
  assert.equal(payment.pixHolder?.requiresCheck, false);

  assert.equal((await setPayment(userCookie, doc, { method: 'PIX', pixKey: BRANCH })).status, 200);
  payment = await paymentOf(userCookie, doc);
  assert.equal(payment.pixHolder?.code, 'SAME_ROOT');
  assert.equal(payment.pixHolder?.level, 'LIGHT');
  assert.equal(payment.pixHolder?.requiresCheck, false);

  assert.equal((await setPayment(userCookie, doc, { method: 'PIX', pixKey: TEST_PIX_KEY })).status, 200);

  const sent = await sendFromScreen(doc.id);

  assert.equal(sent.status, 200, sent.text);
  assert.equal(storedCount(), '0', 'o envio não guarda a chave do fornecedor');

  firstNote = doc;
});

sessionTest(
  'alerta forte: aprovar exige a conferência; aprovada, ela vai ao histórico e a chave fica guardada',
  async () => {
    assert.ok(firstNote, 'depende do teste anterior');

    const card = await financeCard(firstNote);

    assert.equal(card.pixHolder?.code, 'OTHER_CNPJ');
    assert.equal(card.pixHolder?.requiresCheck, true);
    assert.equal(card.pixHolder?.keyLabel, OTHER_CNPJ_FULL);
    assert.equal(card.supplierKey, null);

    const refused = await approve(firstNote, false);

    assert.equal(refused.status, 400, refused.text);
    assert.equal(errorOf(refused).data?.code, 'PIX_HOLDER_CHECK_REQUIRED', refused.text);
    assert.equal(fileRow(firstNote.id, `("pixHolderCheckedAt" is null)::text`), 'true');
    assert.equal(checkedAudits(firstNote.id), '0');
    assert.equal(storedCount(), '0');

    const approved = await approve(firstNote, true);

    assert.equal(approved.status, 200, approved.text);
    assert.equal(
      fileRow(
        firstNote.id,
        `"pixHolderCheckedKey" || '|' || "pixHolderCheckedById" || '|' || ("pixHolderCheckedAt" is not null)`,
      ),
      `${TEST_PIX_KEY}|${adminId}|true`,
    );
    assert.equal(checkedAudits(firstNote.id), '1');
    assert.equal(
      db(
        `select data->>'code' from "DocumentAuditLog" where "envelopeId" = '${firstNote.id}' and type = 'REVALLE_INVOICE_PIX_HOLDER_CHECKED'`,
      ),
      'OTHER_CNPJ',
    );
    assert.equal(
      storedKey(`"pixKey" || '|' || "pixKeyType" || '|' || "sourceEnvelopeId" || '|' || "approvedById"`),
      `${TEST_PIX_KEY}|CNPJ|${firstNote.id}|${adminId}`,
    );

    const after = await financeCard(firstNote);

    assert.ok(after.pixHolder?.checkedByName, 'quem conferiu');
    assert.equal(after.supplierKey?.isFromThisNote, true);
    assert.equal(after.supplierKey?.differs, false);
  },
);

sessionTest(
  'rascunho novo do fornecedor: usar a chave aprovada (mascarada para quem envia) ou digitar outra',
  async () => {
    assert.equal(storedCount(), '1', 'depende do teste anterior');

    const doc = await newDraft('guardada', null);
    const offered = await paymentOf(userCookie, doc);

    assert.equal(offered?.supplierPixKey?.hint, 'CNPJ ••••0181');
    assert.ok(offered?.supplierPixKey?.approvedAt);

    const used = await setPayment(userCookie, doc, { method: 'PIX', useSupplierPixKey: true });

    assert.equal(used.status, 200, used.text);
    assert.equal(fileRow(doc.id, `"pixKey" || '|' || "pixKeyFromSupplier"`), `${TEST_PIX_KEY}|true`);

    const forSender = await paymentOf(userCookie, doc);

    assert.equal(forSender.pixKeyFromSupplier, true);
    assert.equal(forSender.pixKey, OTHER_CNPJ_MASKED, 'quem envia não vê a chave guardada inteira');
    assert.equal(forSender.pixHolder?.code, 'OTHER_CNPJ');
    assert.equal(JSON.stringify(used.body).includes(TEST_PIX_KEY), false, 'a resposta não traz a chave inteira');

    const forAdmin = await paymentOf(adminCookie, doc);

    assert.equal(forAdmin.pixKey, TEST_PIX_KEY, 'o admin vê a chave inteira');

    // "Digitar outra chave": a da filial (alerta leve). A cópia do fornecedor se desfaz.
    assert.equal((await setPayment(userCookie, doc, { method: 'PIX', pixKey: BRANCH })).status, 200);
    assert.equal(fileRow(doc.id, `"pixKeyFromSupplier"::text`), 'false');

    const sent = await sendFromScreen(doc.id);

    assert.equal(sent.status, 200, sent.text);

    const card = await financeCard(doc);

    assert.equal(card.pixHolder?.code, 'SAME_ROOT');
    assert.equal(card.pixHolder?.requiresCheck, false);
    assert.equal(card.supplierKey?.differs, true, '"chave diferente da última aprovada"');
    assert.equal(card.supplierKey?.isFromThisNote, false);

    const approved = await approve(doc, false);

    assert.equal(approved.status, 200, approved.text);
    assert.equal(checkedAudits(doc.id), '0', 'alerta leve não grava conferência');
    assert.equal(storedKey(`"pixKey" || '|' || "sourceEnvelopeId"`), `${BRANCH}|${doc.id}`);
  },
);

sessionTest('sem chave guardada, "usar a chave aprovada" é recusado', async () => {
  db(`delete from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);

  const doc = await newDraft('sem-guardada', null);
  const refused = await setPayment(userCookie, doc, { method: 'PIX', useSupplierPixKey: true });

  assert.equal(refused.status, 400, refused.text);
  assert.equal(fileRow(doc.id, `coalesce("pixKey", '-')`), '-');
});

sessionTest('o admin lista e apaga as chaves guardadas; quem não é admin leva 403', async () => {
  db(
    `insert into "RevalleSupplierPixKey" (id, "supplierCnpj", "pixKey", "pixKeyType", "approvedAt", "updatedAt") values ('v65-${RUN}', '${ISSUER}', '${TEST_PIX_KEY}', 'CNPJ', now(), now())`,
  );

  const denied = await trpcAs(userCookie, 'query', 'revalle.finance.adminSupplierPixKeys', undefined);

  assert.equal(denied.status, 403, denied.text);

  const listed = await trpcAs(adminCookie, 'query', 'revalle.finance.adminSupplierPixKeys', undefined);

  assert.equal(listed.status, 200, listed.text);

  const row = data(listed).keys.find((key) => key.supplierCnpj === ISSUER);

  assert.equal(row?.pixKey, OTHER_CNPJ_FULL);

  const deniedDelete = await trpcAs(userCookie, 'mutation', 'revalle.finance.adminDeleteSupplierPixKey', {
    id: row.id,
  });

  assert.equal(deniedDelete.status, 403, deniedDelete.text);
  assert.equal(storedCount(), '1');

  const deleted = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminDeleteSupplierPixKey', { id: row.id });

  assert.equal(deleted.status, 200, deleted.text);
  assert.equal(data(deleted).deleted, true);
  assert.equal(storedCount(), '0');

  const again = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminDeleteSupplierPixKey', { id: row.id });

  assert.equal(data(again)?.deleted, false);
});

sessionTest('Novidades: selo "Novo" e aviso por pessoa', async () => {
  db(`delete from "RevalleReleaseSeen" where "userId" = ${userId}`);

  const status = async () => {
    const res = await trpcAs(userCookie, 'query', 'revalle.releaseNotes.status', undefined);

    assert.equal(res.status, 200, res.text);

    return data(res);
  };

  const fresh = await status();

  assert.match(fresh.latestVersion, /^v\.\d+$/);
  assert.equal(fresh.isNew, true);
  assert.equal(fresh.showBanner, true);

  const dismissed = await trpcAs(userCookie, 'mutation', 'revalle.releaseNotes.dismissBanner', undefined);

  assert.equal(dismissed.status, 200, dismissed.text);
  assert.equal(data(dismissed).isNew, true, 'fechar o aviso não tira o selo');
  assert.equal(data(dismissed).showBanner, false);

  const seen = await trpcAs(userCookie, 'mutation', 'revalle.releaseNotes.markSeen', undefined);

  assert.equal(seen.status, 200, seen.text);
  assert.deepEqual([data(seen).isNew, data(seen).showBanner], [false, false]);
  assert.deepEqual([(await status()).isNew, (await status()).showBanner], [false, false]);

  // A versão anterior vista: selo e aviso de novo (a próxima atualização).
  db(
    `update "RevalleReleaseSeen" set "seenVersion" = 'v.64', "bannerDismissedVersion" = 'v.64' where "userId" = ${userId}`,
  );

  const updated = await status();

  assert.deepEqual([updated.isNew, updated.showBanner], [true, true]);

  // As outras suítes seguem sem o aviso no topo.
  assert.equal((await trpcAs(userCookie, 'mutation', 'revalle.releaseNotes.markSeen', undefined)).status, 200);
});

const paymentAudits = (envelopeId) =>
  db(
    `select count(*) from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_INVOICE_PAYMENT_CHANGED'`,
  );

sessionTest('v.66: trocar a chave da nota já aprovada por uma de outro titular exige a conferência', async () => {
  db(`delete from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);

  // Nota com a chave da filial (aviso leve), aprovada sem a marca: a chave do fornecedor fica guardada.
  const doc = await newDraft('troca', { method: 'PIX', pixKey: BRANCH });

  assert.equal((await sendFromScreen(doc.id)).status, 200);
  assert.equal((await approve(doc, false)).status, 200);

  const storedBefore = storedKey(`"pixKey" || '|' || "sourceEnvelopeId" || '|' || "updatedAt"`);

  assert.ok(storedBefore.startsWith(`${BRANCH}|${doc.id}|`), storedBefore);

  const row = () => fileRow(doc.id, `"pixKey" || '|' || coalesce("pixHolderCheckedKey", '-')`);

  for (const input of [
    { pixKey: TEST_PIX_KEY },
    { pixKey: PERSON_KEY },
    { pixKey: TEST_PIX_KEY, pixHolderChecked: false },
  ]) {
    const refused = await setPayment(adminCookie, doc, { method: 'PIX', ...input });

    assert.equal(refused.status, 400, refused.text);
    assert.equal(errorOf(refused).data?.code, 'PIX_HOLDER_CHECK_REQUIRED', refused.text);
    assert.match(errorOf(refused).message ?? '', /Conferi o titular da chave PIX/);
    assert.equal(row(), `${BRANCH}|-`, 'a linha não muda');
  }

  assert.equal(checkedAudits(doc.id), '0');
  assert.equal(paymentAudits(doc.id), '0');

  const toOtherCnpj = await setPayment(adminCookie, doc, {
    method: 'PIX',
    pixKey: TEST_PIX_KEY,
    pixHolderChecked: true,
  });

  assert.equal(toOtherCnpj.status, 200, toOtherCnpj.text);
  assert.equal(row(), `${TEST_PIX_KEY}|${TEST_PIX_KEY}`);
  assert.equal(fileRow(doc.id, `"pixHolderCheckedById"::text`), String(adminId));
  assert.equal(checkedAudits(doc.id), '1');
  assert.equal(paymentAudits(doc.id), '1');

  const toPerson = await setPayment(adminCookie, doc, { method: 'PIX', pixKey: PERSON_KEY, pixHolderChecked: true });

  assert.equal(toPerson.status, 200, toPerson.text);
  assert.equal(row(), `${PERSON_KEY}|${PERSON_KEY}`);
  assert.equal(checkedAudits(doc.id), '2');
  assert.equal(
    db(
      `select data->>'code' from "DocumentAuditLog" where "envelopeId" = '${doc.id}' and type = 'REVALLE_INVOICE_PIX_HOLDER_CHECKED' order by "createdAt" desc limit 1`,
    ),
    'PERSON_KEY',
  );

  // Filial e e-mail: sem exigência (e sem conferência nova).
  for (const pixKey of [BRANCH, `pix-troca-${RUN}@revalle.com.br`]) {
    const free = await setPayment(adminCookie, doc, { method: 'PIX', pixKey });

    assert.equal(free.status, 200, free.text);
  }

  assert.equal(checkedAudits(doc.id), '2');
  assert.equal(paymentAudits(doc.id), '4');

  // A troca nunca guarda a chave do fornecedor (só a aprovação).
  assert.equal(storedKey(`"pixKey" || '|' || "sourceEnvelopeId" || '|' || "updatedAt"`), storedBefore);

  // "Usar a chave PIX já aprovada" depois do envio: recusado com o motivo (antes era ignorado).
  const useSaved = await setPayment(adminCookie, doc, { method: 'PIX', useSupplierPixKey: true });

  assert.equal(useSaved.status, 400, useSaved.text);
  assert.match(errorOf(useSaved).message ?? '', /digite a chave/);
  assert.equal(paymentAudits(doc.id), '4');
});

sessionTest('v.66: na nota ainda não aprovada a troca é livre e a aprovação pede a conferência', async () => {
  const doc = await newDraft('troca-pendente', { method: 'PIX', pixKey: BRANCH });

  assert.equal((await sendFromScreen(doc.id)).status, 200);

  const changed = await setPayment(adminCookie, doc, { method: 'PIX', pixKey: TEST_PIX_KEY });

  assert.equal(changed.status, 200, changed.text);
  assert.equal(fileRow(doc.id, `"pixKey" || '|' || coalesce("pixHolderCheckedKey", '-')`), `${TEST_PIX_KEY}|-`);
  assert.equal(checkedAudits(doc.id), '0');

  const refused = await approve(doc, false);

  assert.equal(refused.status, 400, refused.text);
  assert.equal(errorOf(refused).data?.code, 'PIX_HOLDER_CHECK_REQUIRED');
  assert.equal((await approve(doc, true)).status, 200);
  assert.equal(checkedAudits(doc.id), '1');
  db(`delete from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);
});

sessionTest('no navegador: envio com a chave aprovada, aprovação com a conferência, admin e Novidades', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('imagem do Playwright ausente no Docker');

    return;
  }

  // v.66: nota aprovada com a chave da filial, para o editor da forma de pagamento (antes de gravar a chave guardada,
  // porque a aprovação troca a do fornecedor).
  const approved = await newDraft('tela-troca', { method: 'PIX', pixKey: BRANCH });

  assert.equal((await sendFromScreen(approved.id)).status, 200);
  assert.equal((await approve(approved, false)).status, 200);
  db(`delete from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);
  db(
    `insert into "RevalleSupplierPixKey" (id, "supplierCnpj", "pixKey", "pixKeyType", "approvedAt", "updatedAt") values ('v65-tela-${RUN}', '${ISSUER}', '${TEST_PIX_KEY}', 'CNPJ', now(), now())`,
  );

  const draft = await newDraft('tela', null);
  const strong = await newDraft('tela-forte', { method: 'PIX', pixKey: TEST_PIX_KEY });

  assert.equal((await sendFromScreen(strong.id)).status, 200);

  db(`delete from "RevalleReleaseSeen" where "userId" = ${userId}`);

  const teamUrl = db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${draft.id}'`);
  const browser = await runBrowserScript({
    script: 'invoice-pix-holder.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl,
      ownerCookie: userCookie,
      financeCookie: adminCookie,
      draftId: draft.id,
      strongId: strong.id,
      approvedId: approved.id,
      issuer: ISSUER,
    },
    shotDir: process.env.REVSIGN_V65_SHOTS,
    timeout: 300_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
  assert.equal(checkedAudits(strong.id), '1', 'a aprovação pela tela gravou a conferência');
  assert.equal(
    fileRow(approved.id, `"pixKey" || '|' || coalesce("pixHolderCheckedKey", '-')`),
    `${TEST_PIX_KEY}|${TEST_PIX_KEY}`,
    'a troca pelo editor gravou a chave e a conferência',
  );
  assert.equal(checkedAudits(approved.id), '1');
  assert.equal(
    db(`select status from "Envelope" where id = '${draft.id}'`),
    'DRAFT',
    'o navegador não envia o rascunho',
  );
  assert.notEqual(
    db(`select coalesce((select "seenVersion" from "RevalleReleaseSeen" where "userId" = ${userId}), '-')`),
    '-',
    'abrir Novidades pela tela grava a versão vista',
  );
  db(`delete from "RevalleSupplierPixKey" where "supplierCnpj" = '${ISSUER}'`);
});
