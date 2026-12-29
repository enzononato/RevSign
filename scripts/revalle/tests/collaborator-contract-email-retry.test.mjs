// v.47: convite do contrato para colaboradores marcado como enviado, mas cujo e-mail não saiu (o job do e-mail falhou:
// servidor de e-mail recusou, ou o app reiniciou no meio). Roda contra a stack local.
//   - a página mostra "E-mail não saiu" (contagem, filtro e o aviso na linha) só depois de 15 minutos sem o e-mail sair;
//     antes disso, e para quem já foi avisado, continua "Enviado"; quem abriu é "Abriu o link";
//   - a varredura (no ritmo por hora) manda de novo o convite de quem não recebeu: um e-mail só, sem "Lembrete: ", e o
//     histórico diz "Convite enviado" (não reenvio); conta a tentativa e não tenta a mesma pessoa de novo antes de 30
//     minutos; depois de 5 tentativas, não tenta mais e a linha diz "Use Reenviar";
//   - quem recebeu o e-mail mas ficou marcado como não avisado (o job caiu depois do envio) é marcado como avisado, sem
//     e-mail novo;
//   - contrato pausado não tenta (o aviso diz "quando o envio for retomado");
//   - o "Reenviar" da página continua valendo para "E-mail não saiu".
//
// Montagem como em collaborator-contract-end: o contrato por SQL; os documentos das pessoas pela API (sem distribuir:
// nenhum e-mail na montagem), com a situação posta por SQL e ligados ao contrato pela fila. As datas vêm do relógio do
// banco (o mesmo do app). Pessoas fictícias de revalle/colaboradores/dev-seed.sql.
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import {
  APP_CONTAINER,
  assertNoPaidGeminiCalls,
  BASE_URL,
  createEnvelope,
  db,
  dbWithoutProofLock,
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

const MARIA = '39053344705';
const JOAO = '52871936455';
const FERNANDO = '93457210888';
const BEATRIZ = '68340192787';
const CARLOS = '21598467085';

const HINT_RETRY = 'O RevSign tenta de novo sozinho.';
const HINT_PAUSED = 'O RevSign tenta de novo sozinho quando o envio for retomado.';
const HINT_RESEND = 'O RevSign já tentou de novo 5 vezes. Use Reenviar.';

const fx = { rows: {}, envelopeIds: [], emails: [] };
const data = (res) => res.body?.result?.data?.json;
const page = (kind, procedure, input, cookie = fx.adminCookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sessionTest = (name, fn) =>
  test(name, { timeout: 420_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_* e REVSIGN_API_TOKEN)');

      return;
    }

    await fn(t);
  });

// Dispara um job como o cron do app (linha em BackgroundJob + POST assinado com a chave do container), como em
// collaborator-contract-end.test.mjs.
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

const newEnvelope = async ({ key, name, type = 'DOCUMENT' }) => {
  const file = path.join(fx.dir, `${key}.pdf`);

  writeFileSync(file, textPdfBuffer([`Convite que não saiu, teste ${RUN}`, `Documento ${key}`]));

  const email = `naosaiu-${key}-${RUN}@revalle.com.br`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email, name }], pdf: file, title: `[TESTE] e-mail não saiu ${key} ${RUN}`, type }),
  );

  assert.equal(created.status, 200, created.text);
  fx.envelopeIds.push(created.id);
  fx.emails.push(email);

  return { envelopeId: created.id, email };
};

/**
 * Uma pessoa do contrato com o documento distribuído (PENDING) e a fila em SENT há `minutesAgo` minutos. `sendStatus` é
 * se o e-mail do convite saiu; `opened`, se ela abriu; `emailRetries`, as tentativas automáticas já feitas.
 */
const addPerson = async ({ key, cpf, name, minutesAgo, sendStatus, opened = false, emailRetries = 0 }) => {
  const { envelopeId, email } = await newEnvelope({ key, name });
  const recipientId = Number(db(`select id from "Recipient" where "envelopeId" = ${sqlText(envelopeId)} limit 1`));

  db(`update "Envelope" set status = 'PENDING' where id = ${sqlText(envelopeId)}`);
  // A montagem cria sem distribuir (`distributionMethod` NONE: nenhum e-mail); o documento do contrato vai por e-mail.
  db(
    `update "DocumentMeta" set "distributionMethod" = 'EMAIL' where id = (select "documentMetaId" from "Envelope" where id = ${sqlText(envelopeId)})`,
  );
  db(
    `update "Recipient" set "signingStatus" = 'NOT_SIGNED', "sendStatus" = '${sendStatus}', "readStatus" = '${opened ? 'OPENED' : 'NOT_OPENED'}' where id = ${recipientId}`,
  );

  const queueId = `cc-naosaiu-${key}-${RUN}`;

  db(
    `insert into "RevalleBulkSendQueue" (id, "envelopeId", "recipientId", email, "contractId", status, cpf, name, "sentAt", "emailRetries", "updatedAt")
     values (${sqlText(queueId)}, ${sqlText(envelopeId)}, ${recipientId}, ${sqlText(email)}, ${sqlText(fx.contractId)}, 'SENT', '${cpf}', ${sqlText(name)}, now() - interval '${minutesAgo} minutes', ${emailRetries}, now())`,
  );

  fx.rows[key] = { queueId, envelopeId, email, recipientId };
};

const sendStatusOf = (key) => db(`select "sendStatus" from "Recipient" where id = ${fx.rows[key].recipientId}`);
const retriesOf = (key) =>
  Number(db(`select "emailRetries" from "RevalleBulkSendQueue" where id = ${sqlText(fx.rows[key].queueId)}`));
const emailSentLogs = (key) =>
  db(
    `select coalesce(string_agg(data->>'isResending', ','), '') from "DocumentAuditLog" where "envelopeId" = ${sqlText(fx.rows[key].envelopeId)} and type = 'EMAIL_SENT'`,
  );

const rowsOf = async (filter) => {
  const res = await page('query', 'rows', { contractId: fx.contractId, filter, page: 1, perPage: 50 });

  assert.equal(res.status, 200, res.text);

  return new Map(data(res).rows.map((row) => [row.queueId, row]));
};

const countsOf = async () => {
  const res = await page('query', 'get', { contractId: fx.contractId });

  assert.equal(res.status, 200, res.text);

  return data(res).counts;
};

/** Varre (como o cron) até `done()` ou o prazo; o cron do app também pode varrer no meio, e tanto faz quem envia. */
const sweepUntil = async (done, what, timeoutMs = 240_000) => {
  const deadline = performance.now() + timeoutMs;

  while (!done()) {
    assert.ok(performance.now() < deadline, `${what}: não aconteceu em ${timeoutMs / 1000} s`);
    assert.equal(await sweep(), 'COMPLETED');

    if (!done()) {
      // Ritmo padrão (60 por hora): 1 envio por varredura; abaixo disso, minutos sem envio.
      await sleep(2000);
    }
  }
};

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where lower(email) = lower('${admin.email}')`));
  fx.dir = mkdtempSync(path.join(tmpdir(), 'revsign-naosaiu-'));

  const template = await newEnvelope({ key: 'modelo', name: 'Colaborador', type: 'TEMPLATE' });

  // Nasce pausado: nem a varredura do app tenta antes das conferências de "E-mail não saiu".
  fx.contractId = `cc-naosaiu-${RUN}`;
  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, paused, "createdById", "templateEnvelopeId", "updatedAt")
     values (${sqlText(fx.contractId)}, ${sqlText(`[TESTE] E-mail não saiu ${RUN}`)}, 'SENDING', true, ${fx.adminId}, ${sqlText(template.envelopeId)}, now())`,
  );

  await addPerson({ key: 'naosaiu', cpf: MARIA, name: 'Maria Não Recebeu', minutesAgo: 20, sendStatus: 'NOT_SENT' });
  await addPerson({ key: 'recente', cpf: JOAO, name: 'João Recente', minutesAgo: 2, sendStatus: 'NOT_SENT' });
  await addPerson({ key: 'jasaiu', cpf: FERNANDO, name: 'Fernando Recebeu', minutesAgo: 20, sendStatus: 'NOT_SENT' });
  await addPerson({
    key: 'esgotado',
    cpf: BEATRIZ,
    name: 'Beatriz Cinco Tentativas',
    minutesAgo: 300,
    sendStatus: 'NOT_SENT',
    emailRetries: 5,
  });
  await addPerson({
    key: 'abriu',
    cpf: CARLOS,
    name: 'Carlos Abriu',
    minutesAgo: 20,
    sendStatus: 'NOT_SENT',
    opened: true,
  });

  fx.mailsBefore = new Map();

  for (const email of fx.emails) {
    fx.mailsBefore.set(email, await mailIdsTo(email));
  }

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

  if (fx.fakeJobId) {
    cleanup(`delete from "BackgroundJob" where id = ${sqlText(fx.fakeJobId)}`);
  }

  if (fx.dir) {
    rmSync(fx.dir, { recursive: true, force: true });
  }
});

const newMailsTo = async (key) => {
  const { email } = fx.rows[key];
  const seen = fx.mailsBefore.get(email);

  return (await mailsTo(email)).filter((message) => !seen.has(message.ID));
};

sessionTest('"E-mail não saiu": contagem, filtro e aviso, só depois de 15 minutos e sem abrir', async () => {
  const counts = await countsOf();

  assert.equal(counts.emailNotSent, 3, JSON.stringify(counts));
  assert.equal(counts.sent, 1, JSON.stringify(counts));
  assert.equal(counts.viewed, 1, JSON.stringify(counts));

  const notSent = await rowsOf('EMAIL_NOT_SENT');

  assert.deepEqual(
    [...notSent.keys()].sort(),
    [fx.rows.naosaiu.queueId, fx.rows.jasaiu.queueId, fx.rows.esgotado.queueId].sort(),
  );
  // Pausado: a varredura só tenta quando o envio for retomado; 5 tentativas: só o "Reenviar".
  assert.equal(notSent.get(fx.rows.naosaiu.queueId).emailNotSentHint, HINT_PAUSED);
  assert.equal(notSent.get(fx.rows.esgotado.queueId).emailNotSentHint, HINT_RESEND);
  assert.ok([...notSent.values()].every((row) => row.status === 'EMAIL_NOT_SENT'));

  const sent = await rowsOf('SENT');

  assert.deepEqual([...sent.keys()], [fx.rows.recente.queueId]);
  assert.equal(sent.get(fx.rows.recente.queueId).emailNotSentHint, null);

  const all = await rowsOf('ALL');

  assert.equal(all.size, 5);
  assert.equal(all.get(fx.rows.abriu.queueId).status, 'OPENED');

  // Pausado: a varredura não manda nada.
  assert.equal(await sweep(), 'COMPLETED');
  assert.equal(retriesOf('naosaiu'), 0);
  assert.deepEqual(await newMailsTo('naosaiu'), []);
});

sessionTest(
  'a varredura manda o convite de quem não recebeu, uma vez, sem "Lembrete"; quem recebeu não recebe de novo',
  async () => {
    // O job do e-mail de Fernando enviou o e-mail e caiu depois (a tarefa do envio concluída).
    fx.fakeJobId = `revsign-test-signing-${RUN}`;
    db(
      `insert into "BackgroundJob" (id, "jobId", name, version, status, payload, "updatedAt")
     values (${sqlText(fx.fakeJobId)}, 'send.signing.requested.email', 'Send Signing Email', '1.0.0', 'FAILED', '{"recipientId": ${fx.rows.jasaiu.recipientId}}', now())`,
    );
    db(
      `insert into "BackgroundJobTask" (id, name, status, "completedAt", "updatedAt", "jobId")
     values (${sqlText(`task-teste--${fx.fakeJobId}`)}, 'send-signing-email', 'COMPLETED', now() - interval '19 minutes', now(), ${sqlText(fx.fakeJobId)})`,
    );

    db(`update "RevalleCollaboratorContract" set paused = false where id = ${sqlText(fx.contractId)}`);

    await sweepUntil(
      () => sendStatusOf('naosaiu') === 'SENT' && sendStatusOf('jasaiu') === 'SENT',
      'o convite de quem não recebeu',
    );

    const mail = await waitNewMail(fx.rows.naosaiu.email, fx.mailsBefore.get(fx.rows.naosaiu.email), {
      what: 'convite de quem não recebeu',
    });

    assert.ok(!/lembrete/i.test(mail.Subject), `assunto com "Lembrete": ${mail.Subject}`);
    assert.equal(retriesOf('naosaiu'), 1);
    // O primeiro convite que saiu: "Convite enviado" no histórico (não é reenvio).
    assert.equal(emailSentLogs('naosaiu'), 'false');

    const rows = await rowsOf('ALL');

    assert.equal(rows.get(fx.rows.naosaiu.queueId).status, 'SENT');
    assert.equal(rows.get(fx.rows.naosaiu.queueId).resendCount, 0);
    assert.equal(rows.get(fx.rows.jasaiu.queueId).status, 'SENT');
    assert.equal(rows.get(fx.rows.esgotado.queueId).emailNotSentHint, HINT_RESEND);

    // Fernando já tinha recebido: marcado como avisado, sem e-mail novo nem tentativa.
    assert.equal(retriesOf('jasaiu'), 0);
    assert.deepEqual(await newMailsTo('jasaiu'), []);
    // Quem abriu, quem recebeu há pouco e quem esgotou as tentativas: nada.
    for (const key of ['abriu', 'recente', 'esgotado']) {
      assert.deepEqual(await newMailsTo(key), [], key);
    }

    assert.equal(retriesOf('esgotado'), 5);
    assert.equal((await newMailsTo('naosaiu')).length, 1);
  },
);

sessionTest('a mesma pessoa só é tentada de novo depois de 30 minutos, até 5 vezes', async () => {
  // O e-mail falhou de novo (simulado): sem a vez dos 30 minutos, nada sai.
  db(`update "Recipient" set "sendStatus" = 'NOT_SENT' where id = ${fx.rows.naosaiu.recipientId}`);

  for (let i = 0; i < 3; i += 1) {
    assert.equal(await sweep(), 'COMPLETED');
  }

  assert.equal(retriesOf('naosaiu'), 1);
  assert.equal((await newMailsTo('naosaiu')).length, 1);

  const rows = await rowsOf('EMAIL_NOT_SENT');

  assert.equal(rows.get(fx.rows.naosaiu.queueId)?.emailNotSentHint, HINT_RETRY);

  // Passados os 30 minutos: tenta de novo.
  db(
    `update "RevalleBulkSendQueue" set "emailRetriedAt" = now() - interval '31 minutes' where id = ${sqlText(fx.rows.naosaiu.queueId)}`,
  );

  await sweepUntil(() => sendStatusOf('naosaiu') === 'SENT', 'a segunda tentativa');

  assert.equal(retriesOf('naosaiu'), 2);

  const deadline = performance.now() + 30_000;

  while ((await newMailsTo('naosaiu')).length < 2) {
    assert.ok(performance.now() < deadline, 'o segundo convite não chegou');
    await sleep(300);
  }
});

sessionTest('"Reenviar" continua valendo para "E-mail não saiu" (sem "Lembrete")', async () => {
  const before = await mailIdsTo(fx.rows.esgotado.email);
  const res = await page('mutation', 'resend', { contractId: fx.contractId, queueId: fx.rows.esgotado.queueId });

  assert.equal(res.status, 200, res.text);

  const mail = await waitNewMail(fx.rows.esgotado.email, before, { what: 'convite reenviado' });

  assert.ok(!/lembrete/i.test(mail.Subject), `assunto com "Lembrete": ${mail.Subject}`);
  assert.equal(sendStatusOf('esgotado'), 'SENT');

  const rows = await rowsOf('ALL');

  assert.equal(rows.get(fx.rows.esgotado.queueId).status, 'SENT');
  assert.equal((await countsOf()).emailNotSent, 0);
});
