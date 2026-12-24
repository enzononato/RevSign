// v.41: o Financeiro corrige a conta e/ou o centro de custo de uma NF numa NOVA VERSÃO só (`revalle.finance.correct`,
// o mesmo motor de `createInvoiceNewVersion`), e a aprova junto. A Contabilidade deixou de ser etapa: só consulta.
// Antes (até a v.40), este arquivo era `accounting-change.test.mjs` (validar, definir e corrigir o centro pela
// Contabilidade). Confere:
//   - perfis: a Contabilidade, o dono e um terceiro recebem 403 em `finance.correct`, `finance.approve`,
//     `finance.resendVersion` e `invoice.recheck`; sem sessão, 401; a Contabilidade lista, baixa o CSV e abre a nota
//     (200); `pendingCounts` só tem `finance` (v.61: e `toLaunch`);
//   - motivo curto, nada mudou, mesmo centro, centro fora da lista e NF sem conta com só o centro = 400; nada muda;
//   - só o centro: antiga `SUPERSEDED` (`COST_CENTER`), link antigo bloqueado, v2 "(v2)" `APPROVED` por quem corrigiu,
//     com a mesma conta e o centro novo, sem a validação da Contabilidade; convite e aviso com o motivo para todos; a
//     prova da v2 guarda o centro novo e a da antiga o antigo; conclui sem nova aprovação;
//   - conta e centro juntos: uma versão só (`ACCOUNT`), os dois eventos nas duas versões, o aviso com as duas mudanças;
//   - NF aprovada ou concluída: a v2 sai aprovada por quem corrigiu; a concluída continua visível como "Substituída";
//   - corrida entre duas correções e com a aprovação: exatamente uma sucessora, o perdedor recebe erro claro;
//   - troca de conta mantém o centro; corrigir o centro depois leva a conta da v2;
//   - aprovar NF sem centro: sem `costCenterCode` = 400 `COST_CENTER_REQUIRED`; com ele, o centro é gravado
//     (`REVALLE_INVOICE_COST_CENTER_SET`), sem nova versão, e quem assina depois o vê;
//   - NF `LEGACY`: pendente = 400; concluída e corrigida, a nova versão sai aprovada por quem corrigiu;
//   - envio atrasado não ressuscita a versão substituída;
//   - falha no envio: `FINANCE_NEW_VERSION_NOT_SENT`, rascunho travado para o dono, `resendVersion` só do Financeiro
//     envia, e um clique duplo envia uma vez só; o dono também pode corrigir o rascunho e enviar;
//   - rascunho de nova versão: o Financeiro e a Contabilidade abrem e listam, o rascunho comum fica escondido;
//   - o arquivo trocado no rascunho da v2 perde a isenção: o envio volta a exigir a conta e o centro;
//   - `setCostCenter` recusa a versão substituída; falha ao criar a v2 desfaz a marca; marca que morreu no meio é
//     retomada depois do prazo.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, dono do REVSIGN_API_TOKEN, fora dos perfis), REVSIGN_ADMIN_* (rsadmin, ADMIN,
// marcado como Financeiro e nunca como Contabilidade) e três contas novas a cada execução: a Contabilidade, um membro só
// do Financeiro (o admin abre tudo, então não prova a regra do rascunho) e um terceiro sem perfil. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

import './account-autologin.mjs'; // conta obrigatória (16/11/2026): entra na conta de quem assina pelo e-mail da empresa
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  computeEmailCode,
  createEnvelope,
  db,
  distribute,
  fetchIdempotent,
  forceInvoiceColumns,
  retryCreateOnStaleSocket,
  signIn,
  signupColaborador,
  trpc,
  trpcAs,
} from './helpers.mjs';

// Para antes de criar qualquer NF se o app puder chamar o Gemini de verdade (pago). Ver helpers.mjs.
assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Corr-${RUN}-Senha!9`;
const MAILPIT = 'http://localhost:8025/api/v1';
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };
const origin = new URL(BASE_URL).origin;

const GATE_MESSAGE = 'Este documento foi substituído por uma nova versão.';
const REASON = 'O serviço foi do armazém, não da puxada.';
const FROM_ACCOUNT = '2.1.03 – Fornecedores';
const TO_ACCOUNT = '3.1.01 – Serviços de terceiros';
// Textos exatos do aviso (v.41): o assunto e a frase dizem o que mudou, e quem corrige é sempre o Financeiro.
const NOTICE_SUBJECT = (title) => `Centro de custo da nota fiscal corrigido pelo Financeiro: ${title}`;
const NOTICE_LINE = (title) =>
  `O centro de custo da nota fiscal ${title} foi corrigido pelo Financeiro de 101 – Puxada para 201 – Armazém.`;
const BOTH_SUBJECT = (title) => `Conta contábil e centro de custo da nota fiscal corrigidos pelo Financeiro: ${title}`;
const BOTH_LINE = (title) =>
  `A conta contábil e o centro de custo da nota fiscal ${title} foram corrigidos pelo Financeiro: conta de ${FROM_ACCOUNT} para ${TO_ACCOUNT}; centro de custo de 101 – Puxada para 201 – Armazém.`;
const SUPERSEDED_MESSAGE = 'Esta versão da nota fiscal já foi substituída';
const NOTHING_MESSAGE = 'Escolha a nova conta ou o novo centro de custo.';
const SAME_CENTER_MESSAGE = 'Escolha um centro de custo diferente do atual.';
const ACCOUNT_ALSO_REQUIRED = 'Esta nota ainda não tem conta contábil: escolha também a conta.';
const COST_CENTER_REQUIRED = 'COST_CENTER_REQUIRED';
const REASON_MESSAGE = 'Escreva o motivo (de 10 a 500 caracteres).';
const STATE_CHANGED = 'A situação desta nota mudou';

const ACCOUNTS_CSV = [
  'numero;nome;descricao;tipo',
  '2.1.03;Fornecedores;Compra de mercadorias e insumos a prazo;pagar',
  '3.1.01;Serviços de terceiros;Serviços tomados de pessoa jurídica;pagar',
].join('\n');

const tmp = mkdtempSync(path.join(tmpdir(), 'revsign-financeiro-correcao-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let userCookie;
let adminCookie;
let adminId;
let accountant;
let financeOnly;
let outsider;

const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json ?? {};

// "Corrigir conta ou centro" (v.41): por padrão, só o centro (101 → 201), pelo admin (marcado como Financeiro).
const correct = (envelopeId, { code = '201', accountCode, reason = REASON, cookie = adminCookie } = {}) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.correct', { envelopeId, accountCode, costCenterCode: code, reason });
const changeAccount = (envelopeId, { code = '3.1.01', reason = 'Conta de serviço, não de material.' } = {}) =>
  trpcAs(adminCookie, 'mutation', 'revalle.finance.correct', { envelopeId, accountCode: code, reason });
const card = (envelopeId, cookie = adminCookie) => trpcAs(cookie, 'query', 'revalle.finance.get', { envelopeId });
const financeCard = card;
const approve = (envelopeId, { code, costCenterCode, cookie = adminCookie } = {}) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.approve', { envelopeId, code, costCenterCode });
const resend = (envelopeId, cookie = adminCookie) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.resendVersion', { envelopeId });
const recheck = (envelopeId, cookie) => trpcAs(cookie, 'mutation', 'revalle.invoice.recheck', { envelopeId });

const status = (envelopeId) => db(`select status from "Envelope" where id = '${envelopeId}'`);
const invoiceRow = (envelopeId, columns) =>
  db(`select ${columns} from "RevalleInvoiceClassification" where "envelopeId" = '${envelopeId}'`);
const financeStatus = (envelopeId) => invoiceRow(envelopeId, `coalesce("financeStatus"::text, '-')`);
const auditCount = (envelopeId, type) =>
  Number(db(`select count(*) from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = '${type}'`));
const successors = (envelopeId) =>
  db(`select "envelopeId" from "RevalleInvoiceClassification" where "previousEnvelopeId" = '${envelopeId}'`)
    .split('\n')
    .filter(Boolean);

// A validação da Contabilidade (até a v.40): as colunas ficam no banco, mas nada mais as grava.
const VALIDATION = `coalesce("costCenterValidatedById"::text, '-') || '|' || coalesce("costCenterValidatedByName", '-') || '|' || ("costCenterValidatedAt" is not null)`;
// A aprovação da linha: quem, se há data (a reserva do envio fica nula até a nova versão sair) e a conta aprovada.
const APPROVAL = `"financeStatus" || '|' || coalesce("approvedById"::text, '-') || '|' || ("approvedAt" is not null) || '|' || coalesce("approvedAccountName", '-')`;

const waitStatus = async (envelopeId, wanted, attempts = 45) => {
  for (let i = 0; i < attempts && status(envelopeId) !== wanted; i += 1) {
    await sleep(2000);
  }

  return status(envelopeId);
};

const mailsTo = async (to) =>
  (await fetchIdempotent(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}`, {}, (res) => res.json()))
    .messages ?? [];
const mailBody = (id) => fetchIdempotent(`${MAILPIT}/message/${id}`, {}, (res) => res.json());
const flat = (text) => (text ?? '').replace(/\s+/g, ' ');

const waitMails = async (to, filter, timeoutMs = 30_000) => {
  const deadline = performance.now() + timeoutMs;

  do {
    const found = (await mailsTo(to)).filter(filter);

    if (found.length > 0) {
      return found;
    }

    await sleep(500);
  } while (performance.now() < deadline);

  return [];
};

// Convite de uma versão: o e-mail com o link do token dela que não é o aviso da correção.
const waitInvite = async (email, token, timeoutMs = 30_000) => {
  const deadline = performance.now() + timeoutMs;

  do {
    for (const mail of await mailsTo(email)) {
      if (!mail.Subject.includes('pelo Financeiro') && (await mailBody(mail.ID)).Text?.includes(`/sign/${token}`)) {
        return true;
      }
    }

    await sleep(1000);
  } while (performance.now() < deadline);

  return false;
};

const newAccount = async (label) => {
  const email = `v41-fc-${label}-${RUN}@revalle.com.br`;
  const created = await signupColaborador({ name: `Correcao Teste ${label}`, email, password: PASSWORD });

  assert.ok(created.ok, `cadastro de ${label} falhou (${created.status}): ${await created.text()}`);

  const [message] = await waitMails(email, () => true, 40_000);

  assert.ok(message, `e-mail de confirmação de ${label} não chegou`);

  const html = (await mailBody(message.ID)).HTML ?? '';
  const token = html.match(/\/verify-email\/([A-Za-z0-9_-]+)/)?.[1];

  assert.ok(token, `link de confirmação ausente para ${label}`);

  const verified = await fetch(`${BASE_URL}/api/auth/email-password/verify-email`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });

  assert.equal(verified.status, 200, await verified.text());

  return {
    email,
    name: `Correcao Teste ${label}`,
    id: Number(db(`select id from "User" where email = '${email}'`)),
    cookie: await signIn(email, PASSWORD),
  };
};

// DANFE fictício; `variant` muda o arquivo (outra SHA-256, sem cache da sugestão).
const danfe = async (variant) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 800;

  for (const line of [
    'DANFE - Documento Auxiliar da Nota Fiscal Eletrônica',
    'Nº 000.012.345   Série 001',
    'Chave de Acesso',
    '2924 1012 3456 7800 0195 5500 1000 0123 4511 2345 6784',
    'Natureza da Operação: Venda de mercadoria adquirida de terceiros',
    'Emitente: Distribuidora Fictícia de Ferragens Ltda   CNPJ 12.345.678/0001-95',
    `Referência do teste: financeiro correção ${variant} ${RUN}`,
    'Valor Total da Nota: R$ 150,00',
  ]) {
    page.drawText(line, { x: 40, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 16;
  }

  const file = path.join(tmp, `danfe-${variant}.pdf`);

  writeFileSync(file, Buffer.from(await doc.save()));

  return file;
};

// Lê uma versão do banco: destinatários (com token) e campos, como a tela de assinatura usa.
const loadVersion = (envelopeId) => {
  const [secondaryId, title] = db(`select "secondaryId" || '|' || title from "Envelope" where id = '${envelopeId}'`)
    .split(/\|(.*)/s)
    .slice(0, 2);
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

  return { id: envelopeId, title, documentId: Number.parseInt(secondaryId.split('_')[1], 10), recipients, fields };
};

// NF com a conta 2.1.03 e o centro 101, do usuário comum. `send: false` deixa o rascunho.
const newInvoice = async (label, { signers = 1, meta, send = true, center = '101' } = {}) => {
  const emails = Array.from({ length: signers }, (_, index) => `v41-fc-${label}-${index + 1}-${RUN}@revalle.com.br`);
  const title = `[TESTE NF] correcao ${label} ${RUN}`;
  const pdf = await danfe(label);
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: emails.map((email) => ({ email })), pdf, title, meta }),
  );

  assert.equal(created.status, 200, created.text);

  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: created.id, costCenter: center });

  assert.equal(chosen.status, 200, chosen.text);

  if (send) {
    assert.equal((await distribute(created.id)).length, signers);
    assert.equal(financeStatus(created.id), 'PENDING_APPROVAL');
  }

  return loadVersion(created.id);
};

// NF com dois arquivos (para o teste que troca o arquivo do rascunho da v2 pela API, apagando um deles).
const newInvoiceWithTwoFiles = async (label) => {
  const form = new FormData();
  const email = `v41-fc-${label}-${RUN}@revalle.com.br`;
  const title = `[TESTE NF] correcao ${label} ${RUN}`;
  // O DANFE primeiro (o teste apaga o outro arquivo, e a assinatura dele vai junto).
  const files = [await danfe(label), 'assets/example.pdf'];

  form.append(
    'payload',
    JSON.stringify({
      title,
      type: 'DOCUMENT',
      meta: { distributionMethod: 'NONE' },
      recipients: [
        {
          role: 'SIGNER',
          name: 'Teste',
          email,
          // Uma assinatura em cada arquivo: o envio exige a de cada signatário em todos (regra "só assinatura").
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

  const { id } = created.body;

  assert.equal((await chooseInvoice({ cookie: userCookie, envelopeId: id })).status, 200);
  assert.equal((await distribute(id)).length, 1);

  return loadVersion(id);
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

// Portão, página aberta (a prova só congela o que a página mostrou), assinatura e conclusão. O código é calculado no
// container do app: aqui chegam vários e-mails ao mesmo tempo (convite e aviso), e ler "o último" no Mailpit daria erro.
const sign = async (doc, index, { afterPageOpens } = {}) => {
  const recipient = doc.recipients[index];

  await gate(recipient.token);

  const page = await signingPage(recipient.token);

  await afterPageOpens?.();

  const signed = await signField(doc, recipient);

  assert.equal(signed.status, 200, signed.text);

  const completion = await trpc('recipient.completeDocumentWithToken', {
    token: recipient.token,
    documentId: doc.documentId,
    accessAuthOptions: {
      type: 'TWO_FACTOR_AUTH',
      method: 'email',
      token: computeEmailCode({ email: recipient.email, envelopeId: doc.id }),
    },
  });

  assert.ok(completion.ok, completion.text);
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);

  return page;
};

// O que a prova de quem assinou congelou: `conta|centro`, com "-" para o que ela não guardou.
const proofOf = (recipientId) =>
  db(
    `select coalesce("invoiceAccount"->>'code', '-') || '|' || coalesce("invoiceCostCenter"->>'code', '-') from "RevalleSignatureProof" where "recipientId" = ${recipientId}`,
  );

const signAll = async (doc) => {
  for (let index = 0; index < doc.recipients.length; index += 1) {
    await sign(doc, index);
  }
};

const changed = (res) => {
  assert.equal(res.status, 200, res.text);

  const newEnvelopeId = data(res)?.newEnvelopeId;

  assert.ok(newEnvelopeId, res.text);

  return newEnvelopeId;
};

const refused = (res, message, label = message) => {
  assert.equal(res.status, 400, `${label}: ${res.text}`);
  assert.ok(errorOf(res).message?.includes(message), `${label}: ${res.text}`);
};

// Correção cujo envio da v2 é recusado (destinatário de fora dos domínios, posto no banco): 409 claro e a v2 em rascunho.
const correctWithFailedSend = async (doc, label) => {
  db(`update "Recipient" set email = 'v41-fc-fora-${label}-${RUN}@example.com' where "envelopeId" = '${doc.id}'`);

  const res = await correct(doc.id);

  assert.equal(res.status, 409, res.text);
  assert.equal(errorOf(res).data?.code, 'FINANCE_NEW_VERSION_NOT_SENT', res.text);
  assert.ok(errorOf(res).message?.includes(`"${doc.title} (v2)"`), res.text);

  const [v2] = successors(doc.id);

  assert.ok(v2, 'a v2 não ficou criada');
  assert.equal(status(v2), 'DRAFT');
  assert.equal(financeStatus(doc.id), 'SUPERSEDED');
  assert.equal(invoiceRow(doc.id, '"supersededByEnvelopeId"'), v2);

  return v2;
};

const fixRecipient = (envelopeId, label) => {
  const email = `v41-fc-corrigido-${label}-${RUN}@revalle.com.br`;

  db(`update "Recipient" set email = '${email}' where "envelopeId" = '${envelopeId}'`);

  return email;
};

const findRows = async (cookie) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', { perPage: 100 });

  assert.equal(res.status, 200, res.text);

  return data(res).data;
};

const invoicePage = (cookie, envelopeId) =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/${envelopeId}`,
    { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' },
    async (res) => ({ status: res.status, text: await res.text() }),
  );

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

// Só o período de hoje: a stack local acumula muitas notas de teste e a planilha sem período passa do limite.
const todayParam = () => `de=${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date())}`;

const csv = (cookie) =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?${todayParam()}`,
    { headers: { Cookie: cookie }, redirect: 'manual' },
    async (res) => ({
      status: res.status,
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()),
    }),
  );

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

  const imported = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.adminImportAccounts', { csv: ACCOUNTS_CSV });

  assert.equal(imported.status, 200, imported.text);
  db(`delete from "RateLimit"`);

  accountant = await newAccount('membro');
  financeOnly = await newAccount('financeiro');
  outsider = await newAccount('terceiro');

  const added = await trpcAs(adminCookie, 'mutation', 'revalle.accounting.adminSetMember', {
    userId: accountant.id,
    isMember: true,
  });

  assert.equal(added.status, 200, added.text);

  const addedFinance = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: financeOnly.id,
    member: true,
  });

  assert.equal(addedFinance.status, 200, addedFinance.text);
});

after(() => {
  if (accountant) {
    db(`delete from "RevalleAccountingMember" where "userId" = ${accountant.id}`);
  }

  if (financeOnly) {
    db(`delete from "RevalleFinanceMember" where "userId" = ${financeOnly.id}`);
  }
});

sessionTest(
  'só o Financeiro age: Contabilidade, dono e terceiro = 403 em corrigir, aprovar, reenviar e conferir; sem sessão, 401; nada muda',
  async () => {
    const doc = await newInvoice('perfil');

    for (const [label, cookie] of [
      ['Contabilidade', accountant.cookie],
      ['dono', userCookie],
      ['terceiro', outsider.cookie],
    ]) {
      assert.equal((await correct(doc.id, { cookie })).status, 403, `${label}: corrigir`);
      assert.equal(
        (await correct(doc.id, { cookie, accountCode: '3.1.01' })).status,
        403,
        `${label}: corrigir conta e centro`,
      );
      assert.equal((await approve(doc.id, { cookie })).status, 403, `${label}: aprovar`);
      assert.equal((await resend(doc.id, cookie)).status, 403, `${label}: reenviar`);
      assert.equal((await card(doc.id, cookie)).status, 403, `${label}: cartão do Financeiro`);
    }

    // "Conferir de novo": só o Financeiro ou o admin.
    assert.equal((await recheck(doc.id, accountant.cookie)).status, 403, 'Contabilidade: conferir de novo');
    assert.equal((await recheck(doc.id, userCookie)).status, 403, 'dono: conferir de novo');

    const anonymous = await trpc('revalle.finance.correct', {
      envelopeId: doc.id,
      costCenterCode: '201',
      reason: REASON,
    });

    assert.equal(anonymous.status, 401, anonymous.text);
    assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');
    assert.equal(invoiceRow(doc.id, `"costCenterCode" || '|' || "choiceCode"`), '101|2.1.03');
    assert.deepEqual(successors(doc.id), []);

    // As rotas da Contabilidade que agiam na nota não existem mais.
    for (const name of ['validate', 'defineCostCenter', 'changeCostCenter']) {
      const gone = await trpcAs(accountant.cookie, 'mutation', `revalle.accounting.${name}`, { envelopeId: doc.id });

      assert.equal(gone.status, 404, `revalle.accounting.${name}: ${gone.text}`);
    }
  },
);

sessionTest(
  'a Contabilidade só consulta: lista, CSV e a página da nota = 200; o contador só tem o Financeiro',
  async () => {
    const doc = await newInvoice('consulta');

    assert.ok(
      (await findRows(accountant.cookie)).some((row) => row.id === doc.id),
      'a Contabilidade não vê a nota na lista',
    );

    const sheet = await csv(accountant.cookie);

    assert.equal(sheet.status, 200, sheet.text.slice(0, 300));
    assert.ok(sheet.text.includes(doc.title), 'o CSV da Contabilidade não traz a nota');

    const [header] = sheet.text.split(/\r?\n/);

    assert.ok(!header.includes('validacao_contabilidade'), header);
    assert.ok(!header.includes('validado_por'), header);

    // O filtro antigo da Contabilidade é ignorado: não dá erro.
    const oldFilter = await fetchIdempotent(
      `${BASE_URL}/notas-fiscais/csv?${todayParam()}&contabilidade=pendentes`,
      { headers: { Cookie: accountant.cookie }, redirect: 'manual' },
      async (res) => ({ status: res.status }),
    );

    assert.equal(oldFilter.status, 200);

    const page = await invoicePage(accountant.cookie, doc.id);

    assert.equal(page.status, 200);
    assert.ok(page.text.includes('101 – Puxada'), 'a Contabilidade não vê o centro na página da nota');

    for (const [cookie, finance] of [
      [accountant.cookie, null],
      [userCookie, null],
    ]) {
      const counts = await trpcAs(cookie, 'query', 'revalle.invoice.pendingCounts');

      assert.equal(counts.status, 200, counts.text);
      // v.61: `toLaunch` ("A lançar") também é só do Financeiro.
      assert.deepEqual(data(counts), { finance, toLaunch: null });
    }

    const financeCounts = data(await trpcAs(adminCookie, 'query', 'revalle.invoice.pendingCounts'));

    assert.deepEqual(Object.keys(financeCounts), ['finance', 'toLaunch']);
    assert.ok(Number.isInteger(financeCounts.toLaunch), JSON.stringify(financeCounts));
    assert.ok(Number.isInteger(financeCounts.finance) && financeCounts.finance >= 1, JSON.stringify(financeCounts));
  },
);

sessionTest(
  'corrigir: motivo curto, nada mudou, mesmo centro, centro fora da lista e NF sem conta só com o centro = 400; nada muda',
  async () => {
    const doc = await newInvoice('corrigir-validacao');

    refused(await correct(doc.id, { reason: 'curto' }), '');
    refused(await correct(doc.id, { reason: '   123456789   ' }), '');
    refused(await correct(doc.id, { code: '101' }), SAME_CENTER_MESSAGE);
    assert.equal((await correct(doc.id, { code: '999' })).status, 400);

    const nothing = await trpcAs(adminCookie, 'mutation', 'revalle.finance.correct', {
      envelopeId: doc.id,
      reason: REASON,
    });

    refused(nothing, NOTHING_MESSAGE);

    // A mesma conta e o mesmo centro também é "nada mudou".
    refused(await correct(doc.id, { code: '101', accountCode: '2.1.03' }), '');
    assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');
    assert.deepEqual(successors(doc.id), []);

    const short = await correct(doc.id, { reason: 'x'.repeat(9) });

    assert.ok(errorOf(short).message?.includes(REASON_MESSAGE), short.text);

    // NF marcada depois do envio, sem conta: a nova versão sai aprovada, então só o centro não basta.
    const common = await retryCreateOnStaleSocket(() =>
      createEnvelope({
        recipients: [{ email: `v41-fc-sem-conta-${RUN}@revalle.com.br` }],
        title: `[TESTE] correcao sem conta ${RUN}`,
      }),
    );

    assert.equal(common.status, 200, common.text);
    assert.equal((await distribute(common.id)).length, 1);
    assert.equal(
      (await trpcAs(userCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: common.id })).status,
      200,
    );
    refused(await correct(common.id), ACCOUNT_ALSO_REQUIRED);
    assert.deepEqual(successors(common.id), []);
  },
);

sessionTest(
  'só o centro: antiga substituída e bloqueada; v2 aprovada pelo Financeiro com o centro novo; aviso e convites; a prova guarda cada centro; conclui sem nova aprovação',
  async () => {
    const doc = await newInvoice('so-centro', { signers: 2, meta: { distributionMethod: 'EMAIL' } });

    await sign(doc, 0);

    const v2Id = changed(await correct(doc.id));

    // Antiga: substituída, com quem/quando/motivo/ligação, tipo, escondida.
    assert.equal(
      invoiceRow(
        doc.id,
        `"financeStatus" || '|' || "supersedeKind" || '|' || "supersededById" || '|' || "supersedeReason" || '|' || "supersededByEnvelopeId"`,
      ),
      `SUPERSEDED|COST_CENTER|${adminId}|${REASON}|${v2Id}`,
    );
    assert.equal(db(`select "deletedAt" is not null from "Envelope" where id = '${doc.id}'`), 't');
    assert.equal(invoiceRow(doc.id, '"costCenterCode"'), '101');

    // Link antigo bloqueado, com o código do portão, inclusive para quem estava com a página aberta.
    const blocked = await signField(doc, doc.recipients[1]);

    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(errorOf(blocked).data?.code, 'REVALLE_DOCUMENT_SUPERSEDED', blocked.text);
    assert.ok(blocked.text.includes(GATE_MESSAGE), blocked.text);
    assert.ok((await signingPage(doc.recipients[1].token)).includes(GATE_MESSAGE));

    // Nova: "(v2)", mesma conta, centro novo de quem corrigiu, aprovada por ele; nada da validação da Contabilidade.
    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');

    const v2 = loadVersion(v2Id);

    assert.equal(v2.title, `${doc.title} (v2)`);
    assert.equal(
      invoiceRow(
        v2Id,
        `"choiceCode" || '|' || "financeStatus" || '|' || "costCenterCode" || '|' || "costCenterById" || '|' || version || '|' || "previousEnvelopeId"`,
      ),
      `2.1.03|APPROVED|201|${adminId}|2|${doc.id}`,
    );
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);
    assert.equal(invoiceRow(v2Id, VALIDATION), '-|-|false');
    assert.equal(
      db(
        `select count(*) from "RevalleInvoiceFile" where "envelopeId" = '${v2Id}' and "costCenterValidatedAt" is not null`,
      ),
      '0',
    );

    // Evento nas duas versões, com a ligação; nenhum de conta.
    for (const [envelopeId, other, isNewVersion] of [
      [doc.id, v2Id, 'false'],
      [v2Id, doc.id, 'true'],
    ]) {
      assert.equal(
        db(
          `select (data->>'fromCode') || '|' || (data->>'toCode') || '|' || (data->>'reason') || '|' || (data->>'otherEnvelopeId') || '|' || (data->>'isNewVersion') from "DocumentAuditLog" where "envelopeId" = '${envelopeId}' and type = 'REVALLE_COST_CENTER_CHANGED'`,
        ),
        `101|201|${REASON}|${other}|${isNewVersion}`,
      );
      assert.equal(auditCount(envelopeId, 'REVALLE_FINANCE_ACCOUNT_CHANGED'), 0);
    }

    // Aviso com a frase e o motivo a todos, cada um com o link certo; convite da v2 a quem assina.
    for (const [to, link] of [
      [user.email, `/notas-fiscais/${v2Id}`],
      ...v2.recipients.map((recipient) => [recipient.email, `/sign/${recipient.token}`]),
    ]) {
      const notices = await waitMails(to, (m) => m.Subject === NOTICE_SUBJECT(doc.title));

      assert.equal(notices.length, 1, `aviso para ${to}`);

      const body = await mailBody(notices[0].ID);

      assert.ok(flat(body.Text).includes(NOTICE_LINE(doc.title)), flat(body.Text));
      assert.ok(flat(body.Text).includes(`Motivo: ${REASON}`), flat(body.Text));
      assert.ok(!flat(body.Text).includes('Contabilidade'), flat(body.Text));
      assert.ok(body.Text.includes(link), `aviso para ${to} sem o link ${link}`);
    }

    for (const recipient of v2.recipients) {
      assert.ok(await waitInvite(recipient.email, recipient.token), `convite para ${recipient.email}`);
    }

    // O cartão do Financeiro aponta de uma versão para a outra.
    const oldCard = data(await card(doc.id));

    assert.equal(oldCard.supersededByEnvelopeId, v2Id);
    assert.equal(oldCard.supersedeKind, 'COST_CENTER');
    assert.equal(oldCard.supersedeReason, REASON);
    assert.equal(data(await card(v2Id)).costCenterCode, '201');

    // A Contabilidade consulta a antiga; quem só está vendo também vê o centro novo.
    assert.equal((await invoicePage(accountant.cookie, doc.id)).status, 200);
    assert.ok((await invoicePage(userCookie, v2Id)).text.includes('201 – Armazém'), 'o dono não vê o centro');

    // O /verificar da antiga diz o que aconteceu, sem nada da nova.
    const oldCode = db(
      `select "verificationCode" from "RevalleSignatureProof" where "recipientId" = ${doc.recipients[0].id}`,
    );
    const verify = await fetchIdempotent(`${BASE_URL}/verificar?codigo=${encodeURIComponent(oldCode)}`, {}, async (r) =>
      r.text(),
    );

    assert.ok(verify.includes('Substituído por uma nova versão em'), '/verificar sem a substituição');
    assert.ok(verify.includes('(centro de custo corrigido)'), '/verificar sem o motivo da substituição');
    assert.ok(!verify.includes('(conta contábil alterada)'), '/verificar fala de conta numa correção de centro');
    assert.ok(!verify.includes(v2Id), '/verificar mostra a nova versão');

    // Quem assina vê o centro novo; a prova da v2 guarda o novo e a da antiga, o antigo.
    const page = await sign(v2, 0);

    assert.ok(page.includes('Centro de custo: 201 – Armazém'), 'a página da v2 não mostra o centro novo');
    await sign(v2, 1);

    const proofCenter = (recipientId) =>
      db(`select "invoiceCostCenter"->>'code' from "RevalleSignatureProof" where "recipientId" = ${recipientId}`);

    assert.equal(proofCenter(v2.recipients[0].id), '201');
    assert.equal(proofCenter(doc.recipients[0].id), '101');

    // Já aprovada pela correção: sela quando todos assinam, sem outra aprovação.
    assert.equal(await waitStatus(v2Id, 'COMPLETED'), 'COMPLETED');
    assert.equal(auditCount(v2Id, 'REVALLE_FINANCE_APPROVED'), 0);
    assert.equal(status(doc.id), 'PENDING', 'a versão substituída foi concluída');
  },
);

sessionTest(
  'conta e centro juntos: uma versão só, os dois eventos nas duas versões, o aviso com as duas mudanças',
  async () => {
    const doc = await newInvoice('conta-e-centro');
    const v2Id = changed(await correct(doc.id, { accountCode: '3.1.01' }));

    assert.deepEqual(successors(doc.id), [v2Id]);
    assert.equal(invoiceRow(doc.id, `"financeStatus" || '|' || "supersedeKind"`), 'SUPERSEDED|ACCOUNT');
    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    assert.equal(
      invoiceRow(v2Id, `"choiceCode" || '|' || "choiceById" || '|' || "costCenterCode" || '|' || "costCenterById"`),
      `3.1.01|${adminId}|201|${adminId}`,
    );
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Serviços de terceiros`);

    for (const envelopeId of [doc.id, v2Id]) {
      assert.equal(auditCount(envelopeId, 'REVALLE_FINANCE_ACCOUNT_CHANGED'), 1, `conta em ${envelopeId}`);
      assert.equal(auditCount(envelopeId, 'REVALLE_COST_CENTER_CHANGED'), 1, `centro em ${envelopeId}`);
    }

    const notices = await waitMails(user.email, (m) => m.Subject === BOTH_SUBJECT(doc.title));

    assert.equal(notices.length, 1, 'o aviso de conta e centro não saiu');

    const body = flat((await mailBody(notices[0].ID)).Text);

    assert.ok(body.includes(BOTH_LINE(doc.title)), body);
    assert.ok(body.includes(`Motivo: ${REASON}`), body);
    assert.deepEqual(
      (await mailsTo(user.email)).filter((m) => m.Subject === NOTICE_SUBJECT(doc.title)),
      [],
      'saiu também o aviso só do centro',
    );

    const [signer] = loadVersion(v2Id).recipients;
    const page = await sign(loadVersion(v2Id), 0);

    assert.ok(page.includes('Centro de custo: 201 – Armazém'), 'a página da v2 não mostra o centro novo');
    assert.equal(proofOf(signer.id), '3.1.01|201');
    assert.equal(await waitStatus(v2Id, 'COMPLETED'), 'COMPLETED');
  },
);

sessionTest(
  'correção com a NF aprovada: a v2 sai aprovada por quem corrigiu e conclui sem aprovar de novo',
  async () => {
    const doc = await newInvoice('aprovada');

    assert.equal((await approve(doc.id)).status, 200);

    const v2Id = changed(await correct(doc.id));

    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);
    assert.equal(invoiceRow(v2Id, `"choiceCode" || '|' || "costCenterCode"`), '2.1.03|201');
    assert.equal(auditCount(v2Id, 'REVALLE_FINANCE_APPROVED'), 0);

    await signAll(loadVersion(v2Id));
    assert.equal(await waitStatus(v2Id, 'COMPLETED'), 'COMPLETED');
    assert.equal(financeStatus(v2Id), 'APPROVED');
  },
);

sessionTest(
  'correção com a NF concluída: a antiga continua concluída e "Substituída"; a v2 assina e sela',
  async () => {
    const doc = await newInvoice('concluida');

    assert.equal((await approve(doc.id)).status, 200);
    await signAll(doc);
    assert.equal(await waitStatus(doc.id, 'COMPLETED'), 'COMPLETED');

    const v2Id = changed(await correct(doc.id));

    assert.equal(status(doc.id), 'COMPLETED');
    assert.equal(financeStatus(doc.id), 'SUPERSEDED');
    assert.equal(db(`select "deletedAt" is null from "Envelope" where id = '${doc.id}'`), 't');

    const [old] = (await findRows(accountant.cookie)).filter((row) => row.id === doc.id);

    assert.equal(old?.financeStatus, 'SUPERSEDED', 'a versão concluída sumiu da lista');
    assert.equal(old?.status, 'COMPLETED');
    assert.equal((await invoicePage(accountant.cookie, doc.id)).status, 200);

    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    await signAll(loadVersion(v2Id));
    assert.equal(await waitStatus(v2Id, 'COMPLETED'), 'COMPLETED');
    assert.equal(status(doc.id), 'COMPLETED');
  },
);

sessionTest(
  'corrida entre correções (centro e conta): uma sucessora só; o perdedor recebe erro claro; nada fica sem sucessora',
  async () => {
    for (let round = 0; round < 3; round += 1) {
      const doc = await newInvoice(`corrida-${round}`);
      const results = await Promise.all([correct(doc.id), changeAccount(doc.id)]);
      const texts = results.map((r) => r.text).join('\n');
      const winners = results.filter((r) => r.status === 200);
      const losers = results.filter((r) => r.status !== 200);

      assert.equal(winners.length, 1, texts);
      assert.ok([400, 409].includes(losers[0].status), texts);
      assert.ok(
        [STATE_CHANGED, SUPERSEDED_MESSAGE, 'agora. Atualize a página'].some((message) =>
          errorOf(losers[0]).message?.includes(message),
        ),
        texts,
      );

      const [v2Id, ...others] = successors(doc.id);

      assert.deepEqual(others, [], texts);
      assert.equal(data(winners[0]).newEnvelopeId, v2Id);
      assert.equal(financeStatus(doc.id), 'SUPERSEDED');
      assert.equal(invoiceRow(doc.id, '"supersededByEnvelopeId"'), v2Id);

      const kind = invoiceRow(doc.id, '"supersedeKind"');
      const events = [
        auditCount(doc.id, 'REVALLE_COST_CENTER_CHANGED'),
        auditCount(doc.id, 'REVALLE_FINANCE_ACCOUNT_CHANGED'),
      ];

      assert.deepEqual(events, kind === 'COST_CENTER' ? [1, 0] : [0, 1], `tipo ${kind}`);
      assert.equal(
        invoiceRow(v2Id, `"choiceCode" || '|' || "costCenterCode"`),
        kind === 'COST_CENTER' ? '2.1.03|201' : '3.1.01|101',
      );
      assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    }
  },
);

sessionTest('corrida com a aprovação: só um vence na mesma leitura; a v2 sai aprovada', async () => {
  for (let round = 0; round < 3; round += 1) {
    const doc = await newInvoice(`corrida-aprovar-${round}`);
    const [approved, corrected] = await Promise.all([approve(doc.id), correct(doc.id)]);
    const texts = `${approved.text}\n${corrected.text}`;

    assert.ok(approved.status === 200 || corrected.status === 200, texts);

    for (const res of [approved, corrected]) {
      if (res.status !== 200) {
        refused(res, STATE_CHANGED, texts);
      }
    }

    const [v2Id, ...others] = successors(doc.id);

    assert.deepEqual(others, [], texts);
    assert.equal(Boolean(v2Id), corrected.status === 200, texts);

    if (v2Id) {
      // A correção aprova a nova versão, tenha a aprovação vindo antes ou não.
      assert.equal(financeStatus(v2Id), 'APPROVED', texts);
      assert.equal(financeStatus(doc.id), 'SUPERSEDED');
    } else {
      assert.equal(financeStatus(doc.id), 'APPROVED');
    }
  }

  // Quem aprova com a página aberta depois da correção: a nota mudou, não sumiu (ela fica escondida como excluída).
  const doc = await newInvoice('aprovar-depois');

  changed(await correct(doc.id));
  refused(await approve(doc.id), STATE_CHANGED);
});

sessionTest('troca de conta mantém o centro; corrigir o centro depois leva a conta da v2', async () => {
  const doc = await newInvoice('troca-mantem');
  const columns = `"costCenterCode" || '|' || "costCenterById" || '|' || "costCenterAt"::text`;
  const expected = invoiceRow(doc.id, columns);
  const v2Id = changed(await changeAccount(doc.id));

  assert.equal(invoiceRow(v2Id, columns), expected);
  assert.equal(invoiceRow(doc.id, '"supersedeKind"'), 'ACCOUNT');
  assert.equal(financeStatus(v2Id), 'APPROVED');
  assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');

  const v3Id = changed(await correct(v2Id));

  assert.equal(loadVersion(v3Id).title, `${doc.title} (v3)`);
  assert.equal(invoiceRow(v3Id, APPROVAL), `APPROVED|${adminId}|true|Serviços de terceiros`);
  assert.equal(invoiceRow(v3Id, `"choiceCode" || '|' || "costCenterCode" || '|' || version`), '3.1.01|201|3');
  assert.equal(invoiceRow(v2Id, '"supersedeKind"'), 'COST_CENTER');
});

sessionTest(
  'aprovar NF sem centro: sem costCenterCode = 400 COST_CENTER_REQUIRED; com ele, o centro é gravado e a NF aprovada, sem nova versão',
  async () => {
    // Com conta e sem centro (enviada antes do centro existir).
    const doc = await newInvoice('aprovar-sem-centro');

    forceInvoiceColumns(doc.id, '"costCenterCode" = null, "costCenterById" = null, "costCenterAt" = null');

    // A NF foi enviada com centro (já tem um COST_CENTER_SET); o teste só o zera depois.
    const centerSetBefore = auditCount(doc.id, 'REVALLE_INVOICE_COST_CENTER_SET');
    const missing = await approve(doc.id);

    assert.equal(missing.status, 400, missing.text);
    assert.equal(errorOf(missing).data?.code, COST_CENTER_REQUIRED, missing.text);
    assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');
    assert.equal((await approve(doc.id, { costCenterCode: '999' })).status, 400);
    assert.equal(financeStatus(doc.id), 'PENDING_APPROVAL');

    const approved = await approve(doc.id, { costCenterCode: '301' });

    assert.equal(approved.status, 200, approved.text);
    assert.deepEqual(data(approved), { approved: true });
    assert.equal(
      invoiceRow(
        doc.id,
        `"financeStatus" || '|' || "costCenterCode" || '|' || "costCenterById" || '|' || ("costCenterAt" is not null)`,
      ),
      `APPROVED|301|${adminId}|true`,
    );
    assert.equal(auditCount(doc.id, 'REVALLE_INVOICE_COST_CENTER_SET'), centerSetBefore + 1);
    assert.equal(auditCount(doc.id, 'REVALLE_FINANCE_APPROVED'), 1);
    assert.deepEqual(successors(doc.id), []);

    // Sem conta e sem centro (marcada depois do envio): "Definir e aprovar" leva a conta e o centro juntos.
    const common = await retryCreateOnStaleSocket(() =>
      createEnvelope({
        recipients: [{ email: `v41-fc-primeiro-centro-${RUN}@revalle.com.br` }],
        title: `[TESTE] correcao primeiro centro ${RUN}`,
      }),
    );

    assert.equal(common.status, 200, common.text);
    assert.equal((await distribute(common.id)).length, 1);
    assert.equal(
      (await trpcAs(userCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: common.id })).status,
      200,
    );
    assert.equal(financeStatus(common.id), 'PENDING_APPROVAL');

    const withoutCenter = await approve(common.id, { code: '2.1.03' });

    assert.equal(withoutCenter.status, 400, withoutCenter.text);
    assert.equal(errorOf(withoutCenter).data?.code, COST_CENTER_REQUIRED, withoutCenter.text);
    assert.equal(invoiceRow(common.id, `coalesce("choiceCode", '-')`), '-');

    const defined = await approve(common.id, { code: '2.1.03', costCenterCode: '301' });

    assert.equal(defined.status, 200, defined.text);
    assert.equal(
      invoiceRow(
        common.id,
        `"financeStatus" || '|' || "choiceCode" || '|' || "costCenterCode" || '|' || "costCenterById"`,
      ),
      `APPROVED|2.1.03|301|${adminId}`,
    );
    assert.equal(auditCount(common.id, 'REVALLE_INVOICE_COST_CENTER_SET'), 1);
    assert.deepEqual(successors(common.id), []);
    assert.equal(status(common.id), 'PENDING');

    // Quem assina depois vê a conta e o centro, e a prova os guarda.
    const version = loadVersion(common.id);
    const page = await sign(version, 0);

    assert.ok(page.includes('Centro de custo: 301 – Administrativo'), 'a página não mostra o centro');
    assert.equal(proofOf(version.recipients[0].id), '2.1.03|301');
    assert.equal(await waitStatus(common.id, 'COMPLETED'), 'COMPLETED');
  },
);

sessionTest(
  'NF LEGACY: pendente = 400; concluída e corrigida, a nova versão sai aprovada por quem corrigiu',
  async () => {
    const doc = await newInvoice('legacy');

    db(`update "RevalleInvoiceClassification" set "financeStatus" = 'LEGACY' where "envelopeId" = '${doc.id}'`);
    assert.equal((await correct(doc.id)).status, 400);
    assert.deepEqual(successors(doc.id), []);

    // LEGACY conclui sem o Financeiro.
    await signAll(doc);
    assert.equal(await waitStatus(doc.id, 'COMPLETED'), 'COMPLETED');

    const v2Id = changed(await correct(doc.id));

    assert.equal(status(doc.id), 'COMPLETED');
    assert.equal(invoiceRow(doc.id, `"financeStatus" || '|' || "supersedeKind"`), 'SUPERSEDED|COST_CENTER');
    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);

    await signAll(loadVersion(v2Id));
    assert.equal(await waitStatus(v2Id, 'COMPLETED'), 'COMPLETED');
  },
);

// Sem depender de tempo: o banco já tem o que um envio atrasado encontraria na marca "aguardando aprovação". Ele leu o
// rascunho, outro envio saiu, e o Financeiro corrigiu essa versão antes de ele chegar à marca.
sessionTest('envio atrasado não ressuscita a versão substituída', async () => {
  const doc = await newInvoice('envio-atrasado');
  const v2Id = await correctWithFailedSend(doc, 'envio-atrasado');

  fixRecipient(v2Id, 'envio-atrasado');
  db(`update "RevalleInvoiceClassification" set "financeStatus" = 'SUPERSEDED' where "envelopeId" = '${v2Id}'`);

  await api('POST', '/envelope/distribute', { envelopeId: v2Id });

  assert.equal(financeStatus(v2Id), 'SUPERSEDED', 'o envio tirou a marca de versão substituída');
});

sessionTest(
  'falha no envio: rascunho travado para o dono; só o Financeiro reenvia; o aviso sai no envio; clique duplo envia uma vez',
  async () => {
    const doc = await newInvoice('falha-envio');
    const v2Id = await correctWithFailedSend(doc, 'falha-envio');

    // A reserva do envio fica solta até a nova versão sair.
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|false|Fornecedores`);
    assert.equal(invoiceRow(v2Id, `"costCenterCode" || '|' || "choiceCode"`), '201|2.1.03');

    // O dono não troca a conta nem o centro de um rascunho que o Financeiro corrigiu.
    const lockedCenter = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setCostCenter', {
      envelopeId: v2Id,
      code: '401',
    });

    assert.equal(lockedCenter.status, 403, lockedCenter.text);

    const lockedChoice = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setChoice', {
      envelopeId: v2Id,
      choice: { code: '3.1.01' },
    });

    assert.equal(lockedChoice.status, 403, lockedChoice.text);
    assert.equal(invoiceRow(v2Id, `"costCenterCode" || '|' || "choiceCode"`), '201|2.1.03');

    // O bloco do envio libera o rascunho para quem é dono.
    const state = data(await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: v2Id }));

    assert.equal(state.isFinanceSendReleased, true, 'o bloco do envio não libera o rascunho');
    assert.equal(data(await card(v2Id)).envelopeStatus, 'DRAFT');

    // Sem envio, sem aviso: não há link para dar.
    await sleep(2000);
    assert.deepEqual(
      (await mailsTo(user.email)).filter((m) => m.Subject === NOTICE_SUBJECT(doc.title)),
      [],
    );

    // 2ª falha: nada muda.
    const again = await resend(v2Id);

    assert.ok(again.status >= 400 && again.status < 500, again.text);
    assert.equal(status(v2Id), 'DRAFT');
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|false|Fornecedores`);

    for (const cookie of [accountant.cookie, outsider.cookie, userCookie]) {
      assert.equal((await resend(v2Id, cookie)).status, 403);
    }

    fixRecipient(v2Id, 'falha-envio');

    const results = await Promise.all([resend(v2Id), resend(v2Id, financeOnly.cookie)]);
    const texts = results.map((r) => r.text).join('\n');
    const winners = results.filter((r) => r.status === 200 && data(r)?.sent === true);

    // v.41: a correção só do centro é aprovada pelo Financeiro e o reenvio passa pelo lease de envio: quem perde a
    // corrida recebe 200 `{ sent: false }` ou 409 FINANCE_SEND_IN_PROGRESS.
    assert.equal(winners.length, 1, texts);

    const loser = results.find((r) => !winners.includes(r));

    assert.ok(
      (loser.status === 200 && data(loser)?.sent === false) ||
        (loser.status === 409 && errorOf(loser).data?.code === 'FINANCE_SEND_IN_PROGRESS'),
      texts,
    );
    assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
    assert.equal(auditCount(v2Id, 'DOCUMENT_SENT'), 1, 'o documento foi enviado duas vezes');
    assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);
    assert.deepEqual(data(await resend(v2Id)), { sent: false });

    const notices = await waitMails(user.email, (m) => m.Subject === NOTICE_SUBJECT(doc.title));

    assert.equal(notices.length, 1, 'o aviso não saiu depois do envio');
    assert.ok(flat((await mailBody(notices[0].ID)).Text).includes(NOTICE_LINE(doc.title)));
  },
);

sessionTest('falha no envio: o dono corrige o rascunho e envia; a aprovação de quem corrigiu fica', async () => {
  const doc = await newInvoice('falha-dono');
  const v2Id = await correctWithFailedSend(doc, 'falha-dono');

  fixRecipient(v2Id, 'falha-dono');

  const sent = await api('POST', '/envelope/distribute', { envelopeId: v2Id });

  assert.equal(sent.status, 200, sent.text);
  assert.equal(await waitStatus(v2Id, 'PENDING', 15), 'PENDING');
  assert.equal(invoiceRow(v2Id, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);
});

sessionTest(
  'rascunho de nova versão: Financeiro e Contabilidade abrem e listam; o rascunho comum fica escondido',
  async () => {
    const pending = await newInvoice('rascunho-pendente');
    const pendingV2 = await correctWithFailedSend(pending, 'rascunho-pendente');

    const approved = await newInvoice('rascunho-aprovado');

    assert.equal((await approve(approved.id)).status, 200);

    const approvedV2 = await correctWithFailedSend(approved, 'rascunho-aprovado');

    for (const envelopeId of [pendingV2, approvedV2]) {
      assert.equal(status(envelopeId), 'DRAFT');

      for (const cookie of [accountant.cookie, financeOnly.cookie]) {
        assert.equal(
          (await invoicePage(cookie, envelopeId)).status,
          200,
          'a página do rascunho da nova versão não abre',
        );
      }

      const financeView = await financeCard(envelopeId, financeOnly.cookie);

      assert.equal(financeView.status, 200, financeView.text);
      assert.equal((await invoicePage(outsider.cookie, envelopeId)).status, 404);
    }

    for (const cookie of [accountant.cookie, financeOnly.cookie]) {
      const ids = (await findRows(cookie)).map((row) => row.id);

      assert.ok(ids.includes(pendingV2), 'a lista não mostra o rascunho da NF que aguardava');
      assert.ok(ids.includes(approvedV2), 'a lista não mostra o rascunho da NF aprovada');
    }

    assert.ok(!(await findRows(outsider.cookie)).some((row) => row.id === pendingV2), 'o terceiro vê o rascunho');

    // O rascunho comum continua de quem criou, mesmo com o estado que um envio que falhou no meio pode deixar.
    const plain = await newInvoice('rascunho-comum', { send: false });

    for (const forced of ['null', `'PENDING_APPROVAL'`, `'APPROVED'`]) {
      db(`update "RevalleInvoiceClassification" set "financeStatus" = ${forced} where "envelopeId" = '${plain.id}'`);

      for (const cookie of [accountant.cookie, financeOnly.cookie]) {
        assert.equal((await invoicePage(cookie, plain.id)).status, 404, `página com ${forced}`);
        assert.ok(!(await findRows(cookie)).some((row) => row.id === plain.id), `lista com ${forced}`);
      }

      assert.equal((await financeCard(plain.id, financeOnly.cookie)).status, 404, `cartão do Financeiro com ${forced}`);

      // O admin, também do Financeiro, abre o rascunho comum na leitura, sem o cartão, cuja rota daria 404.
      const adminPage = await invoicePage(adminCookie, plain.id);

      assert.equal(adminPage.status, 200);
      assert.ok(adminPage.text.includes('invoice-view-cost-center'), `leitura para o admin com ${forced}`);
    }
  },
);

sessionTest('arquivo trocado no rascunho da v2: perde a isenção, e o envio exige a conta e o centro', async () => {
  const doc = await newInvoiceWithTwoFiles('arquivo-trocado');
  const v2Id = await correctWithFailedSend(doc, 'arquivo-trocado');

  fixRecipient(v2Id, 'arquivo-trocado');

  const items = (await api('GET', `/envelope/${v2Id}`)).body.envelopeItems;
  const example = items.find((item) => item.title.startsWith('example'));

  assert.ok(example, JSON.stringify(items.map((item) => item.title)));

  const removed = await api('POST', '/envelope/item/delete', { envelopeId: v2Id, envelopeItemId: example.id });

  assert.equal(removed.status, 200, removed.text);

  const cleared = data(await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: v2Id }));

  assert.equal(cleared.isInvoice, 'YES');
  assert.equal(cleared.choice, null);
  assert.equal(cleared.costCenter, null);
  assert.equal(cleared.financeStatus, null);

  // Só com a conta (a escolha volta a ser do dono): o envio pela API recusa, e a recusa não deixa o documento sair.
  const chosen = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setChoice', {
    envelopeId: v2Id,
    choice: { code: '2.1.03' },
  });

  assert.equal(chosen.status, 200, chosen.text);

  const withoutCenter = await api('POST', '/envelope/distribute', { envelopeId: v2Id });

  assert.equal(withoutCenter.status, 400, withoutCenter.text);
  assert.ok(withoutCenter.text.includes('INVOICE_ACCOUNT_REQUIRED'), withoutCenter.text);
  assert.equal(status(v2Id), 'DRAFT');

  const center = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setCostCenter', {
    envelopeId: v2Id,
    code: '401',
  });

  assert.equal(center.status, 200, center.text);

  const sent = await api('POST', '/envelope/distribute', { envelopeId: v2Id });

  assert.equal(sent.status, 200, sent.text);
  assert.equal(financeStatus(v2Id), 'PENDING_APPROVAL');
});

sessionTest('setCostCenter recusa a versão substituída: a nova versão é que vale', async () => {
  const doc = await newInvoice('sem-centro-substituida');

  forceInvoiceColumns(doc.id, '"costCenterCode" = null, "costCenterById" = null, "costCenterAt" = null');
  changed(await correct(doc.id));

  const res = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setCostCenter', {
    envelopeId: doc.id,
    code: '201',
  });

  assert.ok(res.status === 400 || res.status === 403, res.text);
  assert.ok(errorOf(res).message?.includes(SUPERSEDED_MESSAGE), res.text);
  assert.equal(invoiceRow(doc.id, `coalesce("costCenterCode", '-')`), '-');
});

sessionTest('falha ao criar a v2 (cota zerada): a correção é desfeita, sem marca nem cópia', async () => {
  const doc = await newInvoice('cota');
  const claimId = db(
    `select o."organisationClaimId" from "Envelope" e join "Team" t on t.id = e."teamId" join "Organisation" o on o.id = t."organisationId" where e.id = '${doc.id}'`,
  );
  const previousQuota = db(
    `select coalesce("documentQuota"::text, 'null') from "OrganisationClaim" where id = '${claimId}'`,
  );

  db(`update "OrganisationClaim" set "documentQuota" = 0 where id = '${claimId}'`);

  try {
    const res = await correct(doc.id);

    assert.ok(!res.ok, `a correção passou com a cota zerada: ${res.text}`);
  } finally {
    db(`update "OrganisationClaim" set "documentQuota" = ${previousQuota} where id = '${claimId}'`);
  }

  assert.equal(
    invoiceRow(
      doc.id,
      `"financeStatus" || '|' || ("supersedeKind" is null) || '|' || ("supersededAt" is null) || '|' || ("supersedeReason" is null)`,
    ),
    'PENDING_APPROVAL|true|true|true',
  );
  assert.deepEqual(successors(doc.id), []);
  assert.equal(auditCount(doc.id, 'REVALLE_COST_CENTER_CHANGED'), 0);
  assert.equal(db(`select "deletedAt" is null from "Envelope" where id = '${doc.id}'`), 't');
});

sessionTest(
  'correção que morreu no meio: 409 no prazo, inclusive para a troca de conta; depois do prazo, retoma com a aprovação de quem corrigiu',
  async () => {
    const mark = (envelopeId, age) =>
      db(
        `update "RevalleInvoiceClassification" set "financeStatus" = 'SUPERSEDED', "supersedeKind" = 'COST_CENTER', "supersededAt" = now() - interval '${age}', "supersededById" = ${adminId}, "supersedeReason" = 'Queda no meio da correção.' where "envelopeId" = '${envelopeId}'`,
      );

    const pending = await newInvoice('retomada-pendente');

    mark(pending.id, '10 seconds');

    for (const res of [await correct(pending.id), await changeAccount(pending.id)]) {
      assert.equal(res.status, 409, res.text);
    }

    assert.deepEqual(successors(pending.id), []);

    mark(pending.id, '10 minutes');

    const pendingV2 = changed(await correct(pending.id));

    assert.equal(invoiceRow(pendingV2, APPROVAL), `APPROVED|${adminId}|true|Fornecedores`);
    assert.equal(invoiceRow(pending.id, '"supersededByEnvelopeId"'), pendingV2);
    assert.equal(invoiceRow(pending.id, '"supersedeReason"'), REASON);
  },
);
