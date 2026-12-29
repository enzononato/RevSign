// v.46: "Encerrar contrato" (`revalle.collaboratorContract.page.end`), na página de um contrato para colaboradores já
// enviado. Roda contra a stack local.
//   - o admin encerra um contrato com uma pessoa que assinou, uma enviada sem assinar, uma na fila, uma que recusou e uma
//     que falhou: a enviada e a da fila viram "Encerrado" (documento CANCELLED), as outras ficam como estavam; o
//     documento do representante não muda; as contagens, o filtro "Encerrado", a lista e o "Baixar situação" dizem
//     "Encerrado"; o contrato guarda quem, quando, o motivo (sem os espaços das pontas), o aviso de termo novo e quantos;
//   - o link de quem não assinou mostra "Este termo foi encerrado pela empresa..." com a frase do termo novo (marcado) ou
//     sem ela (desmarcado, outro contrato), nunca o motivo; assinar e concluir falham;
//   - o PDF de quem assinou continua abrindo pela rota da v.45 e está no .zip;
//   - nenhum e-mail sai (Mailpit) e o upstream não registra DOCUMENT_CANCELLED; o histórico da pessoa diz "Contrato
//     encerrado pela empresa" sem o motivo;
//   - motivo vazio ou curto: 400, nada muda; o time que acompanha (Departamento Pessoal) recebe 403 ao encerrar, mas vê o
//     aviso e a situação; encerrar de novo: 409, sem mudar a data;
//   - depois: reenviar, pausar, retomar, reenviar ao representante e mudar os times dão 409;
//   - a varredura da fila não envia nada do contrato encerrado: uma linha que entrar na fila depois (a criação estava no
//     meio) vira "Encerrado", com o rascunho cancelado e sem e-mail.
//
// Montagem: os contratos por SQL (como em collaborator-contract-signed); os documentos das pessoas pela API
// (REVSIGN_API_TOKEN, sem distribuir: nenhum e-mail na montagem), com a situação posta por SQL e ligados ao contrato pela
// fila. O contrato A nasce pausado (a varredura do app não envia a linha da fila antes do teste) e com um modelo (senão
// a varredura marcaria a linha como "modelo apagado"). Pessoas fictícias de revalle/colaboradores/dev-seed.sql.
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { unzipSync } from 'fflate';

import {
  APP_CONTAINER,
  assertNoPaidGeminiCalls,
  BASE_URL,
  computeEmailCode,
  createConfirmedAccount,
  createEnvelope,
  db,
  dbWithoutProofLock,
  ensureStandardTeams,
  fetchIdempotent,
  mailIdsTo,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpc,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `Encerrar-${RUN}-Senha1`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const MARIA = '39053344705';
const JOAO = '52871936455';
const FERNANDO = '93457210888';
const BEATRIZ = '68340192787';
const CARLOS = '21598467085';
const FORA_DO_RH = '52998224725';

const REASON = 'Termo substituído por uma nova versão (teste)';
const ENDED_SHORT = 'Este termo foi encerrado pela empresa e não precisa mais ser assinado.';
const NEW_TERM = 'Um termo novo, atualizado, vai ser enviado para você por e-mail.';
const ENDED_MESSAGE = 'Este contrato foi encerrado: nada mais pode ser feito nele.';

const fx = { rows: {}, envelopeIds: [], emails: [] };
const data = (res) => res.body?.result?.data?.json;
const page = (kind, procedure, input, cookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sessionTest = (name, fn) =>
  test(name, { timeout: 300_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_* e REVSIGN_API_TOKEN)');

      return;
    }

    await fn(t);
  });

const get = (pathname, cookie) =>
  fetchIdempotent(
    `${BASE_URL}${pathname}`,
    { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' },
    async (res) => ({ status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) }),
  );

const signingPage = (token) =>
  fetchIdempotent(`${BASE_URL}/sign/${token}`, { redirect: 'manual' }, async (res) => ({
    status: res.status,
    html: await res.text(),
  }));

// Dispara um job como o cron do app (linha em BackgroundJob + POST assinado com a chave do container), como em
// collaborator-contract-page.test.mjs.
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
  const id = `revsign-test-${jobId}-${RUN}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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

const sweep = () =>
  runJobLikeTheApp({
    jobId: 'internal.revalle-collaborator-send-sweep',
    name: 'Revalle Collaborator Send Sweep',
    version: '1.0.0',
    payload: {},
  });

const insertContract = (id, title, { status, paused, templateEnvelopeId = null, representativeEnvelopeId = null }) =>
  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, paused, "createdById", "templateEnvelopeId", "representativeEnvelopeId", "updatedAt")
     values (${sqlText(id)}, ${sqlText(title)}, '${status}', ${paused}, ${fx.adminId}, ${templateEnvelopeId ? sqlText(templateEnvelopeId) : 'null'}, ${representativeEnvelopeId ? sqlText(representativeEnvelopeId) : 'null'}, now())`,
  );

const newEnvelope = async ({ key, name, type = 'DOCUMENT' }) => {
  const file = path.join(fx.dir, `${key}.pdf`);

  writeFileSync(file, textPdfBuffer([`Contrato encerrado de teste ${RUN}`, `Documento ${key}`]));

  const email = `encerrar-${key}-${RUN}@revalle.com.br`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email, name }], pdf: file, title: `[TESTE] encerrar ${key} ${RUN}`, type }),
  );

  assert.equal(created.status, 200, created.text);
  fx.envelopeIds.push(created.id);
  fx.emails.push(email);

  return { envelopeId: created.id, email };
};

const OUTCOMES = {
  // envelope, pessoa, fila
  signed: ['COMPLETED', 'SIGNED', 'SENT'],
  pending: ['PENDING', 'NOT_SIGNED', 'SENT'],
  rejected: ['REJECTED', 'REJECTED', 'SENT'],
  queued: ['DRAFT', 'NOT_SIGNED', 'QUEUED'],
  failed: ['CANCELLED', 'NOT_SIGNED', 'FAILED'],
};

/** Um documento de uma pessoa do contrato, com a situação posta por SQL e ligado ao contrato pela fila. */
const addPerson = async ({ key, contractId, cpf, name, outcome }) => {
  const { envelopeId, email } = await newEnvelope({ key, name });
  const recipientId = Number(db(`select id from "Recipient" where "envelopeId" = ${sqlText(envelopeId)} limit 1`));
  const token = db(`select token from "Recipient" where id = ${recipientId}`);
  const [envelopeStatus, signingStatus, queueStatus] = OUTCOMES[outcome];
  const isSent = queueStatus === 'SENT';

  db(
    `update "Envelope" set status = '${envelopeStatus}'${envelopeStatus === 'COMPLETED' || envelopeStatus === 'CANCELLED' ? ', "completedAt" = now()' : ''} where id = ${sqlText(envelopeId)}`,
  );
  db(
    `update "Recipient" set "signingStatus" = '${signingStatus}', "sendStatus" = '${isSent ? 'SENT' : 'NOT_SENT'}'${signingStatus === 'NOT_SIGNED' ? '' : ', "signedAt" = now()'} where id = ${recipientId}`,
  );

  const queueId = `cc-encerrar-${key}-${RUN}`;

  db(
    `insert into "RevalleBulkSendQueue" (id, "envelopeId", "recipientId", email, "contractId", status, cpf, name, "sentAt", "lastErrorCode", "updatedAt")
     values (${sqlText(queueId)}, ${sqlText(envelopeId)}, ${recipientId}, ${sqlText(email)}, ${sqlText(contractId)}, '${queueStatus}', '${cpf}', ${sqlText(name)}, ${isSent ? 'now()' : 'null'}, ${queueStatus === 'FAILED' ? "'INVALID_BODY'" : 'null'}, now())`,
  );

  const secondaryId = db(`select "secondaryId" from "Envelope" where id = ${sqlText(envelopeId)}`);

  fx.rows[key] = {
    queueId,
    envelopeId,
    email,
    recipientId,
    token,
    documentId: Number.parseInt(secondaryId.split('_')[1], 10),
  };
};

const envelopeStatus = (envelopeId) => db(`select status from "Envelope" where id = ${sqlText(envelopeId)}`);
const queueStatus = (queueId) => db(`select status from "RevalleBulkSendQueue" where id = ${sqlText(queueId)}`);
const auditCount = (envelopeId, type) =>
  Number(
    db(`select count(*) from "DocumentAuditLog" where "envelopeId" = ${sqlText(envelopeId)} and type = '${type}'`),
  );
const contractRow = (id) =>
  db(
    `select concat_ws('|', status, "endedAt" is not null, "endedById", "endReason", "endNewTermNotice", "endedCount") from "RevalleCollaboratorContract" where id = ${sqlText(id)}`,
  );

const standardTeamId = (name) => db(`select id from "RevalleStandardTeam" where name = '${name}'`);
const unitTeamId = (orgId, name) =>
  Number(db(`select id from "Team" where "organisationId" = '${orgId}' and name = '${name}'`));

const putInUnitTeam = async (userId, orgId, teamName) => {
  const res = await trpcAs(fx.adminCookie, 'mutation', 'revalle.people.save', {
    userId,
    primaryOrganisationId: orgId,
    units: [{ organisationId: orgId, teams: [{ teamId: unitTeamId(orgId, teamName) }] }],
    isFinanceMember: false,
    isAccountingMember: false,
    scopeOrganisationIds: [],
  });

  assert.equal(res.status, 200, res.text);
};

const end = (contractId, reason, cookie = fx.adminCookie, newTermNotice = true) =>
  page('mutation', 'end', { contractId, reason, newTermNotice }, cookie);

/** O pedido foi recusado com o status e a mensagem em português. */
const refused = (res, status, message) => {
  assert.equal(res.status, status, res.text);

  if (message) {
    assert.ok(res.text.includes(message), res.text);
  }
};

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where lower(email) = lower('${admin.email}')`));
  fx.dir = mkdtempSync(path.join(tmpdir(), 'revsign-encerrar-'));

  await ensureStandardTeams(fx.adminCookie);

  // O modelo do contrato A (a varredura só envia de contrato com modelo) e o documento do representante, pendente.
  const template = await newEnvelope({ key: 'modelo', name: 'Colaborador', type: 'TEMPLATE' });
  const representative = await newEnvelope({ key: 'representante', name: 'Representante Teste' });

  db(`update "Envelope" set status = 'PENDING' where id = ${sqlText(representative.envelopeId)}`);
  fx.representativeEnvelopeId = representative.envelopeId;

  fx.contractA = `cc-encerrar-a-${RUN}`;
  fx.contractB = `cc-encerrar-b-${RUN}`;
  insertContract(fx.contractA, `[TESTE] Encerrar ${RUN}`, {
    status: 'PAUSED',
    paused: true,
    templateEnvelopeId: template.envelopeId,
    representativeEnvelopeId: representative.envelopeId,
  });
  insertContract(fx.contractB, `[TESTE] Encerrar sem aviso ${RUN}`, { status: 'SENDING', paused: true });

  const A = fx.contractA;

  await addPerson({ key: 'assinou', contractId: A, cpf: MARIA, name: 'Maria Teste Encerrar', outcome: 'signed' });
  await addPerson({ key: 'pendente', contractId: A, cpf: BEATRIZ, name: 'Beatriz Pendente', outcome: 'pending' });
  await addPerson({ key: 'fila', contractId: A, cpf: FERNANDO, name: 'Fernando Na Fila', outcome: 'queued' });
  await addPerson({ key: 'recusou', contractId: A, cpf: CARLOS, name: 'Carlos Recusou', outcome: 'rejected' });
  await addPerson({ key: 'falhou', contractId: A, cpf: JOAO, name: 'João Falhou', outcome: 'failed' });
  await addPerson({
    key: 'pendenteB',
    contractId: fx.contractB,
    cpf: MARIA,
    name: 'Maria Sem Aviso',
    outcome: 'pending',
  });

  // O Departamento Pessoal acompanha o contrato A.
  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );
  const dp = await createConfirmedAccount({
    email: `encerrar-dp-${RUN}@revalle.com.br`,
    name: 'Pessoa do DP',
    password,
  });

  await putInUnitTeam(dp.id, juazeiro, 'Departamento Pessoal');

  const saved = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: A, standardTeamIds: [standardTeamId('Departamento Pessoal')] },
    fx.adminCookie,
  );

  assert.equal(saved.status, 200, saved.text);

  fx.dpCookie = dp.cookie;
  fx.accounts = [dp.id];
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
  if (fx.contractA) {
    cleanup(
      `delete from "RevalleCollaboratorContract" where id in (${sqlText(fx.contractA)}, ${sqlText(fx.contractB)})`,
    );
  }

  if (fx.envelopeIds.length) {
    cleanupSigned(`delete from "Envelope" where id in (${fx.envelopeIds.map(sqlText).join(',')})`);
  }

  if (fx.accounts?.length) {
    cleanup(`delete from "OrganisationMember" where "userId" in (${fx.accounts.join(',')})`);
  }

  if (fx.dir) {
    rmSync(fx.dir, { recursive: true, force: true });
  }
});

/** Os e-mails que cada pessoa do teste já recebeu (para conferir que o encerramento não mandou nenhum). */
const mailSnapshot = async () => {
  const snapshot = new Map();

  for (const email of fx.emails) {
    snapshot.set(email, await mailIdsTo(email));
  }

  return snapshot;
};

const newMailsSince = async (snapshot) => {
  const fresh = [];

  for (const [email, seen] of snapshot) {
    for (const id of await mailIdsTo(email)) {
      if (!seen.has(id)) {
        fresh.push(email);
      }
    }
  }

  return fresh;
};

sessionTest('motivo vazio ou curto: 400, nada muda', async () => {
  refused(await end(fx.contractA, ''), 400, 'Escreva o motivo, de 3 a 300 caracteres.');
  refused(await end(fx.contractA, '  ab  '), 400, 'Escreva o motivo');
  refused(await end(fx.contractA, 'x'.repeat(301)), 400, 'Escreva o motivo');

  assert.equal(contractRow(fx.contractA).split('|')[0], 'PAUSED');
  assert.equal(envelopeStatus(fx.rows.pendente.envelopeId), 'PENDING');
});

sessionTest('o time que acompanha não encerra (403)', async () => {
  const res = await end(fx.contractA, REASON, fx.dpCookie);

  assert.equal(res.status, 403, res.text);
  assert.equal(contractRow(fx.contractA).split('|')[0], 'PAUSED');
});

sessionTest('o admin encerra: quem não assinou é encerrado, o resto fica, sem e-mail', async () => {
  const before = await mailSnapshot();
  const res = await end(fx.contractA, `   ${REASON}   `);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), { endedCount: 2, cancelledCount: 2 });

  // O contrato: quem, quando, o motivo sem os espaços, o aviso e quantos.
  assert.equal(contractRow(fx.contractA), `ENDED|t|${fx.adminId}|${REASON}|t|2`);
  fx.endedAt = db(`select "endedAt" from "RevalleCollaboratorContract" where id = ${sqlText(fx.contractA)}`);

  // Enviado sem assinar e na fila: encerrados, com o documento cancelado.
  assert.equal(queueStatus(fx.rows.pendente.queueId), 'ENDED');
  assert.equal(envelopeStatus(fx.rows.pendente.envelopeId), 'CANCELLED');
  assert.equal(queueStatus(fx.rows.fila.queueId), 'ENDED');
  assert.equal(envelopeStatus(fx.rows.fila.envelopeId), 'CANCELLED');

  // Assinado, recusado, falhou e o representante: como estavam.
  assert.equal(queueStatus(fx.rows.assinou.queueId), 'SENT');
  assert.equal(envelopeStatus(fx.rows.assinou.envelopeId), 'COMPLETED');
  assert.equal(queueStatus(fx.rows.recusou.queueId), 'SENT');
  assert.equal(envelopeStatus(fx.rows.recusou.envelopeId), 'REJECTED');
  assert.equal(queueStatus(fx.rows.falhou.queueId), 'FAILED');
  assert.equal(envelopeStatus(fx.rows.falhou.envelopeId), 'CANCELLED');
  assert.equal(envelopeStatus(fx.representativeEnvelopeId), 'PENDING');
  // O outro contrato não muda.
  assert.equal(queueStatus(fx.rows.pendenteB.queueId), 'SENT');
  assert.equal(envelopeStatus(fx.rows.pendenteB.envelopeId), 'PENDING');

  // O histórico de cada documento encerrado ganha o evento (sem o motivo); o cancelamento do upstream não foi usado.
  for (const key of ['pendente', 'fila']) {
    const { envelopeId } = fx.rows[key];

    assert.equal(auditCount(envelopeId, 'REVALLE_COLLABORATOR_CONTRACT_ENDED'), 1, key);
    assert.equal(auditCount(envelopeId, 'DOCUMENT_CANCELLED'), 0, `${key}: usou o cancelamento do upstream`);
    assert.ok(
      !db(`select data::text from "DocumentAuditLog" where "envelopeId" = ${sqlText(envelopeId)}`).includes(REASON),
      `${key}: o motivo foi para o histórico do documento`,
    );
  }

  assert.equal(auditCount(fx.rows.assinou.envelopeId, 'REVALLE_COLLABORATOR_CONTRACT_ENDED'), 0);

  // Nenhum e-mail a ninguém.
  await sleep(3000);
  assert.deepEqual(await newMailsSince(before), [], 'o encerramento mandou e-mail');
});

sessionTest('encerrar de novo: 409, sem mudar a data', async () => {
  refused(await end(fx.contractA, 'Outro motivo qualquer'), 409, 'Este contrato já foi encerrado.');
  assert.equal(
    db(`select "endedAt" from "RevalleCollaboratorContract" where id = ${sqlText(fx.contractA)}`),
    fx.endedAt,
  );
  assert.equal(contractRow(fx.contractA).split('|')[3], REASON);
});

sessionTest('o link de quem não assinou diz que o termo foi encerrado (com o termo novo) e não assina', async () => {
  const { token, email, envelopeId, documentId, recipientId } = fx.rows.pendente;
  const res = await signingPage(token);

  assert.equal(res.status, 200, res.html.slice(0, 500));
  assert.ok(res.html.includes(ENDED_SHORT), 'a página não diz que o termo foi encerrado');
  assert.ok(res.html.includes(NEW_TERM), 'a página não avisa do termo novo');
  assert.ok(!res.html.includes(REASON), 'a página mostra o motivo do encerramento');

  const fieldId = Number(
    db(`select id from "Field" where "envelopeId" = ${sqlText(envelopeId)} and type = 'SIGNATURE' limit 1`),
  );
  const signed = await trpc('envelope.field.sign', {
    token,
    fieldId,
    fieldValue: { type: 'SIGNATURE', value: 'Teste Digitado' },
  });

  assert.ok(!signed.ok, `assinar o documento encerrado passou: ${signed.text}`);

  const completed = await trpc('recipient.completeDocumentWithToken', {
    token,
    documentId,
    accessAuthOptions: {
      type: 'TWO_FACTOR_AUTH',
      method: 'email',
      token: computeEmailCode({ email, envelopeId }),
    },
  });

  assert.ok(!completed.ok, `concluir o documento encerrado passou: ${completed.text}`);
  assert.equal(envelopeStatus(envelopeId), 'CANCELLED');
  assert.equal(db(`select "signingStatus" from "Recipient" where id = ${recipientId}`), 'NOT_SIGNED');
});

sessionTest('sem o aviso de termo novo, a página diz só que o termo foi encerrado', async () => {
  const res = await end(fx.contractB, 'Contrato de teste sem aviso', fx.adminCookie, false);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), { endedCount: 1, cancelledCount: 1 });
  assert.equal(contractRow(fx.contractB).split('|')[4], 'f');

  const signing = await signingPage(fx.rows.pendenteB.token);

  assert.equal(signing.status, 200, signing.html.slice(0, 500));
  assert.ok(signing.html.includes(ENDED_SHORT), 'a página não diz que o termo foi encerrado');
  assert.ok(!signing.html.includes(NEW_TERM), 'a página avisou do termo novo sem o admin marcar');
});

sessionTest('a página do contrato: contagens, aviso, filtro "Encerrado" e a lista (admin e time)', async () => {
  for (const cookie of [fx.adminCookie, fx.dpCookie]) {
    const res = await page('query', 'get', { contractId: fx.contractA }, cookie);

    assert.equal(res.status, 200, res.text);

    const got = data(res);

    assert.equal(got.contract.status, 'ENDED');
    assert.deepEqual(got.counts, {
      queued: 0,
      sent: 0,
      viewed: 0,
      signed: 1,
      rejected: 1,
      failed: 1,
      ended: 2,
      emailNotSent: 0,
      notCreated: 0,
    });
    assert.equal(got.ended?.reason, REASON);
    assert.equal(got.ended?.newTermNotice, true);
    assert.equal(got.ended?.count, 2);
    assert.ok(got.ended?.byName, 'sem o nome de quem encerrou');
    assert.ok(got.ended?.at, 'sem a data do encerramento');

    const rows = await page(
      'query',
      'rows',
      { contractId: fx.contractA, filter: 'ENDED', page: 1, perPage: 50 },
      cookie,
    );

    assert.equal(rows.status, 200, rows.text);
    assert.deepEqual(
      data(rows)
        .rows.map((row) => row.queueId)
        .sort(),
      [fx.rows.pendente.queueId, fx.rows.fila.queueId].sort(),
    );
    assert.ok(data(rows).rows.every((row) => row.status === 'ENDED' && !row.canViewSigned));

    const list = await page('query', 'list', {}, cookie);

    assert.equal(list.status, 200, list.text);
    assert.equal(data(list).contracts.find((contract) => contract.id === fx.contractA)?.status, 'ENDED');
  }
});

sessionTest('o histórico da pessoa diz que o contrato foi encerrado, sem o motivo', async () => {
  const res = await page(
    'query',
    'history',
    { contractId: fx.contractA, queueId: fx.rows.pendente.queueId },
    fx.dpCookie,
  );

  assert.equal(res.status, 200, res.text);
  assert.equal(data(res).person.status, 'ENDED');
  assert.ok(
    data(res).events.some(
      (event) => event.kind === 'CONTRACT_ENDED' && event.label === 'Contrato encerrado pela empresa',
    ),
    res.text,
  );
  assert.ok(!res.text.includes(REASON), 'o motivo apareceu no histórico da pessoa');
});

sessionTest('"Baixar situação" diz "Encerrado"', async () => {
  const res = await page('mutation', 'exportCsv', { contractId: fx.contractA }, fx.dpCookie);

  assert.equal(res.status, 200, res.text);

  const lines = data(res).csv.replace(/^﻿/, '').trim().split('\r\n');
  const situationOf = (name) => lines.find((line) => line.startsWith(`${name};`))?.split(';')[3];

  assert.equal(
    lines[0],
    'nome;e-mail;CPF;situação;entrou na fila em;enviado em;abriu em;assinou em;recusou em;reenvios;falhou em;motivo da falha;centro de custo',
  );
  assert.equal(situationOf('Beatriz Pendente'), 'Encerrado');
  assert.equal(situationOf('Fernando Na Fila'), 'Encerrado');
  assert.equal(situationOf('Maria Teste Encerrar'), 'Assinado');
  assert.equal(situationOf('Carlos Recusou'), 'Recusado');
  assert.equal(situationOf('João Falhou'), 'Falhou');
});

sessionTest('quem assinou: o PDF continua abrindo (v.45) e está no .zip', async () => {
  const view = await get(
    `/contratos-colaboradores/${fx.contractA}/assinados/${fx.rows.assinou.queueId}`,
    fx.adminCookie,
  );

  assert.equal(view.status, 200, view.bytes.toString('utf8').slice(0, 300));
  assert.equal(view.bytes.subarray(0, 5).toString('latin1'), '%PDF-');

  // Quem foi encerrado não tem PDF assinado.
  assert.equal(
    (await get(`/contratos-colaboradores/${fx.contractA}/assinados/${fx.rows.pendente.queueId}`, fx.adminCookie))
      .status,
    404,
  );

  const zip = await get(`/contratos-colaboradores/${fx.contractA}/assinados-zip`, fx.dpCookie);

  assert.equal(zip.status, 200, zip.bytes.toString('utf8').slice(0, 300));

  const names = Object.keys(unzipSync(new Uint8Array(zip.bytes)));

  assert.equal(names.length, 1, names.join(', '));
  assert.match(names[0], /\/Maria Teste Encerrar\.pdf$/);
});

sessionTest('depois de encerrado: reenviar, pausar, retomar, representante e times dão 409', async () => {
  const A = fx.contractA;

  refused(
    await page('mutation', 'resend', { contractId: A, queueId: fx.rows.pendente.queueId }, fx.dpCookie),
    409,
    ENDED_MESSAGE,
  );
  refused(await page('mutation', 'setPaused', { contractId: A, paused: false }, fx.adminCookie), 409, ENDED_MESSAGE);
  refused(await page('mutation', 'setPaused', { contractId: A, paused: true }, fx.dpCookie), 409, ENDED_MESSAGE);
  refused(await page('mutation', 'resendRepresentative', { contractId: A }, fx.adminCookie), 409, ENDED_MESSAGE);
  refused(
    await page('mutation', 'setTrackingTeams', { contractId: A, standardTeamIds: [] }, fx.adminCookie),
    409,
    ENDED_MESSAGE,
  );

  // Nada mudou: os times continuam, o contrato continua encerrado.
  assert.equal(db(`select count(*) from "RevalleCollaboratorContractTeam" where "contractId" = ${sqlText(A)}`), '1');
  assert.equal(contractRow(A).split('|')[0], 'ENDED');
});

sessionTest('a varredura não envia nada do contrato encerrado', async () => {
  // Uma linha que entra na fila depois do encerramento (a criação estava no meio), com o contrato despausado.
  await addPerson({
    key: 'atrasada',
    contractId: fx.contractA,
    cpf: FORA_DO_RH,
    name: 'Pessoa Atrasada',
    outcome: 'queued',
  });
  db(`update "RevalleCollaboratorContract" set paused = false where id = ${sqlText(fx.contractA)}`);

  const before = await mailSnapshot();

  assert.equal(await sweep(), 'COMPLETED');

  assert.equal(queueStatus(fx.rows.atrasada.queueId), 'ENDED');
  assert.equal(envelopeStatus(fx.rows.atrasada.envelopeId), 'CANCELLED');
  assert.equal(auditCount(fx.rows.atrasada.envelopeId, 'REVALLE_COLLABORATOR_CONTRACT_ENDED'), 1);
  assert.equal(queueStatus(fx.rows.fila.queueId), 'ENDED');
  assert.equal(envelopeStatus(fx.rows.fila.envelopeId), 'CANCELLED');
  assert.equal(
    db(`select count(*) from "RevalleBulkSendQueue" where "contractId" = ${sqlText(fx.contractA)} and status = 'SENT'`),
    '2',
    'a varredura enviou alguém do contrato encerrado',
  );
  assert.equal(contractRow(fx.contractA).split('|')[5], '3');

  await sleep(3000);
  assert.deepEqual(await newMailsSince(before), [], 'a varredura mandou e-mail do contrato encerrado');
});
