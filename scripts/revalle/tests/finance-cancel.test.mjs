// v.41: o Financeiro cancela a nota (`revalle.finance.cancel`), com motivo, sem apagar nada, antes ou depois da
// aprovação. Confere:
//   - nota aguardando o Financeiro: o envelope vira CANCELLED, a nota sai da fila (`financeiro=pendentes`) e do contador
//     do menu e entra em `financeiro=canceladas`; quem ainda não assinou não assina nem conclui mais (o link falha); o
//     dono ainda baixa o PDF; o histórico tem o evento com o motivo; nenhum e-mail para quem assina (v.50: quem enviou
//     recebe um, ver invoice-description-cancel-email.test.mjs); a linha da lista traz `cancelled`;
//   - nota aprovada e concluída (selada): o envelope continua COMPLETED, `cancelledAfterApproval` = true, o /verificar
//     mostra a prova com a marca de cancelada; o segundo cancelamento é 400 "já foi cancelada"; dois cancelamentos ao
//     mesmo tempo gravam (e registram) uma vez só;
//   - motivo curto = 400; rascunho = 400 "Só dá para cancelar nota enviada."; a versão substituída = 400 (cancele a atual);
//   - quem não é do Financeiro (o dono, a Contabilidade, um terceiro) = 403; sem sessão = 401; o Financeiro de outra
//     unidade = 404 (como o escopo faz nas outras ações); nada muda;
//   - a nota selada (aprovada e concluída) e depois cancelada: o reenvio do mesmo PDF não é marcado como possível
//     duplicada (antes do cancelamento, é);
//   - a planilha traz `cancelada_em`, `cancelada_por` e `motivo_cancelamento` por último.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, dono do REVSIGN_API_TOKEN, fora dos perfis), REVSIGN_ADMIN_* (rsadmin, ADMIN,
// marcado como Financeiro) e quatro contas novas a cada execução: a Contabilidade, um membro só do Financeiro, um membro
// do Financeiro só de outra unidade e um terceiro sem perfil. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

import './account-autologin.mjs'; // conta obrigatória (16/11/2026): entra na conta de quem assina pelo e-mail da empresa
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  computeEmailCode,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  ensureInvoiceAccounts,
  fetchIdempotent,
  hasPlaywrightImage,
  mailIdsTo,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpc,
  trpcAs,
} from './helpers.mjs';

// Para antes de criar qualquer NF se o app puder chamar o Gemini de verdade (pago). Ver helpers.mjs.
assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Cancel-${RUN}-Senha!9`;
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };

const REASON = 'Nota de teste enviada por engano pelo remetente.';
const ALREADY_CANCELLED = 'Essa nota já foi cancelada.';
const SUPERSEDED = 'Essa nota foi substituída por uma nova versão; cancele a versão atual.';
const NOT_SENT = 'Só dá para cancelar nota enviada.';
const REASON_MESSAGE = 'Escreva o motivo (de 10 a 500 caracteres).';
const CANCEL_COLUMNS = ['cancelada_em', 'cancelada_por', 'motivo_cancelamento'];

const tmp = mkdtempSync(path.join(tmpdir(), 'revsign-financeiro-cancelar-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let userCookie;
let adminCookie;
let adminId;
let accountant;
let financeOnly;
let otherUnitFinance;
let outsider;

const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json ?? {};

const cancel = (envelopeId, { reason = REASON, cookie = adminCookie } = {}) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.cancel', { envelopeId, reason });
const approve = (envelopeId, cookie = adminCookie) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.approve', { envelopeId });

const status = (envelopeId) => db(`select status from "Envelope" where id = '${envelopeId}'`);
const invoiceRow = (envelopeId, columns) =>
  db(`select ${columns} from "RevalleInvoiceClassification" where "envelopeId" = '${envelopeId}'`);
const financeStatus = (envelopeId) => invoiceRow(envelopeId, `coalesce("financeStatus"::text, '-')`);
const CANCEL_MARK = `coalesce("cancelledById"::text, '-') || '|' || coalesce("cancelledByName", '-') || '|' || coalesce("cancelReason", '-') || '|' || ("cancelledAt" is not null) || '|' || "cancelledAfterApproval"`;
const auditCount = (envelopeId, type) =>
  Number(db(`select count(*) from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = '${type}'`));
const cancelAudit = (envelopeId) =>
  db(
    `select coalesce("userId"::text, '-') || '|' || coalesce(email, '-') || '|' || (data->>'reason') || '|' || (data->>'afterApproval') from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_INVOICE_CANCELLED'`,
  );

// O nome congelado no cancelamento: o nome da conta (o cadastro pode trocá-lo pelo do RH) ou, sem nome, o e-mail.
const displayName = (userId) => db(`select coalesce(nullif(trim(name), ''), email) from "User" where id = ${userId}`);

const refused = (res, message, label = message) => {
  assert.equal(res.status, 400, `${label}: ${res.text}`);
  assert.ok(errorOf(res).message?.includes(message), `${label}: ${res.text}`);
};

const waitStatus = async (envelopeId, wanted, attempts = 45) => {
  for (let i = 0; i < attempts && status(envelopeId) !== wanted; i += 1) {
    await sleep(2000);
  }

  return status(envelopeId);
};

// ---------- Chave e DANFE únicos (a duplicada é procurada pela chave e pelo arquivo) ----------

const digitsOf = (text) => [...text].map(Number);

const cnpjCheck = (digits) => {
  let weight = digits.length - 7;
  let sum = 0;

  for (const digit of digits) {
    sum += digit * weight;
    weight = weight === 2 ? 9 : weight - 1;
  }

  const rest = sum % 11;

  return rest < 2 ? 0 : 11 - rest;
};

const randomDigits = (length) =>
  Array.from({ length }, () => Math.floor(Math.random() * 10))
    .join('')
    .replace(/^0/, '7');

// UF 29, mês 2410, CNPJ novo (dígitos certos), modelo 55: uma chave que ninguém mais usou, com o dígito verificador certo.
const makeKey = () => {
  const base = `${randomDigits(8)}0001`;
  const first = digitsOf(base);
  const cnpj = `${base}${cnpjCheck(first)}${cnpjCheck([...first, cnpjCheck(first)])}`;
  const first43 = `292410${cnpj}55001${randomDigits(9)}1${randomDigits(8)}`;
  let sum = 0;
  let weight = 2;

  for (let index = 42; index >= 0; index -= 1) {
    sum += Number(first43[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }

  const rest = sum % 11;

  return `${first43}${rest < 2 ? 0 : 11 - rest}`;
};

assert.equal(makeKey().length, 44);

// DANFE fictício com uma chave nova; `variant` deixa o arquivo único (o mesmo `variant` = o mesmo arquivo).
const danfe = async (variant, key = makeKey()) => {
  const file = path.join(tmp, `danfe-${variant}.pdf`);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 800;

  for (const line of [
    'DANFE - Documento Auxiliar da Nota Fiscal Eletrônica',
    'Nº 000.012.345   Série 001',
    'Chave de Acesso',
    key.replace(/(\d{4})(?=\d)/g, '$1 '),
    'Natureza da Operação: Venda de mercadoria adquirida de terceiros',
    'Emitente: Distribuidora Fictícia de Ferragens Ltda   CNPJ 12.345.678/0001-95',
    `Referência do teste: financeiro cancelar ${variant} ${RUN}`,
    'Valor Total da Nota: R$ 150,00',
  ]) {
    page.drawText(line, { x: 40, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 16;
  }

  // Data fixa: o mesmo `variant` gera exatamente os mesmos bytes (o reenvio do mesmo PDF).
  doc.setCreationDate(new Date('2026-12-12T12:00:00.000Z'));
  doc.setModificationDate(new Date('2026-12-12T12:00:00.000Z'));
  writeFileSync(file, Buffer.from(await doc.save()));

  return file;
};

// Lê uma versão do banco: destinatários (com token), campos e o primeiro arquivo.
const loadVersion = (envelopeId, title) => {
  const secondaryId = db(`select "secondaryId" from "Envelope" where id = '${envelopeId}'`);
  const recipients = db(
    `select id || '|' || token || '|' || email from "Recipient" where "envelopeId" = '${envelopeId}' order by email`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, token, email] = line.split('|');

      return { id: Number(id), token, email };
    });
  const fields = db(
    `select id || '|' || "recipientId" || '|' || type from "Field" where "envelopeId" = '${envelopeId}' order by id`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, recipientId, type] = line.split('|');

      return { id: Number(id), recipientId: Number(recipientId), type };
    });
  const itemId = db(`select id from "EnvelopeItem" where "envelopeId" = '${envelopeId}' order by "order" limit 1`);

  return {
    id: envelopeId,
    title,
    documentId: Number.parseInt(secondaryId.split('_')[1], 10),
    recipients,
    fields,
    itemId,
  };
};

// NF com a conta 2.1.03 e o centro 101, do usuário comum (dono). `send: false` deixa o rascunho. `pdf` reaproveita um
// arquivo (o reenvio do mesmo PDF).
const newInvoice = async (label, { send = true, pdf } = {}) => {
  const email = `v41-cancel-${label}-${RUN}@revalle.com.br`;
  const title = `[TESTE NF] cancelar ${label} ${RUN}`;
  const file = pdf ?? (await danfe(label));
  const created = await retryCreateOnStaleSocket(() => createEnvelope({ recipients: [{ email }], pdf: file, title }));

  assert.equal(created.status, 200, created.text);

  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: created.id });

  assert.equal(chosen.status, 200, chosen.text);

  if (send) {
    assert.equal((await distribute(created.id)).length, 1);
    assert.equal(financeStatus(created.id), 'PENDING_APPROVAL');
  }

  return { ...loadVersion(created.id, title), pdf: file };
};

const gate = async (token) => {
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);
  db('delete from "RateLimit"');
  await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });
  await trpc('revalle.gate.verifyIdentity', { token, ...MARIA });
  await trpc('revalle.gate.confirmIdentity', { token, isMe: true });
};

const signingPage = (token) => fetchIdempotent(`${BASE_URL}/sign/${token}`, {}, async (res) => res.text());

const signField = (doc, recipient) => {
  const field = doc.fields.find((f) => f.recipientId === recipient.id && f.type === 'SIGNATURE');

  return trpc('envelope.field.sign', {
    token: recipient.token,
    fieldId: field.id,
    fieldValue: { type: 'SIGNATURE', value: 'Teste Digitado' },
  });
};

const complete = (doc, recipient) =>
  trpc('recipient.completeDocumentWithToken', {
    token: recipient.token,
    documentId: doc.documentId,
    accessAuthOptions: {
      type: 'TWO_FACTOR_AUTH',
      method: 'email',
      token: computeEmailCode({ email: recipient.email, envelopeId: doc.id }),
    },
  });

// Portão, página aberta, assinatura e conclusão (como em finance-correct.test.mjs).
const sign = async (doc, index) => {
  const recipient = doc.recipients[index];

  await gate(recipient.token);
  await signingPage(recipient.token);

  const signed = await signField(doc, recipient);

  assert.equal(signed.status, 200, signed.text);

  const completion = await complete(doc, recipient);

  assert.ok(completion.ok, completion.text);
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);
};

const findRows = async (cookie, filters = {}) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', { perPage: 100, from: today(), ...filters });

  assert.equal(res.status, 200, res.text);

  return data(res).data;
};

const pendingFinance = async (cookie) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.pendingCounts');

  assert.equal(res.status, 200, res.text);

  return data(res).finance;
};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());

const csv = (cookie, query = '') =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?de=${today()}${query}`,
    { headers: { Cookie: cookie }, redirect: 'manual' },
    async (res) => ({
      status: res.status,
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()),
    }),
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
  adminId = Number(db(`select id from "User" where email = '${admin.email}'`));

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

  const account = (label) =>
    createConfirmedAccount({
      email: `v41-cancel-${label}-${RUN}@revalle.com.br`,
      name: `Cancelar Teste ${label}`,
      password: PASSWORD,
    });

  accountant = await account('contabilidade');
  financeOnly = await account('financeiro');
  otherUnitFinance = await account('outra-unidade');
  outsider = await account('terceiro');

  const added = await trpcAs(adminCookie, 'mutation', 'revalle.accounting.adminSetMember', {
    userId: accountant.id,
    isMember: true,
  });

  assert.equal(added.status, 200, added.text);

  for (const member of [financeOnly, otherUnitFinance]) {
    const addedFinance = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
      userId: member.id,
      member: true,
    });

    assert.equal(addedFinance.status, 200, addedFinance.text);
  }
});

after(() => {
  if (accountant) {
    db(`delete from "RevalleAccountingMember" where "userId" = ${accountant.id}`);
  }

  for (const member of [financeOnly, otherUnitFinance]) {
    if (member) {
      db(`delete from "RevalleFinanceMember" where "userId" = ${member.id}`);
      db(`delete from "RevalleUnitScope" where "userId" = ${member.id}`);
    }
  }
});

sessionTest(
  'aguardando o Financeiro: cancelada sai da fila e do contador, o link para de assinar, o PDF e o histórico ficam',
  async () => {
    const doc = await newInvoice('pendente');
    const [recipient] = doc.recipients;

    // A pessoa já passou pelo portão: o que a impede de assinar depois é o cancelamento.
    await gate(recipient.token);

    assert.ok(
      (await findRows(financeOnly.cookie, { finance: 'pendentes' })).some((row) => row.id === doc.id),
      'a nota não estava na fila do Financeiro',
    );

    const before = await pendingFinance(financeOnly.cookie);
    const seenMails = await mailIdsTo(recipient.email);
    const res = await cancel(doc.id, { cookie: financeOnly.cookie, reason: `   ${REASON}   ` });

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(data(res), { cancelled: true });

    assert.equal(status(doc.id), 'CANCELLED');
    assert.ok(db(`select "completedAt" is not null from "Envelope" where id = '${doc.id}'`) === 't');
    assert.equal(financeStatus(doc.id), 'CANCELLED');
    assert.equal(
      invoiceRow(doc.id, CANCEL_MARK),
      `${financeOnly.id}|${displayName(financeOnly.id)}|${REASON}|true|false`,
      'quem, o motivo (sem os espaços), quando e "não estava aprovada"',
    );
    assert.equal(db(`select "deletedAt" is null from "Envelope" where id = '${doc.id}'`), 't', 'a nota foi apagada');

    // Fila, filtro e contador.
    assert.ok(
      !(await findRows(financeOnly.cookie, { finance: 'pendentes' })).some((row) => row.id === doc.id),
      'a nota cancelada continua na fila',
    );
    assert.equal(await pendingFinance(financeOnly.cookie), before - 1, 'o contador do menu não baixou');

    const [row] = (await findRows(financeOnly.cookie, { finance: 'canceladas' })).filter((item) => item.id === doc.id);

    assert.ok(row, 'a nota não está no filtro "canceladas"');
    assert.equal(row.status, 'CANCELLED');
    assert.equal(row.financeStatus, 'CANCELLED');
    assert.equal(row.cancelled?.byName, displayName(financeOnly.id));
    assert.equal(row.cancelled?.reason, REASON);
    assert.equal(row.cancelled?.afterApproval, false);
    assert.ok(row.cancelled?.at, JSON.stringify(row.cancelled));

    // Quem ainda não assinou não assina nem conclui mais.
    const signed = await signField(doc, recipient);

    assert.ok(!signed.ok, `assinar a nota cancelada passou: ${signed.text}`);

    const completion = await complete(doc, recipient);

    assert.ok(!completion.ok, `concluir a nota cancelada passou: ${completion.text}`);
    assert.equal(status(doc.id), 'CANCELLED');
    assert.equal(db(`select "signingStatus" from "Recipient" where id = ${recipient.id}`), 'NOT_SIGNED');

    // O dono ainda baixa o PDF; a página da nota abre para o Financeiro.
    const pdf = await fetchIdempotent(
      `${BASE_URL}/notas-fiscais/${doc.id}/pdf/${doc.itemId}?download=1`,
      { headers: { Cookie: userCookie } },
      async (r) => ({ status: r.status, type: r.headers.get('content-type') }),
    );

    assert.equal(pdf.status, 200, 'o dono não baixa o PDF da nota cancelada');
    assert.equal(pdf.type, 'application/pdf');

    const page = await fetchIdempotent(
      `${BASE_URL}/notas-fiscais/${doc.id}`,
      { headers: { Cookie: financeOnly.cookie } },
      async (r) => r.status,
    );

    assert.equal(page, 200);

    // O cartão do Financeiro e o estado da nota aceitam a situação nova (o zod da saída).
    assert.equal(
      (await trpcAs(financeOnly.cookie, 'query', 'revalle.finance.get', { envelopeId: doc.id })).status,
      200,
    );
    assert.equal((await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: doc.id })).status, 200);

    // O histórico tem o evento, com o motivo e quem cancelou.
    assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_CANCELLED'), 1);
    assert.equal(cancelAudit(doc.id), `${financeOnly.id}|${financeOnly.email}|${REASON}|false`);
    assert.equal(auditCount(doc.id, 'DOCUMENT_CANCELLED'), 0, 'usou o cancelamento do upstream (e-mails, webhook)');

    // Nenhum e-mail para quem assina.
    await sleep(3000);

    const newMails = [...(await mailIdsTo(recipient.email))].filter((id) => !seenMails.has(id));

    assert.deepEqual(newMails, [], 'o cancelamento mandou e-mail');

    // Aprovar a nota cancelada (com a página aberta) diz que ela foi cancelada.
    refused(await approve(doc.id), ALREADY_CANCELLED, 'aprovar a cancelada');

    // Nem o dono escolhe conta ou centro na nota cancelada.
    refused(
      await trpcAs(userCookie, 'mutation', 'revalle.invoice.setChoice', {
        envelopeId: doc.id,
        choice: { code: '3.1.01' },
      }),
      ALREADY_CANCELLED,
      'trocar a conta da cancelada',
    );
    refused(
      await trpcAs(userCookie, 'mutation', 'revalle.invoice.setCostCenter', { envelopeId: doc.id, code: '201' }),
      ALREADY_CANCELLED,
      'trocar o centro da cancelada',
    );
  },
);

sessionTest(
  'aprovada e concluída: continua COMPLETED, marcada "depois de aprovada"; o /verificar diz que foi cancelada; cancelar de novo = 400',
  async () => {
    const doc = await newInvoice('aprovada');

    assert.equal((await approve(doc.id)).status, 200);
    assert.equal(financeStatus(doc.id), 'APPROVED');

    await sign(doc, 0);
    assert.equal(await waitStatus(doc.id, 'COMPLETED'), 'COMPLETED');

    // Dois cancelamentos ao mesmo tempo: um vence, o outro recebe "já foi cancelada"; um evento só.
    const results = await Promise.all([cancel(doc.id), cancel(doc.id, { cookie: financeOnly.cookie })]);
    const statuses = results.map((res) => res.status).sort();

    assert.deepEqual(statuses, [200, 400], results.map((res) => res.text).join('\n'));
    refused(
      results.find((res) => res.status === 400),
      ALREADY_CANCELLED,
      'o segundo cancelamento ao mesmo tempo',
    );

    assert.equal(status(doc.id), 'COMPLETED', 'a nota selada deixou de estar concluída');
    assert.equal(financeStatus(doc.id), 'CANCELLED');
    assert.equal(invoiceRow(doc.id, '"cancelledAfterApproval"'), 't');
    assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_CANCELLED'), 1, 'dois cancelamentos registrados');
    assert.ok(cancelAudit(doc.id).endsWith('|true'), cancelAudit(doc.id));

    refused(await cancel(doc.id), ALREADY_CANCELLED, 'cancelar de novo');
    assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_CANCELLED'), 1);

    const [row] = (await findRows(adminCookie, { finance: 'canceladas' })).filter((item) => item.id === doc.id);

    assert.ok(row, 'a nota não está no filtro "canceladas"');
    assert.equal(row.status, 'COMPLETED');
    assert.equal(row.financeStatus, 'CANCELLED');
    assert.equal(row.cancelled?.afterApproval, true);
    assert.ok(
      !(await findRows(adminCookie, { finance: 'aprovadas' })).some((item) => item.id === doc.id),
      'a cancelada continua entre as aprovadas',
    );

    // O /verificar mostra a prova (a nota existe) com a marca de cancelada, nunca como válida sem aviso.
    const code = db(
      `select "verificationCode" from "RevalleSignatureProof" where "recipientId" = ${doc.recipients[0].id}`,
    );

    assert.ok(code, 'a prova de quem assinou não tem código');

    const verify = await fetchIdempotent(`${BASE_URL}/verificar?codigo=${encodeURIComponent(code)}`, {}, async (r) =>
      r.text(),
    );

    assert.ok(verify.includes(doc.title), '/verificar não achou a nota cancelada');
    assert.match(verify, /cancelada pelo Financeiro/i, '/verificar não diz que a nota foi cancelada');
  },
);

sessionTest('motivo curto = 400; rascunho = 400; nada muda', async () => {
  const doc = await newInvoice('motivo');

  for (const reason of ['curto', '   123456789   ', 'x'.repeat(501)]) {
    const res = await cancel(doc.id, { reason });

    assert.equal(res.status, 400, `motivo "${reason.slice(0, 20)}": ${res.text}`);
    assert.ok(errorOf(res).message?.includes(REASON_MESSAGE), res.text);
  }

  assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');
  assert.equal(status(doc.id), 'PENDING');
  assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_CANCELLED'), 0);

  const draft = await newInvoice('rascunho', { send: false });

  refused(await cancel(draft.id), NOT_SENT, 'cancelar o rascunho');
  assert.equal(status(draft.id), 'DRAFT');
});

sessionTest('a versão substituída = 400 (cancele a atual); a nova versão cancela', async () => {
  const doc = await newInvoice('substituida');
  const corrected = await trpcAs(adminCookie, 'mutation', 'revalle.finance.correct', {
    envelopeId: doc.id,
    costCenterCode: '201',
    reason: 'O serviço foi do armazém, não da puxada.',
  });

  assert.equal(corrected.status, 200, corrected.text);

  const v2 = data(corrected).newEnvelopeId;

  assert.equal(financeStatus(doc.id), 'SUPERSEDED');
  refused(await cancel(doc.id), SUPERSEDED, 'cancelar a versão substituída');
  assert.equal(financeStatus(doc.id), 'SUPERSEDED');

  const res = await cancel(v2);

  assert.equal(res.status, 200, res.text);
  assert.equal(financeStatus(v2), 'CANCELLED');
  assert.equal(status(v2), 'CANCELLED');
  // A v2 da correção já nasce aprovada por quem corrigiu.
  assert.equal(invoiceRow(v2, '"cancelledAfterApproval"'), 't');
});

sessionTest(
  'só o Financeiro das unidades da nota: dono, Contabilidade e terceiro = 403; sem sessão = 401; outra unidade = 404',
  async () => {
    const doc = await newInvoice('perfil');

    for (const [label, cookie] of [
      ['dono', userCookie],
      ['Contabilidade', accountant.cookie],
      ['terceiro', outsider.cookie],
    ]) {
      assert.equal((await cancel(doc.id, { cookie })).status, 403, `${label}: cancelar`);
    }

    const anonymous = await trpc('revalle.finance.cancel', { envelopeId: doc.id, reason: REASON });

    assert.equal(anonymous.status, 401, anonymous.text);

    // O Financeiro só de outra unidade (o escopo dele sem a unidade da nota): 404, como nas outras ações.
    const noteOrg = db(
      `select t."organisationId" from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${doc.id}'`,
    );

    db(`delete from "RevalleUnitScope" where "userId" = ${otherUnitFinance.id}`);
    db(
      `insert into "RevalleUnitScope" ("userId", "organisationId") select ${otherUnitFinance.id}, "organisationId" from "RevalleUnit" where "organisationId" <> '${noteOrg}' limit 1 on conflict do nothing`,
    );

    assert.equal(
      (await cancel(doc.id, { cookie: otherUnitFinance.cookie })).status,
      404,
      'Financeiro de outra unidade',
    );

    assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');
    assert.equal(status(doc.id), 'PENDING');
    assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_CANCELLED'), 0);
  },
);

// A nota selada (aprovada e concluída) continua COMPLETED depois de cancelada: só a marca do Financeiro a tira da busca.
sessionTest('selada e depois cancelada: o reenvio do mesmo PDF não é marcado como possível duplicada', async () => {
  const first = await newInvoice('duplicada-1');

  assert.equal((await approve(first.id)).status, 200);
  await sign(first, 0);
  assert.equal(await waitStatus(first.id, 'COMPLETED'), 'COMPLETED');

  const again = await newInvoice('duplicada-2', { pdf: first.pdf });
  const flagged = async () =>
    (await findRows(adminCookie)).find((row) => row.id === again.id)?.isPossibleDuplicate ?? null;
  const duplicatesOfAgain = async () => {
    const res = await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: again.id });

    assert.equal(res.status, 200, res.text);

    return data(res).duplicates;
  };

  // Com as duas vivas, o reenvio acusa (a regra continua valendo).
  assert.equal(await flagged(), true, 'o mesmo PDF não acusou antes do cancelamento');
  assert.equal((await duplicatesOfAgain()).length, 1);

  assert.equal((await cancel(first.id)).status, 200);
  assert.equal(status(first.id), 'COMPLETED');
  assert.equal(financeStatus(first.id), 'CANCELLED');

  assert.equal(await flagged(), false, 'o reenvio continua marcado como duplicada da nota cancelada');
  assert.deepEqual(await duplicatesOfAgain(), []);

  // A própria cancelada também não acusa (ela não está mais viva).
  const cancelledRow = (await findRows(adminCookie)).find((row) => row.id === first.id);

  assert.equal(cancelledRow?.isPossibleDuplicate, false);
});

sessionTest('a planilha traz cancelada_em, cancelada_por e motivo_cancelamento por último', async () => {
  const doc = await newInvoice('planilha');

  assert.equal((await cancel(doc.id)).status, 200);

  const sheet = await csv(adminCookie, '&financeiro=canceladas');

  assert.equal(sheet.status, 200, sheet.text.slice(0, 300));

  const [header, ...lines] = sheet.text.split(/\r?\n/);
  const columns = header.replace('﻿', '').split(';');

  // v.50: `revenda` e `descricao` vieram depois das três; v.61: a forma de pagamento e o lançamento, depois delas.
  assert.deepEqual(columns.slice(-11, -8), CANCEL_COLUMNS);
  assert.deepEqual(columns.slice(-8, -6), ['revenda', 'descricao']);
  assert.deepEqual(columns.slice(-6), [
    'forma_pagamento',
    'chave_pix',
    'vencimento',
    'lancamento',
    'lancada_em',
    'lancada_por',
  ]);
  assert.equal(columns.length, 34);

  const line = lines.find((item) => item.includes(doc.title));

  assert.ok(line, 'a nota cancelada não está na planilha do filtro "canceladas"');

  const cells = line.split(';');

  assert.equal(cells.length, 34, line);
  assert.equal(cells[columns.indexOf('financeiro')], 'Cancelada pelo Financeiro');
  assert.match(cells[columns.indexOf('cancelada_em')], /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/, 'cancelada_em');
  assert.equal(cells[columns.indexOf('cancelada_por')], displayName(adminId));
  assert.equal(cells[columns.indexOf('motivo_cancelamento')], REASON);

  // A nota viva sai com as três colunas vazias.
  const live = await newInvoice('planilha-viva');
  const all = await csv(adminCookie);
  const liveLine = all.text.split(/\r?\n/).find((item) => item.includes(live.title));

  assert.deepEqual(liveLine?.split(';').slice(-11, -8), ['', '', ''], liveLine);
});

sessionTest(
  'no navegador: o Financeiro cancela pelo diálogo; faixa, ações escondidas e etiqueta na lista',
  async (t) => {
    if (!hasPlaywrightImage()) {
      t.skip('imagem do Playwright ausente no Docker');

      return;
    }

    const doc = await newInvoice('navegador');
    const browser = await runBrowserScript({
      script: 'finance-cancel.browser.mjs',
      payload: {
        baseUrl: BASE_URL,
        financeCookie: financeOnly.cookie,
        envelopeId: doc.id,
        title: doc.title,
        reason: REASON,
      },
      shotDir: process.env.REVSIGN_F9_SHOTS,
      timeout: 240_000,
    });

    t.diagnostic(browser.stdout);
    assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
    assert.equal(financeStatus(doc.id), 'CANCELLED');
  },
);
