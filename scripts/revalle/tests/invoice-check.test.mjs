// v.29: "Conferência da nota". Nível 1: as conferências automáticas (chave, número × chave, CNPJ do emitente na Receita,
// fornecedor × razão social, Revalle como destinatária) gravadas quando a nota é classificada e lida (num job, sem Gemini
// novo). Nível 2: "Conferir na Receita" marcado pelo Financeiro (válida / problema com motivo), com histórico e evento.
//
//   - conferências gravadas ao classificar, com a consulta do CNPJ no servidor FALSO (nunca a BrasilAPI de verdade);
//   - CNPJ baixado gera atenção; Revalle ausente gera atenção (só com NEXT_PRIVATE_REVALLE_COMPANY_CNPJS no app);
//   - marcar "conferida: válida/problema": Financeiro sim (pode refazer, o histórico guarda), quem assina 403, Financeiro
//     fora do escopo 404; "problema" sem motivo 400; "outro" sem detalhe 400;
//   - o alerta na aprovação (o cartão do Financeiro traz o motivo) e a aprovação não é bloqueada;
//   - a marca na lista e na planilha, e o filtro "Com atenção na conferência" (`conferencia=atencao`);
//   - o evento REVALLE_INVOICE_RECEITA_CHECKED no histórico do documento;
//   - a página: quem assina vê só a marca resumida; o Financeiro vê as conferências e os botões;
//   - v.31: a nota sem chave diz isso numa frase só, sem as linhas "—" que não se aplicam;
//   - "Conferir de novo": Financeiro sim, quem assina 403.
//
// A IA e a consulta de CNPJ são o servidor falso (scripts/revalle/tests/fake-gemini.mjs, subido com
// revalle/deploy/compose.test.yml): o app precisa de NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL=http://fake-gemini:8787/cnpj/v1
// (a guarda de helpers.mjs para a suíte antes, senão). Sem o servidor falso, os casos são pulados.
//
// Sessões: REVSIGN_USER_* (dono do REVSIGN_API_TOKEN) e REVSIGN_ADMIN_* (importa a lista de contas e marca os perfis).
// Cria três contas a cada execução (Financeiro, Financeiro sem unidade e quem assina). Este teste SUBSTITUI a lista de
// contas da stack local (2.1.03 e 3.1.01) e apaga os limites `RateLimit`.

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import {
  appContainerEnv,
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  fetchIdempotent,
  invoicePdfFile,
  makeAccessKey,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpcAs,
} from './helpers.mjs';

// Para antes de criar qualquer NF se o app puder chamar o Gemini ou a BrasilAPI de verdade. Ver helpers.mjs.
assertNoPaidGeminiCalls();

const FAKE_URL = (process.env.REVSIGN_FAKE_GEMINI_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Confere-${RUN}-Senha1`;
const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const ACCOUNTS_CSV = [
  'numero;nome;descricao;tipo',
  '2.1.03;Fornecedores;Compra de mercadorias e insumos a prazo;pagar',
  '3.1.01;Serviços de terceiros;Serviços tomados de pessoa jurídica;pagar',
].join('\n');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const data = (res) => res.body?.result?.data?.json;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
const formatCnpj = (cnpj) => cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

// Os CNPJs da Revalle configurados no app (a mesma leitura do app: com ou sem pontuação, separados por vírgula).
const companyCnpjs = () =>
  appContainerEnv('NEXT_PRIVATE_REVALLE_COMPANY_CNPJS')
    .split(/[,;\s]+/)
    .map((part) => part.replace(/[.\-/]/g, ''))
    .filter((part) => /^\d{14}$/.test(part));

let userCookie;
let adminCookie;
let finance;
let outsider;
let signer;
let fakeUp = false;
let revalleCnpj = null;

const fake = async (route, body) => {
  const res = await fetch(`${FAKE_URL}${route}`, body ? { method: 'POST', body: JSON.stringify(body) } : {});

  assert.equal(res.status, 200, `fake ${route}: ${res.status}`);

  return res.json();
};

// CNPJ de emitente novo (válido) a cada nota: o cache de 7 dias do app não mistura os casos.
const newIssuerCnpj = () => makeAccessKey().slice(6, 20);

// Rascunho de NF pela API, classificado, com a IA falsa lendo o número da chave e o fornecedor dado.
const draftNf = async (label, { cnpj = newIssuerCnpj(), supplier = 'Fornecedor_Falso_LTDA', extraLines = [] } = {}) => {
  const accessKey = makeAccessKey({ cnpj });
  const title = `[TESTE NF] conferência ${label} ${RUN}`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: signer.email, name: signer.name }],
      pdf: invoicePdfFile({
        variant: `conferencia-${label}`,
        accessKey,
        markers: { conta: '2.1.03', numero: String(Number(accessKey.slice(25, 34))), fornecedor: supplier },
        extraLines,
      }),
      title,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: created.id });

  assert.equal(classified.status, 200, classified.text);
  assert.equal(data(classified).isInvoice, 'YES', `${label}: ${classified.text.slice(0, 300)}`);

  return { id: created.id, title, label, accessKey, cnpj };
};

// A conferência gravada da nota única do envio, depois que o job termina.
const settledCheck = async (envelopeId, timeoutMs = 45_000) => {
  const deadline = performance.now() + timeoutMs;
  const read = () =>
    db(
      `select coalesce(c.status::text, '') || '|' || coalesce(c.items::text, '') from "RevalleInvoiceCheck" c join "RevalleInvoiceFile" f on f.id = c."invoiceFileId" where f."envelopeId" = '${envelopeId}' and f.kind = 'NF'`,
    );
  let raw = read();

  while ((raw === '' || raw.startsWith('PENDING|') || raw.endsWith('|')) && performance.now() < deadline) {
    // A tela pede a conferência quando a leitura da IA termina; o `get` também a pede (job perdido).
    await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId });
    await sleep(700);
    raw = read();
  }

  const [status, ...rest] = raw.split('|');

  assert.ok(status && status !== 'PENDING', `${envelopeId}: a conferência não terminou (${raw})`);

  const items = JSON.parse(rest.join('|'));

  return { status, items: Object.fromEntries(items.map((item) => [item.code, item])) };
};

const sendNf = async (doc) => {
  const chosen = await chooseInvoice({ cookie: userCookie, envelopeId: doc.id });

  assert.equal(chosen.status, 200, chosen.text);

  await distribute(doc.id);
  assert.equal(db(`select status from "Envelope" where id = '${doc.id}'`), 'PENDING');

  return doc;
};

const markReceita = (cookie, envelopeId, input) =>
  trpcAs(cookie, 'mutation', 'revalle.invoice.markReceita', { envelopeId, ...input });

const findRows = async (cookie, filters = {}) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', { from: today(), perPage: 100, ...filters });

  assert.equal(res.status, 200, res.text);

  return data(res).data;
};

const csvCells = async (cookie, envelopeId, query = '') => {
  const res = await fetchIdempotent(
    `${BASE_URL}/notas-fiscais/csv?de=${today()}${query}`,
    { headers: { Cookie: cookie } },
    async (r) => ({
      status: r.status,
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await r.arrayBuffer()),
    }),
  );

  assert.equal(res.status, 200, res.text.slice(0, 300));

  const [header, ...lines] = res.text.slice(1).split('\r\n').filter(Boolean);
  const line = lines.find((candidate) => candidate.startsWith(`${envelopeId};`));

  return { header: header.split(';'), cells: line?.split(';') ?? null };
};

const pageHtml = (cookie, envelopeId) =>
  fetchIdempotent(`${BASE_URL}/notas-fiscais/${envelopeId}`, { headers: { Cookie: cookie } }, async (res) => ({
    status: res.status,
    text: await res.text(),
  }));

const checkTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão (REVSIGN_USER_*, REVSIGN_ADMIN_*) não informadas');

      return;
    }

    if (!fakeUp) {
      t.skip(`servidor falso não responde em ${FAKE_URL}: suba a stack com compose.test.yml`);

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  fakeUp = await fetch(`${FAKE_URL}/__health`)
    .then((res) => res.ok)
    .catch(() => false);

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);

  const imported = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.adminImportAccounts', { csv: ACCOUNTS_CSV });

  assert.equal(imported.status, 200, imported.text);
  db('delete from "RateLimit"');

  finance = await createConfirmedAccount({
    email: `confere-fin-${RUN}@revalle.com.br`,
    name: 'Financeiro Conferência',
    password: PASSWORD,
  });
  outsider = await createConfirmedAccount({
    email: `confere-fora-${RUN}@revalle.com.br`,
    name: 'Financeiro Sem Unidade',
    password: PASSWORD,
  });
  signer = await createConfirmedAccount({
    email: `confere-assina-${RUN}@revalle.com.br`,
    name: 'Assina Conferência',
    password: PASSWORD,
  });

  // `adminSetMember` dá a quem vira Financeiro todas as unidades (só nos testes, helpers.mjs); o de fora perde todas.
  for (const account of [finance, outsider]) {
    const marked = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
      userId: account.id,
      member: true,
    });

    assert.equal(marked.status, 200, marked.text);
  }

  db(`delete from "RevalleUnitScope" where "userId" = ${outsider.id}`);

  revalleCnpj = companyCnpjs()[0] ?? null;

  if (fakeUp) {
    await fake('/__reset', {});
    await fake('/__cnpj-reset', {});
  }
});

after(async () => {
  for (const account of [finance, outsider]) {
    if (account) {
      db(`delete from "RevalleFinanceMember" where "userId" = ${account.id}`);
      db(`delete from "RevalleUnitScope" where "userId" = ${account.id}`);
    }
  }

  if (fakeUp) {
    await fake('/__cnpj-reset', {}).catch(() => undefined);
  }
});

const fixtures = {};

checkTest(
  'conferências gravadas ao classificar: chave, número, CNPJ ativo e fornecedor; consulta no servidor falso',
  async () => {
    const extraLines = revalleCnpj ? [`Destinatario: REVALLE   CNPJ ${formatCnpj(revalleCnpj)}`] : [];

    fixtures.ok = await draftNf('ok', { extraLines });

    const { status, items } = await settledCheck(fixtures.ok.id);

    assert.equal(items.ACCESS_KEY.result, 'OK');
    assert.equal(items.ACCESS_KEY.model, '55');
    assert.equal(items.NUMBER.result, 'OK', JSON.stringify(items.NUMBER));
    assert.equal(items.ISSUER.result, 'OK', JSON.stringify(items.ISSUER));
    assert.equal(items.ISSUER.legalName, 'FORNECEDOR FALSO LTDA');
    assert.equal(items.SUPPLIER_NAME.result, 'OK');

    if (revalleCnpj) {
      assert.equal(items.RECIPIENT.result, 'OK');
      assert.equal(items.RECIPIENT.cnpj, revalleCnpj);
      assert.equal(status, 'OK');
    } else {
      assert.equal(items.RECIPIENT.result, 'NONE');
      assert.equal(items.RECIPIENT.reason, 'NOT_CONFIGURED');
      assert.equal(status, 'INCOMPLETE');
    }

    // Um job só por conferência, por mais que a tela peça o estado (as consultas repetidas não disparam outro).
    for (let i = 0; i < 3; i += 1) {
      await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: fixtures.ok.id });
    }

    assert.equal(
      db(
        `select count(*) from "BackgroundJob" j join "RevalleInvoiceFile" f on f.id = j.payload->>'invoiceFileId' where j."jobId" = 'internal.revalle-invoice-check' and f."envelopeId" = '${fixtures.ok.id}'`,
      ),
      '1',
    );

    // A consulta foi ao servidor falso, com o CNPJ da chave, e ficou no cache (7 dias).
    const consulted = (await fake('/__cnpj-calls')).map((call) => call.cnpj);

    assert.ok(consulted.includes(fixtures.ok.cnpj), `o CNPJ do emitente não foi consultado: ${consulted.join(',')}`);
    assert.equal(db(`select situation from "RevalleCnpjCache" where cnpj = '${fixtures.ok.cnpj}'`), 'ATIVA');
  },
);

checkTest('CNPJ baixado na Receita gera atenção; fornecedor de outro dono também', async () => {
  const cnpj = newIssuerCnpj();

  await fake('/__cnpj', { cnpj, situacao: 'BAIXADA', razaoSocial: 'TRANSPORTADORA RAPIDA LTDA' });

  fixtures.closed = await draftNf('baixada', { cnpj, supplier: 'Padaria_Pao_Quente' });

  const { status, items } = await settledCheck(fixtures.closed.id);

  assert.equal(status, 'ATTENTION');
  assert.equal(items.ISSUER.result, 'WARN');
  assert.equal(items.ISSUER.situation, 'BAIXADA');
  assert.equal(items.SUPPLIER_NAME.result, 'WARN');
});

checkTest('Revalle ausente no texto da nota gera atenção', async (t) => {
  if (!revalleCnpj) {
    t.skip('NEXT_PRIVATE_REVALLE_COMPANY_CNPJS vazio no app: defina um CNPJ válido no compose.test.yml');

    return;
  }

  fixtures.noRevalle = await draftNf('sem-revalle');

  const { status, items } = await settledCheck(fixtures.noRevalle.id);

  assert.equal(items.RECIPIENT.result, 'WARN');
  assert.equal(status, 'ATTENTION');
});

checkTest(
  'consulta sem resposta: "—", conferência incompleta, fora do cache e tentada de novo depois de 1 hora',
  async () => {
    const cnpj = newIssuerCnpj();

    await fake('/__cnpj', { cnpj, status: 500 });

    // Com a Revalle no texto (quando configurada), o único item sem resposta é o da consulta: a nota fica incompleta.
    const extraLines = revalleCnpj ? [`Destinatario: REVALLE   CNPJ ${formatCnpj(revalleCnpj)}`] : [];
    const doc = await draftNf('sem-resposta', { cnpj, extraLines });
    const { status, items } = await settledCheck(doc.id);
    const checkRow = () =>
      db(
        `select c.status::text || '|' || c."lookupFailed" || '|' || c.attempts || '|' || coalesce(c.items::text, '') from "RevalleInvoiceCheck" c join "RevalleInvoiceFile" f on f.id = c."invoiceFileId" where f."envelopeId" = '${doc.id}'`,
      );

    assert.equal(status, 'INCOMPLETE');
    assert.equal(items.ISSUER.result, 'NONE');
    assert.equal(items.ISSUER.reason, 'UNAVAILABLE');
    assert.equal(items.SUPPLIER_NAME.result, 'NONE');
    assert.equal(db(`select count(*) from "RevalleCnpjCache" where cnpj = '${cnpj}'`), '0');
    assert.match(checkRow(), /^INCOMPLETE\|(?:t|true)\|1\|/);

    // Antes de 1 hora, nada de nova consulta.
    const consultedBefore = (await fake('/__cnpj-calls')).filter((call) => call.cnpj === cnpj).length;

    await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: doc.id });
    await sleep(1500);
    assert.equal((await fake('/__cnpj-calls')).filter((call) => call.cnpj === cnpj).length, consultedBefore);

    // Passou 1 hora (data recuada no banco) e a consulta voltou: a próxima vista refaz e grava o resultado.
    await fake('/__cnpj', { cnpj });
    db(
      `update "RevalleInvoiceCheck" set "checkedAt" = now() - interval '2 hours' where "invoiceFileId" in (select id from "RevalleInvoiceFile" where "envelopeId" = '${doc.id}')`,
    );

    const deadline = performance.now() + 30_000;
    let row = checkRow();

    while (!row.includes('"reason": "ACTIVE"') && performance.now() < deadline) {
      await trpcAs(userCookie, 'query', 'revalle.invoice.get', { envelopeId: doc.id });
      await sleep(700);
      row = checkRow();
    }

    assert.match(row, /"reason": "ACTIVE"/, row);
    assert.match(row, /\|(?:f|false)\|2\|/, 'a nova tentativa não foi contada');
  },
);

checkTest('marcar "Conferir na Receita": Financeiro sim, quem assina 403, fora do escopo 404', async () => {
  const doc = await sendNf(fixtures.closed ?? (await draftNf('marca')));

  fixtures.marked = doc;

  const valid = await markReceita(finance.cookie, doc.id, { result: 'VALID' });

  assert.equal(valid.status, 200, valid.text);

  assert.equal((await markReceita(signer.cookie, doc.id, { result: 'VALID' })).status, 403);
  assert.equal((await markReceita(outsider.cookie, doc.id, { result: 'VALID' })).status, 404);

  // "Problema" exige o motivo; "outro", o detalhe.
  assert.equal((await markReceita(finance.cookie, doc.id, { result: 'PROBLEM' })).status, 400);
  assert.equal((await markReceita(finance.cookie, doc.id, { result: 'PROBLEM', reason: 'OTHER' })).status, 400);

  const problem = await markReceita(finance.cookie, doc.id, { result: 'PROBLEM', reason: 'CANCELLED' });

  assert.equal(problem.status, 200, problem.text);

  // O histórico guarda as duas; a última vale.
  assert.equal(
    db(
      `select string_agg(result::text, ',' order by "createdAt") from "RevalleInvoiceReceitaCheck" where "envelopeId" = '${doc.id}'`,
    ),
    'VALID,PROBLEM',
  );
  assert.equal(
    db(
      `select "receitaResult"::text || '|' || "receitaReason"::text || '|' || "receitaCheckedById" from "RevalleInvoiceCheck" where "envelopeId" = '${doc.id}'`,
    ),
    `PROBLEM|CANCELLED|${finance.id}`,
  );

  // O evento no histórico do documento (fora do PDF), um por marcação.
  assert.equal(
    db(
      `select count(*) from "DocumentAuditLog" where "envelopeId" = '${doc.id}' and type = 'REVALLE_INVOICE_RECEITA_CHECKED'`,
    ),
    '2',
  );
  assert.equal(
    db(
      `select data->>'result' || '|' || (data->>'reason') from "DocumentAuditLog" where "envelopeId" = '${doc.id}' and type = 'REVALLE_INVOICE_RECEITA_CHECKED' order by "createdAt" desc limit 1`,
    ),
    'PROBLEM|CANCELLED',
  );
});

checkTest('alerta na aprovação: o cartão traz o motivo e a aprovação não é bloqueada', async () => {
  const doc = fixtures.marked;

  assert.ok(doc, 'o caso anterior não marcou a nota');

  const card = await trpcAs(finance.cookie, 'query', 'revalle.finance.get', { envelopeId: doc.id });

  assert.equal(card.status, 200, card.text);
  assert.deepEqual(data(card).receitaProblem, { reason: 'cancelada' });

  const approved = await trpcAs(finance.cookie, 'mutation', 'revalle.finance.approve', { envelopeId: doc.id });

  assert.equal(approved.status, 200, approved.text);

  // A nota sem marcação não tem alerta.
  const clean = await sendNf(fixtures.ok);
  const cleanCard = await trpcAs(finance.cookie, 'query', 'revalle.finance.get', { envelopeId: clean.id });

  assert.equal(data(cleanCard).receitaProblem, null);
});

checkTest('marca na lista e na planilha, e o filtro "Com atenção na conferência"', async () => {
  const marked = fixtures.marked;
  const clean = fixtures.ok;

  assert.ok(marked && clean, 'os casos anteriores não enviaram as notas');

  const rows = await findRows(finance.cookie);
  const markOf = (id) => rows.find((row) => row.id === id)?.checkMark;

  assert.equal(markOf(marked.id), 'RECEITA_PROBLEM');
  // Sem a lista de CNPJs da Revalle, a destinatária fica "—": a nota limpa é "incompleta" (nunca "atenção").
  assert.equal(markOf(clean.id), revalleCnpj ? 'OK' : 'INCOMPLETE');

  const attention = new Set((await findRows(finance.cookie, { check: 'atencao' })).map((row) => row.id));

  assert.ok(attention.has(marked.id), 'a nota com problema não entrou no filtro');
  assert.ok(!attention.has(clean.id), 'a nota sem atenção entrou no filtro');

  const sheet = await csvCells(finance.cookie, marked.id);

  assert.ok(sheet.header.includes('conferencia'), 'a planilha perdeu a coluna conferencia');
  assert.equal(sheet.cells?.[sheet.header.indexOf('conferencia')], 'Conferida: problema');

  // A planilha segue o filtro (o mesmo parâmetro da URL da tela).
  const filtered = await csvCells(finance.cookie, marked.id, '&conferencia=atencao');

  assert.ok(filtered.cells, 'a planilha filtrada não tem a nota');
});

checkTest('página: quem assina vê só a marca; o Financeiro vê as conferências e os botões', async () => {
  const doc = fixtures.marked;

  assert.ok(doc, 'o caso anterior não marcou a nota');

  const asSigner = await pageHtml(signer.cookie, doc.id);

  assert.equal(asSigner.status, 200);
  assert.match(asSigner.text, /data-testid="invoice-check"/);
  assert.match(asSigner.text, /data-mark="RECEITA_PROBLEM"/);
  assert.doesNotMatch(asSigner.text, /data-testid="invoice-check-items"/);
  assert.doesNotMatch(asSigner.text, /data-testid="invoice-check-actions"/);
  assert.doesNotMatch(asSigner.text, /data-testid="invoice-check-portal"/);

  const asFinance = await pageHtml(finance.cookie, doc.id);

  assert.equal(asFinance.status, 200);
  assert.match(asFinance.text, /data-testid="invoice-check-items"/);
  assert.match(asFinance.text, /data-testid="invoice-check-actions"/);
  assert.match(asFinance.text, /data-testid="invoice-check-receita-problem"/);
  assert.match(asFinance.text, /nfe\.fazenda\.gov\.br\/portal\/consultaRecaptcha\.aspx/);
  assert.match(asFinance.text, /CNPJ baixada na Receita/);
});

checkTest('página: a nota sem chave de acesso diz isso numa frase só, com onde conferir', async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'revsign-nfse-')), 'nfse.pdf');

  writeFileSync(
    file,
    textPdfBuffer([
      'Prefeitura Municipal de Cidade Ficticia',
      'NFS-e - Nota Fiscal de Servico Eletronica   Numero 2026000777',
      'Prestador: Manutencoes Ficticias S/A   CNPJ 12.345.678/0001-95',
      'Discriminacao dos Servicos: manutencao preventiva de empilhadeiras',
      `Referencia do teste: conferencia sem chave ${RUN}`,
      'FAKEGEMINI:conta=2.1.03',
      'Valor dos Servicos: R$ 980,00   ISS retido: R$ 49,00',
    ]),
  );

  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: signer.email, name: signer.name }],
      pdf: file,
      title: `[TESTE NF] conferência sem chave ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const classified = await trpcAs(userCookie, 'mutation', 'revalle.invoice.classify', { envelopeId: created.id });

  assert.equal(data(classified)?.isInvoice, 'YES', classified.text.slice(0, 300));

  const { items } = await settledCheck(created.id);

  // Gravadas, as cinco conferências continuam lá; a página é que mostra só o que se aplica.
  assert.equal(items.ACCESS_KEY.result, 'NONE');
  assert.equal(items.ISSUER.reason, 'NO_KEY');

  await sendNf({ id: created.id });

  const page = await pageHtml(finance.cookie, created.id);

  assert.equal(page.status, 200);
  assert.equal(page.text.match(/data-testid="invoice-check-no-key"/g)?.length, 1);
  assert.match(page.text, /Sem chave de acesso: confira no site da prefeitura/);
  assert.doesNotMatch(page.text, /data-code="(?:ACCESS_KEY|NUMBER|ISSUER|SUPPLIER_NAME)"/);
  assert.doesNotMatch(page.text, /data-result="NONE"/);
  assert.match(page.text, /data-testid="invoice-check-portal-open"/);
  assert.match(page.text, /data-testid="invoice-check-mark-valid"/);
});

checkTest('"Conferir de novo": Financeiro refaz (consulta de novo), quem assina 403', async () => {
  const doc = fixtures.marked;

  assert.ok(doc, 'o caso anterior não marcou a nota');

  // O CNPJ voltou a ficar ativo: o "Conferir de novo" não usa o cache.
  await fake('/__cnpj', { cnpj: doc.cnpj, situacao: 'ATIVA', razaoSocial: 'TRANSPORTADORA RAPIDA LTDA' });

  assert.equal(
    (await trpcAs(signer.cookie, 'mutation', 'revalle.invoice.recheck', { envelopeId: doc.id })).status,
    403,
  );

  const redone = await trpcAs(finance.cookie, 'mutation', 'revalle.invoice.recheck', { envelopeId: doc.id });

  assert.equal(redone.status, 200, redone.text);
  assert.equal(data(redone).done, true);

  const { items } = await settledCheck(doc.id);

  assert.equal(items.ISSUER.result, 'OK');
  // A marcação da Receita continua (a conferência automática não apaga o que o Financeiro marcou).
  assert.equal(
    db(`select "receitaResult"::text from "RevalleInvoiceCheck" where "envelopeId" = '${doc.id}'`),
    'PROBLEM',
  );
});
