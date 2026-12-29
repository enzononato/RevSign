// v.71: o envio de e-mails fora do ar. O app fala com o servidor de e-mail falso (fake-smtp.mjs), que entrega ao Mailpit.
//
//   - um tropeço isolado não acende o aviso; 3 falhas seguidas em 2 minutos acendem (sem mexer no relógio nem no banco);
//   - quem pede o código (documento e Formulários) lê o motivo na hora, sem gastar o limite, até um teto próprio;
//   - o aviso é só do administrador do sistema e nunca traz host, usuário nem senha;
//   - o convite que não saiu fica na fila e sai uma vez só na volta: com dois processos, com o app reiniciado no meio, e com
//     alguém reenviando à mão; não sai se o documento foi cancelado, a pessoa concluiu, trocou de e-mail ou foi tirada;
//   - senha recusada: para de tentar; recusa de um destinatário não é queda; conexão que cai no meio não reenvia sozinha;
//   - lembrete e aviso de conclusão também esperam a volta; na volta, os administradores recebem um resumo.
//
// Para não esperar de verdade, os testes adiantam as datas do estado por SQL e disparam a varredura como o cron do app (que
// também roda sozinho a cada minuto no meio dos testes: tanto faz quem envia). Tudo fictício.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  APP_CONTAINER,
  api,
  assertNoPaidGeminiCalls,
  BASE_URL,
  chooseInvoice,
  completeWithSentCode,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  ensureInvoiceAccounts,
  fetchIdempotent,
  hasPlaywrightImage,
  invoicePdfFile,
  mailIdsTo,
  mailsTo,
  requestEmailCode,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpc,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const FAKE = 'http://127.0.0.1:8026';
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const CODE_TEXT = 'O RevSign não está conseguindo enviar e-mails agora';
const MARIA = { cpf: '390.533.447-05', birthDate: '07/03/1990' };
const fx = {};

const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json?.data?.appError ?? {};
const unique = (name) => `queda-${name}-${RUN}@externo.test`;

// Nota fiscal só vai para e-mail da empresa.
const staff = (name) => `queda-${name}-${RUN}@revalle.com.br`;

const fake = async (path, body) =>
  (await fetch(`${FAKE}${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : {})).json();
const program = (next) => fake('/__program', next);
const smtp = () => fake('/__state');

const waitFor = async (check, what, timeoutMs = 60_000) => {
  const deadline = performance.now() + timeoutMs;

  for (;;) {
    const value = await check();

    if (value) {
      return value;
    }

    assert.ok(performance.now() < deadline, `${what}: não aconteceu em ${timeoutMs / 1000} s`);
    await sleep(500);
  }
};

const waitApp = () =>
  waitFor(
    async () => {
      try {
        return (await fetch(`${BASE_URL}/api/health`)).ok;
      } catch {
        return false;
      }
    },
    'o app no ar',
    180_000,
  );

const inApp = (script, ...args) =>
  execFileSync('docker', ['exec', APP_CONTAINER, 'node', '-e', script, ...args], { encoding: 'utf8' }).trim();

/** A varredura de cada minuto, como o cron do app. `port`: noutro processo do app, dentro do container. */
const sweep = async (port = 3000) => {
  const options = { name: 'internal.revalle-email-health-sweep', payload: {} };
  const id = `revsign-test-email-${RUN}-${Math.random().toString(36).slice(2, 10)}`;

  db(
    `insert into "BackgroundJob" (id, "jobId", name, version, payload, "updatedAt") values ('${id}', '${options.name}', 'Revalle Email Health Sweep', '1.0.0', '{}', now())`,
  );

  const signature = inApp(
    `const crypto = require('node:crypto');
     const { xchacha20poly1305 } = require('@noble/ciphers/chacha');
     const { managedNonce } = require('@noble/ciphers/webcrypto');
     const { bytesToHex, utf8ToBytes } = require('@noble/ciphers/utils');
     const { sha256 } = require('@noble/hashes/sha2');
     const hashed = crypto.createHash('sha512').update(process.argv[1]).digest('hex');
     const key = sha256(process.env.NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY);
     process.stdout.write(bytesToHex(managedNonce(xchacha20poly1305)(key).encrypt(utf8ToBytes(JSON.stringify({ data: hashed })))));`,
    JSON.stringify(options),
  );

  // Pelo próprio container: assim os dois processos são chamados do mesmo jeito, ao mesmo tempo.
  return await new Promise((resolve, reject) => {
    import('node:child_process').then(({ execFile }) =>
      execFile(
        'docker',
        [
          'exec',
          APP_CONTAINER,
          'node',
          '-e',
          `fetch('http://localhost:${port}/api/jobs/${options.name}/${id}', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Job-Id': '${id}', 'X-Job-Signature': '${signature}' }, body: process.argv[1] }).then((res) => console.log(res.status))`,
          JSON.stringify(options),
        ],
        { encoding: 'utf8' },
        (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
      ),
    );
  });
};

const status = () =>
  JSON.parse(db(`select coalesce((select row_to_json(s)::text from "RevalleSmtpStatus" s where id = 1), '{}')`));
const held = (envelopeId, kind = 'INVITE') =>
  db(
    `select status || coalesce(':' || reason, '') from "RevalleHeldEmail" where "envelopeId" = '${envelopeId}' and kind = '${kind}' order by "createdAt", id`,
  )
    .split('\n')
    .filter(Boolean);
const countMails = async (email) => (await mailsTo(email)).length;
const probeNow = () =>
  db(`update "RevalleSmtpStatus" set "nextProbeAt" = now() where id = 1 and "nextProbeAt" is not null`);
const health = async (cookie = fx.adminCookie) => await trpcAs(cookie, 'query', 'revalle.emailHealth.get', undefined);

/** Documento com um destinatário de fora da empresa (ou os informados), já distribuído por e-mail. */
const send = async (name, { recipients, meta, waitHeld = true } = {}) => {
  const people = recipients ?? [{ email: unique(name), name: `Pessoa ${name}` }];
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: `[TESTE] queda ${name} ${RUN}`,
      meta: { distributionMethod: 'EMAIL', ...meta },
      recipients: people,
    }),
  );

  assert.equal(created.status, 200, created.text);

  const distributed = await distribute(created.id);

  assert.equal(distributed.length, people.length);

  if (waitHeld) {
    await waitFor(() => held(created.id).length === people.length, `${name}: o convite na fila`);
  }

  return {
    id: created.id,
    documentId: Number(created.envelope.secondaryId.split('_')[1]),
    recipients: distributed,
    recipientId: distributed[0].id,
    token: distributed[0].token,
    email: people[0].email,
  };
};

const resend = (doc) =>
  api('POST', '/envelope/redistribute', { envelopeId: doc.id, recipients: doc.recipients.map(({ id }) => id) });

const stepOf = async (doc) => {
  const res = await fetchIdempotent(`${BASE_URL}/t/${fx.teamUrl}/documents/${doc.id}/envios`, {
    headers: { Cookie: fx.userCookie, Accept: 'application/json' },
  });

  assert.equal(res.status, 200, res.text);

  return res.body.recipients.find((item) => item.recipientId === doc.recipientId).steps[0];
};

/** O portão da assinatura: termo, CPF e data de nascimento. */
const gate = async (token) => {
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf.replace(/\D/g, '')}'`);
  await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });
  await trpc('revalle.gate.verifyIdentity', { token, ...MARIA });
  await trpc('revalle.gate.confirmIdentity', { token, isMe: true });
};

/** Fora do ar de verdade (a porta não atende), sem esperar os 2 minutos: as falhas ficam mais antigas por SQL. */
const goDown = async (next = { mode: 'REFUSED' }) => {
  await program(next);

  await waitFor(
    async () => {
      if (status().downSince) {
        return true;
      }

      await trpcAs(fx.adminCookie, 'mutation', 'revalle.emailHealth.test', undefined);
      db(
        `update "RevalleSmtpStatus" set "firstFailureAt" = "firstFailureAt" - interval '3 minutes', "connectionFailures" = greatest("connectionFailures", 2), "nextProbeAt" = now(), "lastProbeAt" = null where id = 1 and "connectionFailures" > 0`,
      );
      await sweep();

      return Boolean(status().downSince);
    },
    'o aviso acender',
    120_000,
  );
};

/** Uma falha de verdade para o contador sair do zero (a sonda só roda com suspeita). */
const firstFailure = async () => await send(`primeira-${Math.random().toString(36).slice(2, 7)}`);

const comeBack = async (next = { mode: 'UP' }) => {
  await program(next);
  await waitFor(
    async () => {
      probeNow();
      await sweep();

      return !status().downSince && status().connectionFailures === 0;
    },
    'o e-mail voltar',
    120_000,
  );
};

const reset = async () => {
  await program({ mode: 'UP' });
  db(`delete from "RevalleHeldEmail"`);
  db(`delete from "RevalleSmtpOutage"`);
  db(`delete from "RevalleSmtpStatus"`);
  db(`delete from "RateLimit"`);
};

const outageTest = (name, fn) =>
  test(name, { timeout: 900_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas');

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  await smtp();
  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.userCookie = await signIn(process.env.REVSIGN_USER_EMAIL, process.env.REVSIGN_USER_PASSWORD);
  fx.person = await createConfirmedAccount({
    email: `queda-comum-${RUN}@revalle.com.br`,
    name: 'Conta Comum',
    password: `Queda-${RUN}-Senha1`,
  });
  fx.ready = true;
  await reset();

  const probe = await send('time', { waitHeld: false });

  fx.teamUrl = db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${probe.id}'`);
  await waitFor(async () => (await countMails(probe.email)) === 1, 'o servidor falso entregar ao Mailpit');
});

beforeEach(async () => {
  if (fx.ready) {
    await reset();
  }
});

after(async () => {
  if (fx.ready) {
    await reset();
  }
});

outageTest('um tropeço isolado não acende o aviso, e o convite sai sozinho no minuto seguinte', async () => {
  await program({ mode: 'REFUSED' });

  const doc = await send('tropeco');

  assert.deepEqual(held(doc.id), ['WAITING']);
  assert.equal(data(await health()), null, 'uma falha não é queda');
  assert.equal(db(`select "sendStatus" from "Recipient" where id = ${doc.recipientId}`), 'NOT_SENT');
  assert.equal(db(`select status from "Envelope" where id = '${doc.id}'`), 'PENDING');

  const step = await stepOf(doc);

  assert.equal(step.label, 'Convite ainda não saiu');
  assert.equal(step.reached, false);
  assert.match(step.detail, /sozinho/);

  await program({ mode: 'UP' });
  // Sem empurrar: é o cron do app que confere e manda.
  await waitFor(async () => (await countMails(doc.email)) === 1, 'o convite sair pelo cron', 200_000);
  await waitFor(() => held(doc.id)[0] === 'SENT', 'a linha terminada');
  assert.equal((await stepOf(doc)).label, 'Enviado');
  assert.equal(db(`select "sendStatus" from "Recipient" where id = ${doc.recipientId}`), 'SENT');
  assert.equal(db(`select count(*) from "RevalleSmtpOutage"`), '0', 'tropeço não vira queda nem resumo');
  assert.equal(
    db(
      `select string_agg(type::text, ',' order by type::text) from "DocumentAuditLog" where "envelopeId" = '${doc.id}' and type in ('EMAIL_SENT', 'REVALLE_SEND_RECEIPT')`,
    ),
    'EMAIL_SENT,REVALLE_SEND_RECEIPT',
    'histórico e comprovante, uma vez',
  );
});

outageTest('sem mexer no relógio: o aviso acende depois de 2 minutos, com poucas tentativas', async () => {
  await program({ mode: 'REFUSED' });

  const startedAt = performance.now();

  await firstFailure();
  await waitFor(async () => data(await health()) !== null, 'o aviso acender sozinho', 330_000);

  const seconds = (performance.now() - startedAt) / 1000;

  assert.ok(seconds >= 115, `acendeu em ${seconds.toFixed(0)} s`);

  const now = status();

  assert.ok(now.connectionFailures <= 6, `tentativas até acender: ${now.connectionFailures}`);
  assert.equal(now.failedSends, 1, 'as conferências não contam como envio');
});

outageTest('quem pede o código lê o motivo na hora, sem gastar o limite, até o teto próprio', async () => {
  const doc = await send('codigo', { waitHeld: false });

  await waitFor(async () => (await countMails(doc.email)) === 1, 'o convite');
  await program({ mode: 'REFUSED' });
  await firstFailure();
  await goDown();
  db(`delete from "RateLimit"`);

  const used = () =>
    Number(
      db(
        `select coalesce(max(count), 0) from "RateLimit" where action = 'auth.request-2fa-email' and key = 'id:${doc.token}'`,
      ),
    );
  const statuses = [];

  for (let index = 0; index < 18; index += 1) {
    const startedAt = performance.now();
    const res = await trpc('document.accessAuth.request2FAEmail', { token: doc.token });

    statuses.push(res.status);

    if (index === 0) {
      assert.ok(performance.now() - startedAt < 5000, 'não espera os 30 segundos da conexão');
      assert.equal(errorOf(res).code, 'REVALLE_EMAIL_DOWN');
      assert.ok(errorOf(res).userMessage.startsWith(CODE_TEXT), res.text);
      assert.ok(!/fake-smtp|test-user|1025|not-a-secret/.test(res.text), 'sem dados do servidor');
    }

    if (index === 9) {
      assert.equal(used(), 0, '10 pedidos devolvidos');
    }
  }

  // Teto: 10 devolvidos e os 5 de sempre; depois, o limite recusa (a rota do upstream responde 500 a quem passou dele).
  assert.deepEqual(statuses.slice(0, 15), Array(15).fill(503));
  assert.ok(
    statuses.slice(15).every((value) => value === 500 || value === 429),
    `depois do teto: ${statuses.slice(15)}`,
  );

  db(`delete from "RateLimit"`);

  for (let index = 0; index < 4; index += 1) {
    await trpc('document.accessAuth.request2FAEmail', { token: doc.token });
  }

  await comeBack();

  const { requested, code } = await requestEmailCode({ token: doc.token, email: doc.email });

  assert.equal(requested.status, 200, requested.text);
  assert.match(code, /^\d{6}$/);
});

outageTest('Formulários: o mesmo texto, e o pedido não gasta o limite da pessoa', async () => {
  const cpf = '39053344705';

  db(`delete from "RevalleHrPersonalEmail" where cpf = '${cpf}'`);
  db(`insert into "RevalleHrPersonalEmail" (cpf, email) values ('${cpf}', '${unique('form')}')`);

  const saved = await trpcAs(fx.adminCookie, 'mutation', 'revalle.forms.save', {
    definition: {
      kind: 'TERM_ACCEPT',
      title: `Queda ${RUN}`,
      intro: '',
      termText: 'Texto fictício do termo.',
      questions: [],
      audience: { mode: 'ALL' },
      closesAt: null,
    },
  });

  assert.equal(saved.status, 200, saved.text);
  fx.formCode = data(saved).code;

  const pub = (procedure, input) => trpc(`revalle.forms.public.${procedure}`, { code: fx.formCode, ...input });
  const { pass } = data(await pub('verify', { cpf, birthDate: '07/03/1990' }));

  await program({ mode: 'REFUSED' });
  await firstFailure();
  await goDown();
  db(`delete from "RateLimit"`);

  for (let index = 0; index < 8; index += 1) {
    const res = await pub('sendCode', { pass, choice: { target: 'SOLIDES' } });

    assert.equal(res.status, 503, res.text);
    assert.ok(errorOf(res).userMessage.startsWith(CODE_TEXT), res.text);
  }

  assert.equal(
    db(
      `select coalesce(sum(count), 0) from "RateLimit" where action in ('revalle.form-code-send', 'revalle.form-code-send-day', 'revalle.form-code-address')`,
    ),
    '0',
    'nenhum limite gasto',
  );

  await comeBack();
  assert.equal((await pub('sendCode', { pass, choice: { target: 'SOLIDES' } })).status, 200, 'na volta, sai na hora');
});

outageTest(
  'o aviso é só do administrador, sem dados do servidor; "Testar agora" no máximo uma vez por minuto',
  async () => {
    await program({ mode: 'REFUSED' });
    await firstFailure();
    await goDown();

    const res = await health();
    const shown = data(res);

    assert.equal(shown.kind, 'CONNECTION');
    assert.match(shown.since, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    assert.match(shown.counts, /não sa(iu|íram) até agora/);
    assert.match(shown.counts, /na fila/);
    assert.match(shown.advice, /firewall/);
    assert.ok(!/fake-smtp|test-user|1025|not-a-secret/.test(res.text), 'sem dados do servidor');

    assert.equal((await health(fx.person.cookie)).status, 403);
    assert.equal((await health('')).status, 401);
    assert.equal((await trpcAs(fx.person.cookie, 'mutation', 'revalle.emailHealth.test', undefined)).status, 403);

    db(`update "RevalleSmtpStatus" set "lastProbeAt" = null where id = 1`);

    const test = async () =>
      data(await trpcAs(fx.adminCookie, 'mutation', 'revalle.emailHealth.test', undefined)).result;

    assert.equal(await test(), 'DOWN');
    assert.equal(await test(), 'TOO_SOON');

    await program({ mode: 'UP' });
    db(`update "RevalleSmtpStatus" set "lastProbeAt" = now() - interval '61 seconds' where id = 1`);
    assert.equal(await test(), 'UP');
    assert.equal(data(await health()), null, 'o aviso some');
  },
);

outageTest(
  'na volta: cada convite sai uma vez só, com dois processos ao mesmo tempo, e só o que ainda faz sentido',
  async () => {
    const seenBefore = await mailIdsTo(admin.email);

    await program({ mode: 'REFUSED' });
    await firstFailure();
    await goDown();

    const docs = {};

    for (const name of [
      'normal1',
      'normal2',
      'normal3',
      'normal4',
      'normal5',
      'normal6',
      'cancelado',
      'concluiu',
      'trocou',
      'tirada',
      'reenviado',
      'expirou',
    ]) {
      docs[name] = await send(name);
    }

    // Reenviar durante a queda: o motivo na tela, e o convite continua na fila.
    const refused = await resend(docs.reenviado);

    assert.equal(refused.status, 503, refused.text);
    assert.ok(
      refused.text.includes('REVALLE_EMAIL_DOWN') || refused.text.includes('E-mail sending is down'),
      refused.text,
    );
    assert.deepEqual(held(docs.reenviado.id), ['WAITING']);

    const newEmail = unique('trocou-novo');

    const cancelled = await api('POST', '/envelope/cancel', { envelopeId: docs.cancelado.id });

    assert.equal(cancelled.status, 200, cancelled.text);
    db(`update "Recipient" set "signingStatus" = 'SIGNED', "signedAt" = now() where id = ${docs.concluiu.recipientId}`);
    db(`update "Recipient" set email = '${newEmail}' where id = ${docs.trocou.recipientId}`);
    db(`delete from "Recipient" where id = ${docs.tirada.recipientId}`);
    db(`update "Recipient" set "expiresAt" = now() - interval '1 minute' where id = ${docs.expirou.recipientId}`);

    // Outro processo do app, no mesmo banco.
    execFileSync('docker', ['exec', '-d', '-e', 'PORT=3001', APP_CONTAINER, 'node', 'build/server/main.js']);
    await waitFor(() => {
      try {
        return inApp(`fetch('http://localhost:3001/api/health').then((res) => console.log(res.status))`) === '200';
      } catch {
        return false;
      }
    }, 'o segundo processo');

    try {
      // Volta devagar: cada mensagem demora, para os dois processos se cruzarem.
      await program({ mode: 'UP', delayMs: 700 });
      await fake('/__reset', {});
      db(`update "RevalleSmtpStatus" set "nextProbeAt" = now() where id = 1`);
      await waitFor(async () => {
        await sweep();

        return !status().downSince;
      }, 'o e-mail voltar');

      // Reenvio à mão antes de a fila chegar nele, ao mesmo tempo que as duas varreduras.
      const [byHand] = await Promise.all([resend(docs.reenviado), sweep(), sweep(3001), sweep(), sweep(3001)]);

      assert.equal(byHand.status, 200, byHand.text);

      await waitFor(
        async () => {
          await Promise.all([sweep(), sweep(3001)]);

          return db(`select count(*) from "RevalleHeldEmail" where status in ('WAITING', 'SENDING')`) === '0';
        },
        'a fila esvaziar',
        240_000,
      );

      for (const name of ['normal1', 'normal2', 'normal3', 'normal4', 'normal5', 'normal6', 'reenviado']) {
        assert.equal(await countMails(docs[name].email), 1, `${name}: um e-mail só`);
        assert.equal(
          db(
            `select count(*) from "DocumentAuditLog" where "envelopeId" = '${docs[name].id}' and type = 'REVALLE_SEND_RECEIPT'`,
          ),
          '1',
          `${name}: um comprovante só`,
        );
      }

      // `cancelado` recebe só o aviso de cancelamento, nunca o convite.
      const invites = (await smtp()).messages.flatMap(({ to }) => to);

      for (const name of ['concluiu', 'trocou', 'tirada', 'expirou']) {
        assert.equal(await countMails(docs[name].email), 0, `${name}: nenhum e-mail`);
      }

      assert.ok(!invites.includes(docs.cancelado.email), 'cancelado: nenhum e-mail depois da volta');
      assert.equal(await countMails(newEmail), 0, 'o endereço novo também não recebe sozinho');

      assert.deepEqual(held(docs.cancelado.id), ['DROPPED:NOT_PENDING']);
      assert.deepEqual(held(docs.concluiu.id), ['DROPPED:DONE']);
      assert.deepEqual(held(docs.trocou.id), ['MANUAL:EMAIL_CHANGED']);
      assert.deepEqual(held(docs.expirou.id), ['MANUAL:LINK_EXPIRED']);
      assert.match(held(docs.reenviado.id)[0], /^(DROPPED:ALREADY_SENT|SENT)$/);
      assert.match((await stepOf(docs.trocou)).detail, /Reenviar/);

      // O resumo aos administradores: um por pessoa.
      await waitFor(
        () => db(`select count(*) from "RevalleSmtpOutage" where "summarySentAt" is not null`) === '1',
        'o resumo sair',
      );
      assert.equal(db(`select count(*) from "RevalleSmtpOutage"`), '1');
      assert.equal(
        (await mailsTo(admin.email)).filter(
          ({ ID, Subject }) => !seenBefore.has(ID) && Subject === 'O envio de e-mails do RevSign voltou',
        ).length,
        1,
        'um resumo para o administrador',
      );
    } finally {
      execFileSync('docker', [
        'exec',
        APP_CONTAINER,
        'sh',
        '-c',
        `for p in /proc/[0-9]*; do if tr '\\0' '\\n' < $p/environ 2>/dev/null | grep -qx PORT=3001; then kill -9 \${p#/proc/}; fi; done; true`,
      ]);
    }
  },
);

outageTest('no máximo 5 por minuto na volta', async () => {
  await program({ mode: 'REFUSED' });

  const docs = [];

  for (let index = 0; index < 7; index += 1) {
    docs.push(await send(`ritmo${index}`));
  }

  // Suspeita: enquanto a conferência não passa, nada sai.
  db(`update "RevalleSmtpStatus" set "nextProbeAt" = now() + interval '1 hour' where id = 1`);
  await sweep();
  assert.equal(db(`select count(*) from "RevalleHeldEmail" where status = 'WAITING'`), '7');

  await program({ mode: 'UP' });
  db(`update "RevalleSmtpStatus" set "nextProbeAt" = now() where id = 1`);

  const before = Number(db(`select coalesce(sum(count), 0) from "RevalleEmailSendBucket"`) || 0);

  await sweep();

  const sent = Number(db(`select count(*) from "RevalleHeldEmail" where status = 'SENT'`));

  // O cron do app pode ter passado no mesmo instante: então são 2 lotes, e já não sobra nada para medir.
  assert.ok(sent === 5 || sent === 7, `saíram ${sent}`);
  assert.ok(Number(db(`select coalesce(sum(count), 0) from "RevalleEmailSendBucket"`)) >= before + 5);

  await waitFor(async () => {
    await sweep();

    return db(`select count(*) from "RevalleHeldEmail" where status = 'SENT'`) === '7';
  }, 'o resto sair');

  for (const doc of docs) {
    assert.equal(await countMails(doc.email), 1);
  }
});

outageTest('o app reinicia durante a queda e no meio de um envio: nada se perde e nada sai duas vezes', async () => {
  await program({ mode: 'REFUSED' });
  await firstFailure();
  await goDown();

  const waiting = await send('reinicio');

  execFileSync('docker', ['restart', '-t', '1', APP_CONTAINER]);
  await waitApp();
  assert.notEqual(data(await health()), null, 'a queda vale depois do reinício');
  assert.deepEqual(held(waiting.id), ['WAITING']);

  // Na volta, cai no meio do envio: o servidor já recebeu a mensagem, mas o app não viu a resposta.
  db(`delete from "RevalleHeldEmail" where "envelopeId" <> '${waiting.id}'`);
  await program({ mode: 'UP', delayMs: 20_000 });
  await fake('/__reset', {});
  db(`update "RevalleSmtpStatus" set "nextProbeAt" = now() where id = 1`);
  void sweep().catch(() => {});
  await waitFor(async () => (await smtp()).messages.some(({ to }) => to.includes(waiting.email)), 'a mensagem chegar');
  assert.deepEqual(held(waiting.id), ['SENDING']);
  execFileSync('docker', ['kill', APP_CONTAINER]);
  execFileSync('docker', ['start', APP_CONTAINER]);
  await waitApp();
  await program({ mode: 'UP' });

  await sweep();
  assert.deepEqual(held(waiting.id), ['SENDING'], 'ainda pode estar saindo: ninguém manda outro');

  db(`update "RevalleHeldEmail" set "claimedAt" = now() - interval '16 minutes' where "envelopeId" = '${waiting.id}'`);
  await sweep();
  assert.deepEqual(held(waiting.id), ['MANUAL:DOUBT']);
  await sweep();
  assert.equal(
    (await smtp()).messages.filter(({ to }) => to.includes(waiting.email)).length,
    1,
    'em dúvida, não sai de novo sozinho',
  );
});

outageTest('senha recusada: acende em 2, para de tentar, e uma tentativa por reinício ou pelo botão', async () => {
  await program({ mode: 'AUTH' });

  const first = await send('senha1');

  assert.equal(data(await health()), null, 'uma recusa só ainda não');

  const second = await send('senha2');

  const shown = await waitFor(async () => data(await health()), 'o aviso da senha');

  assert.equal(shown.kind, 'AUTH');
  assert.match(shown.advice, /usuário ou a senha/);
  assert.equal(status().nextProbeAt, null);

  const { connections } = await fake('/__reset', {});

  assert.equal(connections, 0);
  await sweep();
  await sweep();

  const third = await send('senha3');

  assert.equal((await smtp()).connections, 0, 'nenhuma tentativa nova com a senha recusada');

  // Corrigir a variável reinicia o app: uma tentativa, e a fila anda.
  await program({ mode: 'UP' });
  db(`update "RevalleSmtpStatus" set "lastProbeAt" = null where id = 1`);
  execFileSync('docker', ['restart', '-t', '1', APP_CONTAINER]);
  await waitApp();
  await waitFor(
    async () => {
      await sweep();

      return (
        (await countMails(first.email)) === 1 &&
        (await countMails(second.email)) === 1 &&
        (await countMails(third.email)) === 1
      );
    },
    'os três convites',
    120_000,
  );
  assert.equal(data(await health()), null);
});

outageTest('recusa de um destinatário não é queda; conexão que cai no meio fica só para reenvio à mão', async () => {
  const bad = unique('recusado');

  await program({ mode: 'UP', reject: [bad] });

  const refused = await send('recusado', { recipients: [{ email: bad, name: 'Endereço Ruim' }], waitHeld: false });

  await waitFor(
    () =>
      Number(
        db(
          `select count(*) from "BackgroundJob" where "jobId" = 'send.signing.requested.email' and payload->>'recipientId' = '${refused.recipientId}' and status = 'FAILED'`,
        ),
      ) > 0,
    'o job falhar como sempre',
  );
  assert.deepEqual(held(refused.id), [], 'não entra na fila');
  assert.equal(status().connectionFailures ?? 0, 0);

  await program({ mode: 'DROP' });
  await fake('/__reset', {});

  const doubtful = await send('duvida');

  assert.deepEqual(held(doubtful.id), ['MANUAL:DOUBT']);
  await program({ mode: 'UP' });
  probeNow();
  await sweep();
  await sweep();
  assert.equal(await countMails(doubtful.email), 0);

  const step = await stepOf(doubtful);

  assert.equal(step.label, 'Convite ainda não saiu');
  assert.match(step.detail, /Reenviar/);

  assert.equal((await resend(doubtful)).status, 200);
  await waitFor(async () => (await countMails(doubtful.email)) === 1, 'o reenvio à mão');
  assert.equal((await stepOf(doubtful)).label, 'Enviado');
});

outageTest('lembrete e aviso de conclusão esperam a volta, uma vez cada', async () => {
  const signer = await send('conclui', { waitHeld: false });
  const reminded = await send('lembrete', { waitHeld: false });

  await waitFor(
    async () => (await countMails(signer.email)) === 1 && (await countMails(reminded.email)) === 1,
    'os convites',
  );

  const field = db(`select id from "Field" where "recipientId" = ${signer.recipientId} and type = 'SIGNATURE'`);

  await gate(signer.token);

  const signed = await trpc('envelope.field.sign', {
    token: signer.token,
    fieldId: Number(field),
    fieldValue: { type: 'SIGNATURE', value: 'Pessoa conclui' },
  });

  assert.equal(signed.status, 200, signed.text);

  const { code } = await requestEmailCode({ token: signer.token, email: signer.email });

  await program({ mode: 'REFUSED' });
  await firstFailure();
  await goDown();

  const completed = await completeWithSentCode({ token: signer.token, documentId: signer.documentId, code });

  assert.equal(completed.status, 200, completed.text);
  await waitFor(() => held(signer.id, 'COMPLETED').length === 2, 'os avisos de conclusão na fila', 120_000);

  const before = await countMails(signer.email);

  db(
    `update "Recipient" set "nextReminderAt" = now() - interval '1 minute', "lastReminderSentAt" = null where id = ${reminded.recipientId}`,
  );
  await sleep(70_000);

  const [count, next] = db(
    `select "reminderCount" || '|' || ("nextReminderAt" is not null) from "Recipient" where id = ${reminded.recipientId}`,
  ).split('|');

  assert.equal(count, '0', 'o lembrete não foi gasto');
  assert.equal(next, 'true');

  await comeBack();
  await waitFor(
    async () => {
      await sweep();

      return held(signer.id, 'COMPLETED').every((row) => row === 'SENT');
    },
    'os avisos de conclusão saírem',
    120_000,
  );
  assert.equal(await countMails(signer.email), before + 1);
  await waitFor(async () => (await countMails(reminded.email)) === 2, 'o lembrete', 200_000);
  await sleep(3000);
  assert.equal(await countMails(reminded.email), 2);
});

outageTest('na tela, a 1280 e 390 px', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('imagem do Playwright não está nesta máquina');

    return;
  }

  // Quem só marca como visto não tem campo a preencher: vai direto para o código.
  const ready = await send('tela-codigo', {
    recipients: [
      { email: unique('tela-codigo'), name: 'Vera Código', role: 'VIEWER', fields: [] },
      { email: unique('tela-codigo-b'), name: 'Ana Assina' },
    ],
    waitHeld: false,
  });

  await waitFor(async () => (await countMails(ready.email)) === 1, 'o convite');

  await gate(ready.token);
  // O teste dos Formulários acabou de mandar um código para a mesma pessoa: a espera de 60 s não é o que se quer ver aqui.
  db(`update "RevalleFormEmailCheck" set "lastSentAt" = null where "formTitle" = 'Queda ${RUN}'`);

  // Uma nota já enviada, com um de cada papel; quem só visualiza abriu o link e não marcou como visto.
  await ensureInvoiceAccounts(fx.adminCookie);

  const invoice = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: `[TESTE NF] queda papeis ${RUN}`,
      pdf: invoicePdfFile({ variant: `queda-${RUN}` }),
      meta: { distributionMethod: 'EMAIL' },
      recipients: [
        { email: staff('nota-assina'), name: 'Ana Assina' },
        { email: staff('nota-aprova'), name: 'Bruno Aprova', role: 'APPROVER' },
        { email: staff('nota-ve'), name: 'Vera Vê', role: 'VIEWER', fields: [] },
      ],
    }),
  );

  assert.equal(invoice.status, 200, invoice.text);

  const chosen = await chooseInvoice({ cookie: fx.userCookie, envelopeId: invoice.id });

  assert.equal(chosen.status, 200, chosen.text);

  const viewer = (await distribute(invoice.id)).find(({ role }) => role === 'VIEWER');

  await waitFor(async () => (await countMails(staff('nota-ve'))) === 1, 'o convite da nota');
  await fetchIdempotent(`${BASE_URL}/sign/${viewer.token}`);

  await program({ mode: 'REFUSED' });
  await firstFailure();
  await goDown();

  const doc = await send('tela', {
    recipients: [
      { email: unique('tela'), name: 'Ana Assina' },
      { email: unique('tela-aprova'), name: 'Bruno Aprova', role: 'APPROVER' },
      { email: unique('tela-ve'), name: 'Vera Vê', role: 'VIEWER', fields: [] },
    ],
  });

  const browser = await runBrowserScript({
    script: 'email-outage.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl: fx.teamUrl,
      ids: { held: doc.id, invoice: invoice.id },
      signToken: ready.token,
      formCode: fx.formCode,
      cookies: { admin: fx.adminCookie, owner: fx.userCookie, person: fx.person.cookie },
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
    timeout: 480_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
