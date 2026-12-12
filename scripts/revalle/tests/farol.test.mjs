// v.30: farol mensal (spec 2026-12-02-farol-mensal-design.md). Roda contra a stack local.
//   - só o admin: sem sessão 401, não admin 403 (API), a página e a planilha não abrem para quem não é admin;
//   - números do mês corrente ("parcial") numa unidade nova, criada só para este teste: um documento enviado, uma nota
//     fiscal enviada e aprovada pelo Financeiro, uma nota corrigida por "Corrigir conta" antes da aprovação (conta uma vez
//     em "Aprovadas", pela nova versão, e em "Corrigidas") e um login da pessoa da unidade batem com o farol da unidade e
//     com o ranking do time;
//   - o job do dia 1 (`internal.revalle-farol-monthly`, disparado como o cron do app: linha em "BackgroundJob" + POST
//     assinado em /api/jobs) grava o retrato do mês fechado (todas as unidades e cada uma) e não mexe nele se rodar de
//     novo; a página passa a mostrar o retrato (congelado) em vez de recalcular;
//   - "Recalcular" do admin regrava o retrato com quem pediu; mês corrente não tem retrato (400);
//   - a planilha (.csv) traz os números e nenhum dado pessoal (nome, e-mail, CPF);
//   - a página Novidades lista as versões, a mais recente primeiro.
//
// Sessões: REVSIGN_USER_* (remetente pela API, não admin) e REVSIGN_ADMIN_* (admin). A unidade, o time e a pessoa nascem
// aqui (nomes com o RUN). Só no banco de teste: o envelope vai para o time da unidade e o retrato do mês fechado é
// apagado antes do job, para o job ter o que gravar.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  APP_CONTAINER,
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  createOldTeam,
  db,
  disableLegacyUnitScope,
  distribute,
  ensureInvoiceAccounts,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

disableLegacyUnitScope();

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Farol-${RUN}-Senha1`;
const PERSON_NAME = `Pessoa Farol ${RUN}`;
const PERSON_EMAIL = `farol-${RUN}@revalle.com.br`;
const UNIT_NAME = `Unidade Farol ${RUN}`;

const data = (res) => res.body?.result?.data?.json;
const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;

// Mês no fuso da Bahia ("AAAA-MM"), como o app.
const bahiaMonth = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(date).slice(0, 7);
const previousMonth = (month) => {
  const [year, mon] = month.split('-').map(Number);

  return mon === 1 ? `${year - 1}-12` : `${year}-${String(mon - 1).padStart(2, '0')}`;
};

const CURRENT = bahiaMonth();
const CLOSED = previousMonth(CURRENT);
// Início do mês corrente em UTC (meia-noite na Bahia, UTC−3), para conferir os logins no banco.
const MONTH_START_UTC = `${CURRENT}-01 03:00:00`;

let adminCookie;
let userCookie;
let adminId;
let adminWasFinance = true;
let person;
const unit = {};

const farol = (cookie, input) => trpcAs(cookie, 'query', 'revalle.farol.get', input);

// Dispara um job como o cron do app (linha em BackgroundJob + POST assinado com a chave do container).
const runJobLikeTheApp = async ({ jobId, name, version, payload }) => {
  const options = { name: jobId, payload };
  const script = `
    const crypto = require('node:crypto');
    const { xchacha20poly1305 } = require('@noble/ciphers/chacha');
    const { managedNonce } = require('@noble/ciphers/webcrypto');
    const { bytesToHex, utf8ToBytes } = require('@noble/ciphers/utils');
    const { sha256 } = require('@noble/hashes/sha2');
    const hashed = crypto.createHash('sha512').update(process.argv[1]).digest('hex');
    const key = sha256(process.env.NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY);
    const sealed = managedNonce(xchacha20poly1305)(key).encrypt(utf8ToBytes(JSON.stringify({ data: hashed })));
    process.stdout.write(bytesToHex(sealed));
  `;
  const signature = execFileSync('docker', ['exec', APP_CONTAINER, 'node', '-e', script, JSON.stringify(options)], {
    encoding: 'utf8',
  }).trim();
  const id = `revsign-test-${jobId}-${RUN}-${Date.now()}`;

  db(
    `insert into "BackgroundJob" (id, "jobId", name, version, payload, "updatedAt") values ('${id}', '${jobId}', '${name}', '${version}', '${JSON.stringify(payload)}', now())`,
  );

  const res = await fetch(`${BASE_URL}/api/jobs/${jobId}/${id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Job-Id': id, 'X-Job-Signature': signature },
    body: JSON.stringify(options),
  });

  assert.equal(res.status, 200, `job ${jobId}: HTTP ${res.status} ${await res.text()}`);

  return db(`select status from "BackgroundJob" where id = '${id}'`);
};

const runMonthlyJob = () =>
  runJobLikeTheApp({
    jobId: 'internal.revalle-farol-monthly',
    name: 'Revalle Farol Monthly',
    version: '1.0.0',
    payload: {},
  });

const snapshotOf = (unitKey) =>
  db(
    `select source || '|' || coalesce("generatedById"::text, '') || '|' || "generatedAt"::text from "RevalleFarolSnapshot" where month = ${sql(CLOSED)} and "unitKey" = ${sql(unitKey)}`,
  );

// Documento enviado pela API (REVSIGN_USER) e levado para o time da unidade.
const sendToUnit = async (label) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `farol-${label}-${RUN}@revalle.com.br` }],
      title: `[TESTE] farol ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);
  await distribute(created.id);

  db(`update "Envelope" set "teamId" = ${unit.teamId} where id = '${created.id}'`);

  return created.id;
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!adminCookie || !userCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  adminCookie = await signIn(admin.email, admin.password);
  userCookie = await signIn(user.email, user.password);
  adminId = Number(db(`select id from "User" where email = ${sql(admin.email)}`));
  await ensureInvoiceAccounts(adminCookie);

  // O admin aprova a nota como Financeiro (como na acceptance-f5); volta ao que era no fim.
  adminWasFinance = db(`select count(*) from "RevalleFinanceMember" where "userId" = ${adminId}`) === '1';

  const finance = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
    userId: adminId,
    member: true,
  });

  assert.equal(finance.status, 200, finance.text);

  // Unidade e time novos (o admin vira membro da organização, como em qualquer unidade criada pelo painel).
  const created = await trpcAs(adminCookie, 'mutation', 'revalle.units.create', {
    name: UNIT_NAME,
    hrUnitName: `FAROL-${RUN}`,
  });

  assert.equal(created.status, 200, created.text);
  unit.organisationId = data(created).organisationId;

  // v.32: uma pessoa fica num time só, o mesmo em todas as unidades. Quem envia (o dono do token) já está no time "Envios"
  // da unidade de teste: o time daqui tem o mesmo nome.
  unit.teamId = (await createOldTeam(adminCookie, unit.organisationId, 'Envios')).teamId;
  unit.teamName = db(`select name from "Team" where id = ${unit.teamId}`);

  // Escopo do Financeiro na unidade nova (só no banco de teste; apagado no fim).
  db(
    `insert into "RevalleUnitScope" ("userId", "organisationId") values (${adminId}, ${sql(unit.organisationId)}) on conflict do nothing`,
  );

  // A pessoa da unidade: conta nova, entra (o login com sucesso do cadastro) e fica no time.
  person = await createConfirmedAccount({ email: PERSON_EMAIL, name: PERSON_NAME, password: PASSWORD });

  const member = await trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
    organisationId: unit.organisationId,
    userId: person.id,
    teams: [{ teamId: unit.teamId }],
  });

  assert.equal(member.status, 200, member.text);

  // Um documento comum e uma nota fiscal, os dois enviados pelo time da unidade; a nota aprovada pelo Financeiro.
  unit.documentId = await sendToUnit('documento');

  // Quem envia (o dono do token da API) também fica no time da unidade, como nas suítes da v.27: a nova versão de
  // "Corrigir conta" é criada em nome do dono, que precisa ter acesso ao time.
  unit.ownerId = Number(db(`select "userId" from "Envelope" where id = ${sql(unit.documentId)}`));

  const ownerIsMember =
    db(
      `select count(*) from "OrganisationMember" where "userId" = ${unit.ownerId} and "organisationId" = ${sql(unit.organisationId)}`,
    ) === '1';
  const ownerInTeam = await trpcAs(
    adminCookie,
    'mutation',
    ownerIsMember ? 'revalle.units.setMemberTeams' : 'revalle.units.addMember',
    { organisationId: unit.organisationId, userId: unit.ownerId, teams: [{ teamId: unit.teamId }] },
  );

  assert.equal(ownerInTeam.status, 200, ownerInTeam.text);

  unit.invoiceId = await sendToUnit('nota');

  const marked = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: unit.invoiceId });

  assert.equal(marked.status, 200, marked.text);

  // v.41: a nota marcada depois do envio não tem centro; o Financeiro o escolhe ao aprovar.
  const approved = await trpcAs(adminCookie, 'mutation', 'revalle.finance.approve', {
    envelopeId: unit.invoiceId,
    code: '2.1.03',
    costCenterCode: '101',
  });

  assert.equal(approved.status, 200, approved.text);

  // Uma segunda nota corrigida antes da aprovação ("Corrigir conta"): a original fica substituída sem aprovação e a
  // nova versão nasce aprovada e é enviada. Conta uma vez em "Aprovadas", pela nova versão.
  unit.correctedId = await sendToUnit('corrigida');

  const markedCorrected = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', {
    envelopeId: unit.correctedId,
  });

  assert.equal(markedCorrected.status, 200, markedCorrected.text);

  const changed = await trpcAs(adminCookie, 'mutation', 'revalle.finance.correct', {
    envelopeId: unit.correctedId,
    accountCode: '3.1.01',
    costCenterCode: '101',
    reason: 'Conta corrigida no teste do farol.',
  });

  assert.equal(changed.status, 200, changed.text);
  unit.newVersionId = data(changed).newEnvelopeId;
  assert.equal(db(`select "teamId" from "Envelope" where id = ${sql(unit.newVersionId)}`), String(unit.teamId));
});

after(async () => {
  if (!adminCookie || !adminId) {
    return;
  }

  if (unit.organisationId) {
    db(`delete from "RevalleUnitScope" where "userId" = ${adminId} and "organisationId" = ${sql(unit.organisationId)}`);
  }

  if (!adminWasFinance) {
    await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', { userId: adminId, member: false });
  }
});

sessionTest('só o admin: sem sessão 401, não admin 403; página e planilha fechadas para quem não é admin', async () => {
  const anonymous = await trpcAs('', 'query', 'revalle.farol.get', { month: CURRENT, unitKey: 'all' });

  assert.equal(anonymous.status, 401, anonymous.text);

  const forbidden = await farol(userCookie, { month: CURRENT, unitKey: 'all' });

  assert.equal(forbidden.status, 403, forbidden.text);

  const recalc = await trpcAs(userCookie, 'mutation', 'revalle.farol.recalculate', { month: CLOSED, unitKey: 'all' });

  assert.equal(recalc.status, 403, recalc.text);

  for (const path of ['/admin/farol-mensal', `/admin/farol-mensal/csv?mes=${CURRENT}&unidade=all`]) {
    const res = await fetch(`${BASE_URL}${path}`, { headers: { Cookie: userCookie }, redirect: 'manual' });

    assert.notEqual(res.status, 200, `${path} abriu para quem não é admin`);
  }

  const page = await fetchIdempotent(
    `${BASE_URL}/admin/farol-mensal`,
    { headers: { Cookie: adminCookie } },
    async (res) => ({ status: res.status, html: await res.text() }),
  );

  assert.equal(page.status, 200);
  assert.match(page.html, /Farol mensal/);
});

sessionTest('mês corrente da unidade: um envio, uma nota aprovada e o login batem', async () => {
  const res = await farol(adminCookie, { month: CURRENT, unitKey: unit.organisationId });

  assert.equal(res.status, 200, res.text);

  const view = data(res);

  assert.equal(view.state, 'partial');
  assert.equal(view.snapshot, null);
  assert.equal(view.data.unitName, UNIT_NAME);
  assert.ok(view.units.some((row) => row.key === unit.organisationId && row.name === UNIT_NAME));

  assert.equal(view.data.documents.sent, 4, 'o documento, as duas notas e a nova versão da corrigida');
  assert.equal(view.data.invoices.sent, 2, 'as duas notas, pelo envio original');
  assert.equal(view.data.invoices.approved, 2, 'a aprovada e a corrigida (pela nova versão), uma vez cada');
  assert.equal(view.data.invoices.corrected, 1);
  assert.equal(typeof view.data.invoices.avgHoursToApprove, 'number');
  assert.equal(view.data.documents.completed, 0);
  assert.equal(view.data.errors.emailFailed, null, 'e-mail não tem unidade');

  // Membros da unidade: o admin (criou a unidade), a pessoa e quem envia pela API (se não for o admin). A pessoa entrou
  // neste mês; os outros dois entraram no before() quando são as contas das sessões.
  const signedInMembers = Number(
    db(
      `select count(distinct om."userId") from "OrganisationMember" om where om."organisationId" = ${sql(unit.organisationId)} and exists (select 1 from "UserSecurityAuditLog" l where l."userId" = om."userId" and l.type = 'SIGN_IN' and l."createdAt" >= ${sql(MONTH_START_UTC)})`,
    ),
  );
  const activeMembers = Number(
    db(
      `select count(*) from "OrganisationMember" om join "User" u on u.id = om."userId" where om."organisationId" = ${sql(unit.organisationId)} and not u.disabled`,
    ),
  );
  const signedInTeam = Number(
    db(
      `select count(distinct u.id) from "User" u where u.id in (${person.id}, ${unit.ownerId}) and exists (select 1 from "UserSecurityAuditLog" l where l."userId" = u.id and l.type = 'SIGN_IN' and l."createdAt" >= ${sql(MONTH_START_UTC)})`,
    ),
  );

  assert.ok(signedInMembers >= 2, 'o admin e a pessoa entraram neste mês');
  assert.equal(view.data.people.signedIn, signedInMembers);
  assert.equal(view.data.people.activeAtEnd, activeMembers);
  assert.ok(view.data.people.newAccounts >= 1, 'a conta nova da pessoa');

  const teamRow = view.data.ranking.teams.find((row) => row.key === String(unit.teamId));

  assert.deepEqual(
    teamRow && {
      documentsSent: teamRow.documentsSent,
      invoicesSent: teamRow.invoicesSent,
      people: teamRow.peopleSignedIn,
    },
    { documentsSent: 4, invoicesSent: 2, people: signedInTeam },
  );
  assert.equal(teamRow.unitName, UNIT_NAME);
  assert.equal(view.data.ranking.units.length, 1);
  assert.equal(view.data.ranking.units[0].name, UNIT_NAME);

  // Todas as unidades: inclui a unidade do teste.
  const all = data(await farol(adminCookie, { month: CURRENT, unitKey: 'all' }));

  assert.ok(all.data.documents.sent >= 4);
  assert.ok(all.data.invoices.approved >= 2);
  assert.ok(all.data.ranking.units.some((row) => row.key === unit.organisationId && row.documentsSent === 4));
  assert.equal(typeof all.data.errors.emailFailed, 'number');

  // Mês que ainda não começou e unidade que não existe.
  const [year, mon] = CURRENT.split('-').map(Number);
  const future = mon === 12 ? `${year + 1}-01` : `${year}-${String(mon + 1).padStart(2, '0')}`;

  assert.equal((await farol(adminCookie, { month: future, unitKey: 'all' })).status, 400);
  assert.equal((await farol(adminCookie, { month: CURRENT, unitKey: `nao-existe-${RUN}` })).status, 404);
});

sessionTest(
  'job do dia 1 grava o retrato do mês fechado e não mexe nele de novo; a página mostra o retrato',
  async () => {
    db(`delete from "RevalleFarolSnapshot" where month = ${sql(CLOSED)}`);

    assert.equal(await runMonthlyJob(), 'COMPLETED');

    const all = snapshotOf('all');
    const ofUnit = snapshotOf(unit.organisationId);

    assert.match(all, /^JOB\|\|/);
    assert.match(ofUnit, /^JOB\|\|/);

    // Rodar de novo não regrava (os números ficam congelados).
    assert.equal(await runMonthlyJob(), 'COMPLETED');
    assert.equal(snapshotOf('all'), all);

    // O retrato é o que a página mostra (marca no banco de teste para provar que não recalculou).
    db(
      `update "RevalleFarolSnapshot" set data = jsonb_set(data, '{documents,sent}', '987654') where month = ${sql(CLOSED)} and "unitKey" = 'all'`,
    );

    const view = data(await farol(adminCookie, { month: CLOSED, unitKey: 'all' }));

    assert.equal(view.state, 'closed');
    assert.equal(view.snapshot.source, 'JOB');
    assert.equal(view.data.documents.sent, 987654);

    // O mês fechado vira o "anterior" do mês corrente.
    const current = data(await farol(adminCookie, { month: CURRENT, unitKey: 'all' }));

    assert.equal(current.previous.documents.sent, 987654);
  },
);

sessionTest('Recalcular regrava o retrato com o admin; mês corrente não tem retrato', async () => {
  const res = await trpcAs(adminCookie, 'mutation', 'revalle.farol.recalculate', { month: CLOSED, unitKey: 'all' });

  assert.equal(res.status, 200, res.text);
  assert.equal(data(res).source, 'ADMIN');
  assert.match(snapshotOf('all'), new RegExp(`^ADMIN\\|${adminId}\\|`));

  const view = data(await farol(adminCookie, { month: CLOSED, unitKey: 'all' }));

  assert.equal(view.snapshot.source, 'ADMIN');
  assert.notEqual(view.data.documents.sent, 987654, 'recalculou');

  const partial = await trpcAs(adminCookie, 'mutation', 'revalle.farol.recalculate', {
    month: CURRENT,
    unitKey: 'all',
  });

  assert.equal(partial.status, 400, partial.text);
});

sessionTest('planilha: os números da unidade e nenhum dado pessoal', async () => {
  const res = await fetchIdempotent(
    `${BASE_URL}/admin/farol-mensal/csv?mes=${CURRENT}&unidade=${unit.organisationId}`,
    { headers: { Cookie: adminCookie } },
    async (r) => ({
      status: r.status,
      type: r.headers.get('content-type'),
      disposition: r.headers.get('content-disposition'),
      text: await r.text(),
    }),
  );

  assert.equal(res.status, 200, res.text);
  assert.match(res.type, /text\/csv/);
  assert.match(res.disposition, new RegExp(`farol-${CURRENT}-unidade-farol-`));

  const lines = res.text.replace(/^﻿/, '').trimEnd().split('\r\n');

  assert.equal(lines[0], 'bloco;item;indicador;valor;mes_anterior;variacao');
  assert.ok(lines.includes(`Farol;;unidade;${UNIT_NAME};;`));
  assert.ok(lines.includes('Farol;;situação;parcial (mês corrente);;'));
  assert.ok(lines.some((line) => line.startsWith('Documentos;;Enviados;4;')));
  assert.ok(lines.some((line) => line.startsWith('Notas fiscais;;Aprovadas pelo Financeiro;2;')));
  assert.ok(
    lines.some((line) =>
      line.startsWith(`Times que mais usaram;${unit.teamName} (${UNIT_NAME});documentos enviados;4;`),
    ),
  );

  // Nada de pessoa: nem nome, nem e-mail, nem CPF.
  assert.ok(!res.text.includes(PERSON_NAME));
  assert.ok(!res.text.includes(PERSON_EMAIL));
  assert.ok(!res.text.includes('@'), 'e-mail na planilha');
  assert.doesNotMatch(res.text, /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/, 'CPF na planilha');

  const bad = await fetch(`${BASE_URL}/admin/farol-mensal/csv?mes=2026-13&unidade=all`, {
    headers: { Cookie: adminCookie },
  });

  assert.equal(bad.status, 400);
});

sessionTest('Novidades lista as versões, a mais recente primeiro', async () => {
  const page = await fetchIdempotent(`${BASE_URL}/novidades`, { headers: { Cookie: userCookie } }, async (res) => ({
    status: res.status,
    html: await res.text(),
  }));

  assert.equal(page.status, 200);

  const versions = [...page.html.matchAll(/data-version="(v\.\d+)"/g)].map((match) => match[1]);

  assert.ok(versions.length >= 11, `versões na página: ${versions.join(', ')}`);
  assert.equal(versions[0], 'v.41');
  assert.ok(versions.includes('v.20'));
  assert.match(page.html, /Ficou para depois/);
  assert.match(page.html, /Farol mensal/);
});
