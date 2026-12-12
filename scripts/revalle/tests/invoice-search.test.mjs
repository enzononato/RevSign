// v.41, Task 3: busca nas Notas fiscais (`busca`). Confere:
//   - fornecedor sem acento e sem diferença de maiúscula; número da nota; e-mail do remetente; CNPJ com pontuação (casa a
//     chave de acesso); texto sem resultado devolve zero linhas (não "todas");
//   - `%` e `_` do texto valem como letras (não são curinga);
//   - a planilha (`/notas-fiscais/csv?busca=`) traz as mesmas notas da lista; 1 letra de busca é recusada (400);
//   - o escopo continua valendo: um Financeiro sem a unidade da nota não a acha pela busca; com a unidade, acha.
//
// Sessões: REVSIGN_USER_* (dono das notas), REVSIGN_ADMIN_* (ADMIN) e duas contas novas (Financeiro e sem perfil).

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  createEnvelope,
  db,
  distribute,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  signupColaborador,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Busca-${RUN}-Senha!9`;
const MAILPIT = 'http://localhost:8025/api/v1';
const origin = new URL(BASE_URL).origin;

const ACCOUNTS_CSV = [
  'numero;nome;descricao;tipo',
  '2.1.03;Fornecedores;Compra de mercadorias e insumos a prazo;pagar',
].join('\n');

const SUPPLIER = `Fábrica Ação ${RUN} Ltda`;
const SUPPLIER_TOKEN = `fabrica acao ${RUN}`;
const NUMBER = `NUM${RUN}`;
const CNPJ_DIGITS = `${Math.floor(10_000_000 + Math.random() * 89_999_999)}000195`;
const CNPJ_MASKED = `${CNPJ_DIGITS.slice(0, 2)}.${CNPJ_DIGITS.slice(2, 5)}.${CNPJ_DIGITS.slice(5, 8)}/${CNPJ_DIGITS.slice(8, 12)}-${CNPJ_DIGITS.slice(12)}`;
const ACCESS_KEY = `35261012${CNPJ_DIGITS}5500100001234511234567`;

const tmp = mkdtempSync(path.join(tmpdir(), 'revsign-busca-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let userCookie;
let adminCookie;
let financeOnly;
let outsider;
let note;
let otherNote;
let orgId;

const data = (res) => res.body?.result?.data?.json;

const mailsTo = async (to) =>
  (await fetchIdempotent(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}`, {}, (res) => res.json()))
    .messages ?? [];
const mailBody = (id) => fetchIdempotent(`${MAILPIT}/message/${id}`, {}, (res) => res.json());

const waitFirstMail = async (to, timeoutMs = 40_000) => {
  const deadline = performance.now() + timeoutMs;

  do {
    const [first] = await mailsTo(to);

    if (first) {
      return first;
    }

    await sleep(500);
  } while (performance.now() < deadline);

  return undefined;
};

const newAccount = async (label) => {
  const email = `busca-${label}-${RUN}@revalle.com.br`;
  const created = await signupColaborador({ name: `Busca Teste ${label}`, email, password: PASSWORD });

  assert.ok(created.ok, `cadastro de ${label} falhou (${created.status}): ${await created.text()}`);

  const message = await waitFirstMail(email);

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

  const id = Number(db(`select id from "User" where email = '${email}'`));

  // v.27: conta da empresa sem "Suas unidades" confirmada vai para a tela em toda página logada (a lista, a planilha e o
  // PDF da NF respondiam 302). A tela não é o assunto aqui: a escolha entra confirmada, como em `createConfirmedAccount`.
  db(
    `insert into "RevalleUnitChoice" ("userId", source, "confirmedAt", "standardTeamChosenAt", "updatedAt") values (${id}, 'SELF', now(), now(), now()) on conflict ("userId") do nothing`,
  );

  return {
    email,
    name: `Busca Teste ${label}`,
    id,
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
    `Referência do teste: busca ${variant} ${RUN}`,
    'Valor Total da Nota: R$ 150,00',
  ]) {
    page.drawText(line, { x: 40, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 16;
  }

  const file = path.join(tmp, `danfe-${variant}.pdf`);

  writeFileSync(file, Buffer.from(await doc.save()));

  return file;
};

// NF do usuário comum (conta 2.1.03, centro 101), enviada, com fornecedor, número e chave de acesso gravados na nota.
const newInvoice = async (label, columns) => {
  const email = `busca-${label}-${RUN}@revalle.com.br`;
  const title = `[TESTE NF] busca ${label} ${RUN}`;
  const pdf = await danfe(label);
  const created = await retryCreateOnStaleSocket(() => createEnvelope({ recipients: [{ email }], pdf, title }));

  assert.equal(created.status, 200, created.text);

  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: created.id, costCenter: '101' });

  assert.equal(chosen.status, 200, chosen.text);
  assert.equal((await distribute(created.id)).length, 1);
  db(`update "RevalleInvoiceFile" set ${columns} where "envelopeId" = '${created.id}' and kind = 'NF'`);

  return { id: created.id, title };
};

const todayParam = () => `de=${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date())}`;

const csv = async (cookie, query) =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?${query}&${todayParam()}`,
    { headers: { Cookie: cookie } },
    async (res) => ({
      status: res.status,
      text: Buffer.from(await res.arrayBuffer()).toString('utf8'),
    }),
  );

const csvTitles = (text) =>
  text
    .replace('﻿', '')
    .split('\r\n')
    .filter(Boolean)
    .slice(1)
    .map((line) => line.split(';')[1]);

const search = async (cookie, query) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', {
    perPage: 100,
    query,
    from: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date()),
  });

  assert.equal(res.status, 200, res.text);

  return data(res).data.map((row) => row.title);
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie || !note) {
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

  const imported = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.adminImportAccounts', { csv: ACCOUNTS_CSV });

  assert.equal(imported.status, 200, imported.text);
  db('delete from "RateLimit"');

  financeOnly = await newAccount('financeiro');
  outsider = await newAccount('terceiro');

  const marked = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: financeOnly.id,
    member: true,
  });

  assert.equal(marked.status, 200, marked.text);

  note = await newInvoice(
    'principal',
    `"supplierName" = '${SUPPLIER}', "invoiceNumber" = '${NUMBER}', "accessKeys" = ARRAY['${ACCESS_KEY}']::text[]`,
  );
  otherNote = await newInvoice('curinga', `"supplierName" = 'Outro ${RUN} 100% de_fato', "invoiceNumber" = '1'`);

  orgId = db(
    `select t."organisationId" from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${note.id}'`,
  );
  db(`delete from "RevalleUnitScope" where "userId" = ${financeOnly.id}`);
});

after(() => {
  if (financeOnly) {
    db(`delete from "RevalleUnitScope" where "userId" = ${financeOnly.id}`);
    db(`delete from "RevalleFinanceMember" where "userId" = ${financeOnly.id}`);
  }
});

sessionTest('busca por fornecedor ignora acento e maiúscula', async () => {
  for (const query of [SUPPLIER_TOKEN, SUPPLIER_TOKEN.toUpperCase(), `FÁBRICA AÇÃO ${RUN}`]) {
    const titles = await search(adminCookie, query);

    assert.ok(titles.includes(note.title), query);
    assert.ok(!titles.includes(otherNote.title), query);
  }
});

sessionTest('busca por número da nota e pelo e-mail do remetente', async () => {
  assert.deepEqual(await search(adminCookie, NUMBER.toLowerCase()), [note.title]);
  assert.ok((await search(adminCookie, user.email.toUpperCase())).includes(note.title));
  assert.ok((await search(userCookie, user.email)).includes(otherNote.title));
});

sessionTest('busca por CNPJ com pontuação acha a chave de acesso; sem pontuação também', async () => {
  assert.deepEqual(await search(adminCookie, CNPJ_MASKED), [note.title]);
  assert.deepEqual(await search(adminCookie, CNPJ_DIGITS), [note.title]);
  assert.deepEqual(await search(adminCookie, ACCESS_KEY), [note.title]);
});

sessionTest('texto sem resultado devolve zero; `%` e `_` não são curinga', async () => {
  assert.deepEqual(await search(adminCookie, `nao-existe-${RUN}`), []);
  assert.deepEqual(await search(adminCookie, '%%'), []);
  assert.deepEqual(await search(adminCookie, `outro ${RUN} 100% de_fato`), [otherNote.title]);
  assert.deepEqual(await search(adminCookie, `outro ${RUN} 100_ de%fato`), []);
});

sessionTest('a planilha com `busca` traz as mesmas notas da lista; 1 letra é recusada', async () => {
  for (const query of [SUPPLIER_TOKEN, NUMBER, CNPJ_MASKED, `nao-existe-${RUN}`]) {
    const res = await csv(adminCookie, `busca=${encodeURIComponent(query)}`);

    assert.equal(res.status, 200, query);
    assert.deepEqual(csvTitles(res.text).sort(), (await search(adminCookie, query)).sort(), query);
  }

  const tooShort = await csv(adminCookie, 'busca=a');

  assert.equal(tooShort.status, 400);
});

sessionTest('o escopo vale na busca: Financeiro de fora e quem não tem perfil não acham a nota', async () => {
  assert.deepEqual(await search(financeOnly.cookie, SUPPLIER_TOKEN), []);
  assert.deepEqual(await search(outsider.cookie, SUPPLIER_TOKEN), []);
  assert.deepEqual(csvTitles((await csv(financeOnly.cookie, `busca=${encodeURIComponent(SUPPLIER_TOKEN)}`)).text), []);

  db(
    `insert into "RevalleUnitScope" ("userId", "organisationId") values (${financeOnly.id}, '${orgId}') on conflict do nothing`,
  );

  assert.deepEqual(await search(financeOnly.cookie, SUPPLIER_TOKEN), [note.title]);
});
