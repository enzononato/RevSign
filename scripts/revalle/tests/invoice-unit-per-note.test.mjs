// v.50: cada nota do envio fica com a sua unidade (revenda), pelo CNPJ da Revalle no texto dela.
//   - um envio com duas notas, uma de Alagoinhas (CNPJ com pontuação) e outra de Serrinha (sem pontuação), sai de um time
//     de outra unidade (a de teste do REVSIGN_API_TOKEN): cada nota ganha a unidade dela (`unitOrganisationId`) e o
//     diálogo de envio mostra "Unidade desta nota" (`otherUnitName`);
//   - a fila e o contador de cada Financeiro (escopo só de Alagoinhas, ou só de Serrinha) mostram só a nota da unidade
//     dele; a lista mostra a revenda de cada nota (`unitName`);
//   - aprovar e o cartão do Financeiro conferem a unidade DAQUELA nota: o outro Financeiro leva 404 "Nota fiscal não
//     encontrada.", mesmo sendo destinatário do documento; o de Alagoinhas aprova a dele;
//   - a página da nota abre para os dois, e a nota da outra unidade aparece com "quem aprova é o Financeiro de lá";
//   - o filtro "Revenda": opções por perfil (admin todas, Financeiro as suas, remetente nenhuma), a unidade de fora do
//     escopo é ignorada, e a planilha respeita o filtro e traz a coluna `revenda` no fim;
//   - "Mudar de unidade" (admin) apaga a unidade de cada nota: as duas passam a ser da unidade escolhida.
//
// Montagem: as 7 unidades e os times padrão (`ensureStandardTeams`); Alagoinhas e Serrinha precisam ligar a uma unidade só
// cada (pelo nome ou pela chave do RH). Contas do Financeiro novas (no banco, ver account-helpers.mjs), com o escopo por
// SQL (`disableLegacyUnitScope`). A IA não é usada na escolha (conta e centro à mão). Nenhuma chamada ao Gemini de verdade.
// O preenchimento da subida (`backfillInvoiceFileUnits`) não é coberto aqui: precisa reiniciar o app.
//
// Sessões: REVSIGN_USER_* (dono do REVSIGN_API_TOKEN) e REVSIGN_ADMIN_*.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import { sessionFor } from './account-helpers.mjs';
import {
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  db,
  disableLegacyUnitScope,
  ensureInvoiceAccounts,
  ensureStandardTeams,
  fetchIdempotent,
  invoicePdfFile,
  payInvoices, // v.61
  retryCreateOnStaleSocket,
  signIn,
  standardTeamOf,
  trpcAs,
} from './helpers.mjs';

disableLegacyUnitScope();

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOT_FOUND = 'Nota fiscal não encontrada.';

const data = (res) => res.body?.result?.data?.json;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
const flat = (text) => (text ?? '').replace(/\s+/g, ' ');

let userCookie;
let adminCookie;
const fx = { units: {}, finance: {}, items: {} };

// A unidade de uma das 7 pelo nome da cidade (ou o código "RV-AL" na chave do RH): a única unidade ligada a ela (como
// `findUnitCompany`). Duas = a detecção não sabe qual (o teste para com a explicação).
const unitByCity = (city, code) => {
  const word = `'(^| )${city.toLowerCase()}$'`;
  const rows = db(
    `select u."organisationId" || '|' || o.name from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where lower(o.name) ~ ${word} or lower(u."hrUnitName") ~ ${word} or upper(u."hrUnitName") ~ 'RV[- ]?${code}$'`,
  )
    .split('\n')
    .filter(Boolean);

  assert.equal(rows.length, 1, `esperava uma unidade só ligada a ${city}, achei ${rows.length}: ${rows.join(', ')}`);

  const [organisationId, name] = rows[0].split('|');

  return { organisationId, name };
};

const fileColumn = (envelopeItemId, column) =>
  db(`select coalesce("${column}"::text, '-') from "RevalleInvoiceFile" where "envelopeItemId" = '${envelopeItemId}'`);

const loadItems = (envelopeId) =>
  Object.fromEntries(
    db(`select title || '|' || id from "EnvelopeItem" where "envelopeId" = '${envelopeId}' order by "order"`)
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('|')),
  );

const pendingFinance = async (cookie) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.pendingCounts');

  assert.equal(res.status, 200, res.text);

  return data(res).finance;
};

// As linhas (notas) do envio na lista de quem pede, com os filtros dados (enviadas hoje).
const rowsOf = async (cookie, envelopeId, filters = {}) => {
  const rows = [];

  for (let page = 1; page <= 50; page += 1) {
    const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', {
      from: today(),
      perPage: 100,
      page,
      ...filters,
    });

    assert.equal(res.status, 200, res.text);

    const body = data(res);

    rows.push(...body.data.filter((row) => row.id === envelopeId));

    if (page >= body.totalPages) {
      break;
    }
  }

  return rows;
};

const approve = (cookie, envelopeItemId) =>
  trpcAs(cookie, 'mutation', 'revalle.finance.approve', { envelopeId: fx.envelopeId, envelopeItemId });

const page = (cookie) =>
  fetchIdempotent(`${BASE_URL}/notas-fiscais/${fx.envelopeId}`, { headers: { Cookie: cookie } }, async (res) => ({
    status: res.status,
    text: await res.text(),
  }));

const csv = (cookie, query) =>
  fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?de=${today()}&${query}`,
    { headers: { Cookie: cookie } },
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

    await fn();
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);
  await ensureInvoiceAccounts(adminCookie);
  await ensureStandardTeams(adminCookie);

  fx.units.AL = unitByCity('Alagoinhas', 'AL');
  fx.units.SE = unitByCity('Serrinha', 'SE');

  // Um Financeiro de cada unidade. O de Alagoinhas também assina o documento (destinatário).
  for (const key of ['AL', 'SE']) {
    const email = `v50-unidade-fin-${key.toLowerCase()}-${RUN}@revalle.com.br`;
    const cookie = await sessionFor(email);
    const id = Number(db(`select id from "User" where email = '${email}'`));
    const member = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
      userId: id,
      member: true,
    });

    assert.equal(member.status, 200, member.text);
    db(`delete from "RevalleUnitScope" where "userId" = ${id}`);
    db(`insert into "RevalleUnitScope" ("userId", "organisationId") values (${id}, '${fx.units[key].organisationId}')`);
    fx.finance[key] = { email, cookie, id };
  }

  fx.pendingBefore = {
    AL: await pendingFinance(fx.finance.AL.cookie),
    SE: await pendingFinance(fx.finance.SE.cookie),
  };

  // As duas notas, cada uma com o CNPJ de uma revenda como destinatária (Alagoinhas com pontuação, Serrinha sem).
  const files = [
    invoicePdfFile({
      variant: 'nf-alagoinhas',
      extraLines: ['Destinatario: REVENDA REVALLE AGRESTE DA BAHIA LTDA', 'CNPJ 54.677.520/0001-62', RUN],
    }),
    invoicePdfFile({
      variant: 'nf-serrinha',
      extraLines: ['Destinatario: REVENDA REVALLE AGRESTE DA BAHIA LTDA', 'CNPJ 54677520000243', RUN],
    }),
  ];
  const signers = [fx.finance.AL.email, `v50-unidade-assina-${RUN}@revalle.com.br`];
  const form = new FormData();

  form.append(
    'payload',
    JSON.stringify({
      title: `[TESTE NF] unidade por nota ${RUN}`,
      type: 'DOCUMENT',
      meta: { distributionMethod: 'NONE' },
      recipients: signers.map((email) => ({
        role: 'SIGNER',
        name: 'Teste',
        email,
        fields: files.map((_, identifier) => ({
          type: 'SIGNATURE',
          identifier,
          page: 1,
          positionX: 10,
          positionY: 80,
          width: 30,
          height: 8,
        })),
      })),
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
  fx.envelopeId = created.body.id;
  db(`delete from "RateLimit" where action like 'revalle.invoice%'`);

  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: fx.envelopeId });

  assert.equal(classified.status, 200, classified.text);
  fx.classified = data(classified);

  const items = loadItems(fx.envelopeId);

  fx.items.AL = items['nf-alagoinhas.pdf'];
  fx.items.SE = items['nf-serrinha.pdf'];

  for (const envelopeItemId of [fx.items.AL, fx.items.SE]) {
    const account = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setChoice', {
      envelopeId: fx.envelopeId,
      envelopeItemId,
      choice: { code: '2.1.03' },
    });

    assert.equal(account.status, 200, account.text);

    const center = await trpcAs(userCookie, 'mutation', 'revalle.invoice.setCostCenter', {
      envelopeId: fx.envelopeId,
      envelopeItemId,
      code: '101',
    });

    assert.equal(center.status, 200, center.text);
  }

  // v.61: a forma de pagamento de cada nota.
  assert.equal((await payInvoices({ cookie: userCookie, envelopeId: fx.envelopeId })).status, 200);

  const sent = await api('POST', '/envelope/distribute', { envelopeId: fx.envelopeId });

  assert.equal(sent.status, 200, sent.text);
});

after(async () => {
  if (!adminCookie) {
    return;
  }

  for (const account of Object.values(fx.finance)) {
    await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', { userId: account.id, member: false });
    db(`delete from "RevalleUnitScope" where "userId" = ${account.id}`);
  }
});

sessionTest('cada nota ganha a unidade pelo CNPJ dela, e o diálogo de envio mostra', async () => {
  assert.equal(fileColumn(fx.items.AL, 'unitOrganisationId'), fx.units.AL.organisationId);
  assert.equal(fileColumn(fx.items.SE, 'unitOrganisationId'), fx.units.SE.organisationId);

  const byItem = Object.fromEntries(fx.classified.documents.map((doc) => [doc.envelopeItemId, doc]));

  assert.deepEqual(
    fx.classified.documents.map((doc) => doc.kind),
    ['NF', 'NF'],
  );
  assert.equal(byItem[fx.items.AL].otherUnitName, fx.units.AL.name);
  assert.equal(byItem[fx.items.SE].otherUnitName, fx.units.SE.name);
});

sessionTest('fila, contador e lista: cada Financeiro só com a nota da unidade dele', async () => {
  const queueAL = await rowsOf(fx.finance.AL.cookie, fx.envelopeId, { finance: 'pendentes' });
  const queueSE = await rowsOf(fx.finance.SE.cookie, fx.envelopeId, { finance: 'pendentes' });

  assert.deepEqual(
    queueAL.map((row) => row.envelopeItemId),
    [fx.items.AL],
  );
  assert.deepEqual(
    queueSE.map((row) => row.envelopeItemId),
    [fx.items.SE],
  );
  assert.equal(queueAL[0].unitName, fx.units.AL.name);
  assert.equal(queueSE[0].unitName, fx.units.SE.name);

  assert.equal(await pendingFinance(fx.finance.AL.cookie), fx.pendingBefore.AL + 1);
  assert.equal(await pendingFinance(fx.finance.SE.cookie), fx.pendingBefore.SE + 1);

  // Fora da fila: o de Serrinha (que não assina) continua só com a dele.
  const listSE = await rowsOf(fx.finance.SE.cookie, fx.envelopeId);

  assert.deepEqual(
    listSE.map((row) => row.envelopeItemId),
    [fx.items.SE],
  );

  // O admin vê as duas, cada uma com a sua revenda.
  const listAdmin = await rowsOf(adminCookie, fx.envelopeId);

  assert.deepEqual(Object.fromEntries(listAdmin.map((row) => [row.envelopeItemId, row.unitName])), {
    [fx.items.AL]: fx.units.AL.name,
    [fx.items.SE]: fx.units.SE.name,
  });
});

sessionTest('aprovar confere a unidade da nota: o outro Financeiro leva 404, mesmo assinando', async () => {
  const seOnAL = await approve(fx.finance.SE.cookie, fx.items.AL);

  assert.equal(seOnAL.status, 404, seOnAL.text);
  assert.ok(seOnAL.text.includes(NOT_FOUND), seOnAL.text);

  // O de Alagoinhas é destinatário do documento, e mesmo assim a nota de Serrinha não é dele.
  const alOnSE = await approve(fx.finance.AL.cookie, fx.items.SE);

  assert.equal(alOnSE.status, 404, alOnSE.text);
  assert.ok(alOnSE.text.includes(NOT_FOUND), alOnSE.text);

  const card = await trpcAs(fx.finance.AL.cookie, 'query', 'revalle.finance.get', {
    envelopeId: fx.envelopeId,
    envelopeItemId: fx.items.SE,
  });

  assert.equal(card.status, 404, card.text);

  const ok = await approve(fx.finance.AL.cookie, fx.items.AL);

  assert.equal(ok.status, 200, ok.text);
  assert.equal(data(ok).approved, true);
  assert.notEqual(fileColumn(fx.items.AL, 'approvedAt'), '-');
  assert.equal(fileColumn(fx.items.SE, 'approvedAt'), '-');
});

sessionTest('a página da nota abre para os dois; a nota da outra unidade só para ver', async () => {
  const pageAL = await page(fx.finance.AL.cookie);
  const pageSE = await page(fx.finance.SE.cookie);

  assert.equal(pageAL.status, 200);
  assert.equal(pageSE.status, 200);
  assert.ok(
    flat(pageAL.text).includes(`Nota da unidade ${fx.units.SE.name}: quem aprova é o Financeiro de lá.`),
    'o de Alagoinhas não viu o aviso da nota de Serrinha',
  );
  assert.ok(
    flat(pageSE.text).includes(`Nota da unidade ${fx.units.AL.name}: quem aprova é o Financeiro de lá.`),
    'o de Serrinha não viu o aviso da nota de Alagoinhas',
  );
});

// v.62: a chave PIX inteira é por NOTA: o Financeiro de Alagoinhas (que também assina o envio) vê inteira só a nota
// dele; a de Serrinha sai mascarada na lista (com o lançamento escondido), na página e na planilha.
sessionTest('v.62: a chave PIX inteira só nas notas da revenda do Financeiro', async () => {
  const FULL = '11.222.333/0001-81';
  const MASKED = '11.***.***/****-81';
  const RAW = '11222333000181';

  const keyOf = (body, itemId) => body.documents.find((doc) => doc.envelopeItemId === itemId)?.payment?.pixKey;

  // O estado da nota (revalle.invoice.get) só abre para quem pode abrir o documento no time (o Financeiro usa a página):
  // depois do envio, o remetente vê as duas mascaradas e o admin, as duas inteiras. O escopo por nota do Financeiro no
  // estado está no Vitest (`pix-visibility.test.ts`).
  const owner = data(await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: fx.envelopeId }));

  assert.equal(keyOf(owner, fx.items.AL), MASKED, 'o remetente, depois do envio: mascarada');
  assert.equal(keyOf(owner, fx.items.SE), MASKED);

  const byAdmin = data(await trpcAs(adminCookie, 'query', 'revalle.invoice.get', { envelopeId: fx.envelopeId }));

  assert.equal(keyOf(byAdmin, fx.items.SE), RAW, 'o admin: inteira');

  const rows = Object.fromEntries(
    (await rowsOf(fx.finance.AL.cookie, fx.envelopeId)).map((row) => [row.envelopeItemId, row]),
  );

  assert.equal(rows[fx.items.AL]?.payment.pixKey, FULL);
  assert.equal(rows[fx.items.SE]?.payment.pixKey, MASKED, 'a nota de Serrinha (ele só assina): mascarada');
  assert.ok(rows[fx.items.AL]?.launch, 'o lançamento da nota dele aparece');
  assert.equal(rows[fx.items.SE]?.launch, null, 'o lançamento da nota de outra revenda não aparece');

  const pageAL = flat((await page(fx.finance.AL.cookie)).text);

  assert.ok(pageAL.includes(FULL) && pageAL.includes(MASKED), 'a página: inteira na dele, mascarada na outra');

  const sheet = await csv(fx.finance.AL.cookie, '');

  assert.equal(sheet.status, 200, sheet.text);

  const mine = sheet.text.split('\r\n').filter((line) => line.startsWith(`${fx.envelopeId};`));

  assert.equal(mine.length, 2, sheet.text.slice(0, 500));
  assert.equal(mine.filter((line) => line.includes(FULL)).length, 1, 'a planilha: inteira só uma');
  assert.equal(mine.filter((line) => line.includes(MASKED)).length, 1, 'a planilha: a outra mascarada');
});

sessionTest('filtro "Revenda": opções por perfil, unidade de fora ignorada, planilha com a coluna', async () => {
  const optionsOf = async (cookie) => {
    const res = await trpcAs(cookie, 'query', 'revalle.invoice.unitOptions');

    assert.equal(res.status, 200, res.text);

    return data(res).units.map((unit) => unit.id);
  };

  const adminOptions = await optionsOf(adminCookie);

  assert.ok(adminOptions.includes(fx.units.AL.organisationId) && adminOptions.includes(fx.units.SE.organisationId));
  assert.deepEqual(await optionsOf(fx.finance.SE.cookie), [fx.units.SE.organisationId]);
  assert.deepEqual(await optionsOf(userCookie), []);

  // Admin: só Alagoinhas.
  const adminAL = await rowsOf(adminCookie, fx.envelopeId, { units: [fx.units.AL.organisationId] });

  assert.deepEqual(
    adminAL.map((row) => row.envelopeItemId),
    [fx.items.AL],
  );

  // O de Serrinha pedindo as duas: Alagoinhas cai (nunca amplia), fica só a dele.
  const seBoth = await rowsOf(fx.finance.SE.cookie, fx.envelopeId, {
    units: [fx.units.AL.organisationId, fx.units.SE.organisationId],
  });

  assert.deepEqual(
    seBoth.map((row) => row.envelopeItemId),
    [fx.items.SE],
  );

  const sheet = await csv(adminCookie, `revenda=${fx.units.AL.organisationId}`);

  assert.equal(sheet.status, 200, sheet.text);

  const lines = sheet.text.replace(/^﻿/, '').split('\r\n');

  assert.ok(
    lines[0].endsWith(
      ';motivo_cancelamento;revenda;descricao;forma_pagamento;chave_pix;vencimento;lancamento;lancada_em;lancada_por',
    ),
    lines[0],
  );

  const mine = lines.filter((line) => line.startsWith(`${fx.envelopeId};`));

  assert.equal(mine.length, 1, 'a planilha filtrada tem só a nota de Alagoinhas do envio');
  // v.61: depois de `revenda` e `descricao` (vazia) vêm as 6 colunas da forma de pagamento e do lançamento.
  const cells = mine[0].split(';');

  assert.deepEqual(cells.slice(-8, -6), [fx.units.AL.name, ''], mine[0]);
  assert.equal(cells.at(-6), 'PIX', mine[0]);
});

sessionTest(
  'cancelar o envio misto: o Financeiro de uma revenda leva 403 (o cancelamento pegaria a nota da outra)',
  async () => {
    const refused = await trpcAs(fx.finance.AL.cookie, 'mutation', 'revalle.finance.cancel', {
      envelopeId: fx.envelopeId,
      reason: 'Teste: cancelar envio com notas de duas revendas',
    });

    assert.equal(refused.status, 403, refused.text);
    assert.ok(refused.text.includes('notas de outras revendas'), refused.text);
    assert.equal(
      db(`select "cancelledAt" is null from "RevalleInvoiceClassification" where "envelopeId" = '${fx.envelopeId}'`),
      't',
    );
  },
);

sessionTest('"Mudar de unidade" (admin) vence a unidade de cada nota', async () => {
  const target = standardTeamOf(
    db(`select "hrUnitName" from "RevalleUnit" where "organisationId" = '${fx.units.SE.organisationId}'`),
    'Financeiro',
  );
  const moved = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.moveUnit', {
    envelopeId: fx.envelopeId,
    teamId: target.teamId,
    reason: 'Teste v.50: as duas notas ficam em Serrinha.',
  });

  assert.equal(moved.status, 200, moved.text);
  assert.equal(fileColumn(fx.items.AL, 'unitOrganisationId'), fx.units.SE.organisationId);
  assert.equal(fileColumn(fx.items.SE, 'unitOrganisationId'), fx.units.SE.organisationId);

  // As duas são de Serrinha agora: o de Serrinha vê as duas; o de Alagoinhas fica fora da fila.
  const listSE = await rowsOf(fx.finance.SE.cookie, fx.envelopeId);

  assert.deepEqual(listSE.map((row) => row.envelopeItemId).sort(), [fx.items.AL, fx.items.SE].sort());
  assert.ok(listSE.every((row) => row.unitName === fx.units.SE.name));
  assert.deepEqual(await rowsOf(fx.finance.AL.cookie, fx.envelopeId, { finance: 'pendentes' }), []);
});
