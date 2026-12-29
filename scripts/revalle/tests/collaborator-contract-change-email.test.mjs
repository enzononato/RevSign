// v.49: "Trocar e-mail" de uma pessoa no contrato para colaboradores. Roda contra a stack local.
//   - o admin troca o e-mail de quem recebeu e ainda não assinou: o convite sai na hora para o e-mail novo (sem
//     "Lembrete"), nada sai para o antigo, o link antigo para de funcionar e o novo funciona; a tabela mostra o e-mail
//     novo e o "Ver histórico" mostra a troca (antigo, novo e quem trocou);
//   - quem está num time que acompanha o contrato (Departamento Pessoal) também troca; quem está em outro time não (403);
//   - recusas: e-mail inválido, o mesmo e-mail, e-mail de outra pessoa do contrato, quem já assinou, quem está na fila e
//     contrato encerrado.
//
// Montagem como em collaborator-contract-email-retry: o contrato por SQL (pausado: a varredura do app não interfere); os
// documentos pela API (sem distribuir), a situação por SQL. Pessoas fictícias de revalle/colaboradores/dev-seed.sql.
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  dbWithoutProofLock,
  fetchIdempotent,
  mailIdsTo,
  mailsTo,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const password = `Trocar-${RUN}-Senha1`;

const MARIA = '39053344705';
const JOAO = '52871936455';
const FERNANDO = '93457210888';
const BEATRIZ = '68340192787';

const fx = { rows: {}, envelopeIds: [], accounts: [] };
const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json?.message ?? res.text;
const page = (kind, procedure, input, cookie = fx.adminCookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

const sessionTest = (name, fn) =>
  test(name, { timeout: 240_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_* e REVSIGN_API_TOKEN)');

      return;
    }

    await fn(t);
  });

const signingPage = (token) =>
  fetchIdempotent(`${BASE_URL}/sign/${token}`, { redirect: 'manual' }, async (res) => ({
    status: res.status,
    html: await res.text(),
  }));

const newEnvelope = async ({ key, name, type = 'DOCUMENT' }) => {
  const file = path.join(fx.dir, `${key}.pdf`);

  writeFileSync(file, textPdfBuffer([`Trocar e-mail, teste ${RUN}`, `Documento ${key}`]));

  const email = `trocar-${key}-${RUN}@revalle.com.br`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email, name }], pdf: file, title: `[TESTE] trocar e-mail ${key} ${RUN}`, type }),
  );

  assert.equal(created.status, 200, created.text);
  fx.envelopeIds.push(created.id);

  return { envelopeId: created.id, email };
};

/** Uma pessoa do contrato: documento distribuído (PENDING) e a fila em `queueStatus`; `signed`, se já assinou. */
const addPerson = async ({ key, cpf, name, queueStatus = 'SENT', signed = false }) => {
  const { envelopeId, email } = await newEnvelope({ key, name });
  const recipientId = Number(db(`select id from "Recipient" where "envelopeId" = ${sqlText(envelopeId)} limit 1`));

  db(`update "Envelope" set status = 'PENDING' where id = ${sqlText(envelopeId)}`);
  db(
    `update "DocumentMeta" set "distributionMethod" = 'EMAIL' where id = (select "documentMetaId" from "Envelope" where id = ${sqlText(envelopeId)})`,
  );
  db(
    `update "Recipient" set "signingStatus" = '${signed ? 'SIGNED' : 'NOT_SIGNED'}', "sendStatus" = 'SENT', "sentAt" = now() - interval '1 hour', "readStatus" = 'NOT_OPENED' where id = ${recipientId}`,
  );

  const queueId = `cc-trocar-${key}-${RUN}`;

  db(
    `insert into "RevalleBulkSendQueue" (id, "envelopeId", "recipientId", email, "contractId", status, cpf, name, "sentAt", "emailRetries", "updatedAt")
     values (${sqlText(queueId)}, ${sqlText(envelopeId)}, ${recipientId}, ${sqlText(email)}, ${sqlText(fx.contractId)}, '${queueStatus}', '${cpf}', ${sqlText(name)}, now() - interval '1 hour', 3, now())`,
  );

  fx.rows[key] = { queueId, envelopeId, email, recipientId };
};

const recipientOf = (key) => {
  const [email, token, sendStatus] = db(
    `select email || '|' || token || '|' || "sendStatus" from "Recipient" where id = ${fx.rows[key].recipientId}`,
  ).split('|');

  return { email, token, sendStatus };
};

const queueOf = (key) => {
  const [email, retries] = db(
    `select email || '|' || "emailRetries" from "RevalleBulkSendQueue" where id = ${sqlText(fx.rows[key].queueId)}`,
  ).split('|');

  return { email, retries: Number(retries) };
};

const rowsOf = async (filter = 'ALL') => {
  const res = await page('query', 'rows', { contractId: fx.contractId, filter, page: 1, perPage: 50 });

  assert.equal(res.status, 200, res.text);

  return new Map(data(res).rows.map((row) => [row.queueId, row]));
};

const changeEmail = (key, email, cookie) =>
  page('mutation', 'changeEmail', { contractId: fx.contractId, queueId: fx.rows[key].queueId, email }, cookie);

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where lower(email) = lower('${admin.email}')`));
  fx.dir = mkdtempSync(path.join(tmpdir(), 'revsign-trocar-'));

  const template = await newEnvelope({ key: 'modelo', name: 'Colaborador', type: 'TEMPLATE' });

  fx.contractId = `cc-trocar-${RUN}`;
  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, paused, "createdById", "templateEnvelopeId", "updatedAt")
     values (${sqlText(fx.contractId)}, ${sqlText(`[TESTE] Trocar e-mail ${RUN}`)}, 'SENDING', true, ${fx.adminId}, ${sqlText(template.envelopeId)}, now())`,
  );

  await addPerson({ key: 'maria', cpf: MARIA, name: 'Maria Troca' });
  await addPerson({ key: 'joao', cpf: JOAO, name: 'João Pelo DP' });
  await addPerson({ key: 'assinou', cpf: FERNANDO, name: 'Fernando Assinou', signed: true });
  await addPerson({ key: 'fila', cpf: BEATRIZ, name: 'Beatriz Na Fila', queueStatus: 'QUEUED' });

  // Quem acompanha: o Departamento Pessoal; quem está no Financeiro não acompanha.
  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );
  const unitTeamId = (name) =>
    Number(db(`select id from "Team" where "organisationId" = '${juazeiro}' and name = '${name}'`));
  const putInUnitTeam = async (userId, teamName) => {
    const res = await trpcAs(fx.adminCookie, 'mutation', 'revalle.people.save', {
      userId,
      primaryOrganisationId: juazeiro,
      units: [{ organisationId: juazeiro, teams: [{ teamId: unitTeamId(teamName) }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    });

    assert.equal(res.status, 200, res.text);
  };

  const dp = await createConfirmedAccount({ email: `trocar-dp-${RUN}@revalle.com.br`, name: 'Pessoa do DP', password });
  const fin = await createConfirmedAccount({
    email: `trocar-fin-${RUN}@revalle.com.br`,
    name: 'Pessoa do Fin',
    password,
  });

  await putInUnitTeam(dp.id, 'Departamento Pessoal');
  await putInUnitTeam(fin.id, 'Financeiro');
  fx.accounts = [dp.id, fin.id];
  fx.dpCookie = dp.cookie;
  fx.finCookie = fin.cookie;

  const dpTeam = db(`select id from "RevalleStandardTeam" where name = 'Departamento Pessoal'`);
  const teams = await page('mutation', 'setTrackingTeams', { contractId: fx.contractId, standardTeamIds: [dpTeam] });

  assert.equal(teams.status, 200, teams.text);

  fx.ready = true;
});

const cleanup = (sql, run = db) => {
  try {
    run(sql);
  } catch (error) {
    console.error(`limpeza: ${error.message.split('\n')[0]}`);
  }
};

const cleanupSigned = (sql) => cleanup(sql, dbWithoutProofLock);

after(() => {
  if (fx.contractId) {
    cleanup(`delete from "RevalleCollaboratorContract" where id = ${sqlText(fx.contractId)}`);
  }

  if (fx.envelopeIds.length) {
    cleanupSigned(`delete from "Envelope" where id in (${fx.envelopeIds.map(sqlText).join(',')})`);
  }

  if (fx.accounts.length) {
    cleanup(`delete from "OrganisationMember" where "userId" in (${fx.accounts.join(',')})`);
  }

  if (fx.dir) {
    rmSync(fx.dir, { recursive: true, force: true });
  }
});

sessionTest('admin troca o e-mail: convite no e-mail novo, nada no antigo, link antigo para de funcionar', async () => {
  const oldEmail = fx.rows.maria.email;
  const newEmail = `Maria.Nova-${RUN}@Gmail.com`;
  const normalized = newEmail.toLowerCase();
  const oldToken = recipientOf('maria').token;
  const oldMails = await mailIdsTo(oldEmail);
  const newMails = await mailIdsTo(normalized);

  const res = await changeEmail('maria', ` ${newEmail} `);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), { sent: true });

  const mail = await waitNewMail(normalized, newMails, { what: 'convite no e-mail novo' });

  assert.ok(!/lembrete/i.test(mail.Subject), `assunto com "Lembrete": ${mail.Subject}`);

  const recipient = recipientOf('maria');

  assert.equal(recipient.email, normalized);
  assert.equal(recipient.sendStatus, 'SENT');
  assert.notEqual(recipient.token, oldToken);
  assert.ok(mail.HTML.includes(`/sign/${recipient.token}`), 'o convite leva o link novo');
  assert.ok(!mail.HTML.includes(oldToken), 'o convite não leva o link antigo');
  assert.deepEqual(queueOf('maria'), { email: normalized, retries: 0 });

  assert.deepEqual(
    (await mailsTo(oldEmail)).filter((message) => !oldMails.has(message.ID)),
    [],
    'saiu e-mail para o endereço antigo',
  );

  // Antes de abrir o link novo (abrir marca "Abriu o link").
  const row = (await rowsOf()).get(fx.rows.maria.queueId);

  assert.equal(row.email, normalized);
  assert.equal(row.status, 'SENT');

  assert.notEqual((await signingPage(oldToken)).status, 200, 'o link antigo continua funcionando');
  assert.equal((await signingPage(recipient.token)).status, 200);

  const history = await page('query', 'history', { contractId: fx.contractId, queueId: fx.rows.maria.queueId });

  assert.equal(history.status, 200, history.text);

  const changed = data(history).events.filter((event) => event.kind === 'EMAIL_CHANGED');

  assert.equal(changed.length, 1);
  assert.equal(changed[0].label, 'E-mail trocado');
  assert.match(
    changed[0].detail,
    new RegExp(`^De ${oldEmail.replaceAll('.', '\\.')} para ${normalized.replaceAll('.', '\\.')} · por `),
  );
  assert.equal(changed[0].ipAddress, null);
});

sessionTest('quem acompanha pelo time (DP) troca; quem está em outro time não (403)', async () => {
  const blocked = await changeEmail('joao', `joao-fin-${RUN}@revalle.com.br`, fx.finCookie);

  assert.equal(blocked.status, 403, blocked.text);
  assert.equal(recipientOf('joao').email, fx.rows.joao.email);

  const newEmail = `joao-novo-${RUN}@revalle.com.br`;
  const seen = await mailIdsTo(newEmail);
  const res = await changeEmail('joao', newEmail, fx.dpCookie);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), { sent: true });
  await waitNewMail(newEmail, seen, { what: 'convite pelo DP' });

  const history = await page('query', 'history', { contractId: fx.contractId, queueId: fx.rows.joao.queueId });
  const changed = data(history).events.find((event) => event.kind === 'EMAIL_CHANGED');

  assert.match(changed.detail, /· por Pessoa do DP$/);
});

sessionTest('recusas: inválido, o mesmo, de outra pessoa, já assinou, na fila', async () => {
  const maria = recipientOf('maria').email;

  const invalid = await changeEmail('joao', 'nao-e-email');

  assert.equal(invalid.status, 400, invalid.text);
  assert.match(errorOf(invalid), /E-mail inválido/);

  const same = await changeEmail('maria', maria.toUpperCase());

  assert.equal(same.status, 400, same.text);
  assert.match(errorOf(same), /já é o e-mail da pessoa/);

  const taken = await changeEmail('joao', maria);

  assert.equal(taken.status, 409, taken.text);
  assert.match(errorOf(taken), /já é de outra pessoa neste contrato/);

  const signed = await changeEmail('assinou', `fernando-${RUN}@revalle.com.br`);

  assert.equal(signed.status, 400, signed.text);
  assert.match(errorOf(signed), /já respondeu/);
  assert.equal(recipientOf('assinou').email, fx.rows.assinou.email);

  const queued = await changeEmail('fila', `beatriz-${RUN}@revalle.com.br`);

  assert.equal(queued.status, 400, queued.text);
  assert.match(errorOf(queued), /Ainda na fila/);
  assert.equal(recipientOf('fila').email, fx.rows.fila.email);

  // Nenhuma recusa mexeu no e-mail de João (o do DP).
  assert.equal(recipientOf('joao').email, `joao-novo-${RUN}@revalle.com.br`);
});

sessionTest('contrato encerrado: não troca (409)', async () => {
  db(`update "RevalleCollaboratorContract" set status = 'ENDED' where id = ${sqlText(fx.contractId)}`);

  try {
    const res = await changeEmail('joao', `joao-fim-${RUN}@revalle.com.br`);

    assert.equal(res.status, 409, res.text);
  } finally {
    db(`update "RevalleCollaboratorContract" set status = 'SENDING' where id = ${sqlText(fx.contractId)}`);
  }
});
