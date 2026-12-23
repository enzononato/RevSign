// v.56: confirmação de conta. Cadastro de novo com o e-mail de uma conta sem confirmar recomeça o cadastro (dados
// conferidos de novo, senha trocada, link anterior vencido, e-mail novo); o "Reenviar" da página tem a trava de 2
// minutos; o Admin → Pessoas lista as contas sem confirmar com "Reenviar" e "Reenviar para todos" (403 para quem não é
// admin); e, com o servidor de e-mail fora do ar, o e-mail de confirmação volta sozinho quando ele volta.
// Precisa da stack com NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=required (padrão) e do Mailpit (revsign-hml-mailpit-1).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';

import {
  appContainerEnv,
  BASE_URL,
  db,
  mailIdsTo,
  postSignup,
  SIGNUP_COLABORADOR,
  signIn,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

const MAILPIT_CONTAINER = 'revsign-hml-mailpit-1';
const SUFFIX = randomUUID().slice(0, 8);
const PASSWORD = 'Revalle-Teste-2026!';
const NEW_PASSWORD = 'Revalle-Outra-2026!';
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
const newEmail = (label) => `conf-${label}-${SUFFIX}@revalle.com.br`;
const origin = new URL(BASE_URL).origin;

const withIdentity = (person) => ({ revalleCpf: person.cpf, revalleBirthDate: person.birthDate });
const signup = (email, fields = {}) => postSignup({ name: 'Teste Cadastro', email, password: PASSWORD, ...fields });

const userIdOf = (email) => Number(db(`select id from "User" where email = ${sql(email)}`));
const tokensOf = (email) =>
  db(
    `select t.token || '|' || (t.expires > now()) from "VerificationToken" t join "User" u on u.id = t."userId"
     where u.email = ${sql(email)} and t.identifier = 'confirmation-email' order by t."createdAt"`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [token, valid] = line.split('|');

      return { token, valid: valid === 'true' };
    });

// O link do e-mail fica 3 minutos mais velho: passa da trava de 2 minutos sem esperar.
const ageTokens = (email) =>
  db(
    `update "VerificationToken" set "createdAt" = "createdAt" - interval '3 minutes'
     where "userId" = (select id from "User" where email = ${sql(email)})`,
  );

const confirmationMail = (email, seen, what) =>
  waitNewMail(email, seen, { matches: (mail) => /\/verify-email\//.test(mail.HTML ?? ''), what });

const tokenOfMail = (mail) => mail.HTML.match(/\/verify-email\/([A-Za-z0-9_-]+)/)?.[1];

const verify = async (token) => {
  const res = await fetch(`${BASE_URL}/api/auth/email-password/verify-email`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });

  return { status: res.status, body: await res.json().catch(() => null) };
};

const resend = (email) =>
  fetch(`${BASE_URL}/api/auth/email-password/resend-verify-email`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.251' },
    body: JSON.stringify({ email }),
  });

// O login como a tela faz (com o token CSRF): devolve o código do erro, ou null quando entra.
const authorize = async (email, password) => {
  const csrf = await fetch(`${BASE_URL}/api/auth/csrf`, { headers: { Origin: origin } });
  const cookie = csrf.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const { csrfToken } = await csrf.json();

  const res = await fetch(`${BASE_URL}/api/auth/email-password/authorize`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie, 'X-Forwarded-For': '203.0.113.252' },
    body: JSON.stringify({ email, password, csrfToken }),
  });

  return res.ok ? null : ((await res.json().catch(() => null))?.code ?? `HTTP ${res.status}`);
};

const data = (res) => res.body?.result?.data?.json;

const created = [];

const resetLimits = () => {
  db(
    `delete from "RateLimit" where action in ('revalle.signup-identity', 'auth.resend-verify-email', 'auth.signup', 'auth.login')`,
  );
  db(`delete from "RevalleEmailLink" where cpf in (${sql(SIGNUP_COLABORADOR.cpf)}, ${sql(MARIA.cpf)})`);
  db(`delete from "RevalleSignupIdentity" where cpf in (${sql(SIGNUP_COLABORADOR.cpf)}, ${sql(MARIA.cpf)})`);
};

const createPending = async (label) => {
  const email = newEmail(label);
  const seen = await mailIdsTo(email);
  const res = await signup(email, withIdentity(SIGNUP_COLABORADOR));

  assert.equal(res.status, 201, res.text);
  created.push(email);

  return { email, firstMail: await confirmationMail(email, seen, 'primeiro e-mail de confirmação') };
};

before(() => {
  assert.equal(
    appContainerEnv('NEXT_PRIVATE_REVALLE_IDENTITY_CHECK') || 'required',
    'required',
    'a stack está com a verificação de identidade desligada: este arquivo não vale nela',
  );
});

beforeEach(resetLimits);

after(() => {
  for (const email of created) {
    db(`delete from "User" where email = ${sql(email)}`);
  }

  resetLimits();
});

test('cadastro de novo com o mesmo e-mail sem confirmar recomeça: mesma conta, senha nova, link anterior vencido', async () => {
  const { email, firstMail } = await createPending('recomeca');
  const userId = userIdOf(email);
  const orgsBefore = db(`select count(*) from "Organisation" where "ownerUserId" = ${userId}`);
  const oldToken = tokenOfMail(firstMail);

  const seen = await mailIdsTo(email);
  const res = await postSignup({
    name: 'Nome Corrigido',
    email: email.toUpperCase().replace(/@.*/, (domain) => domain.toLowerCase()),
    password: NEW_PASSWORD,
    ...withIdentity(SIGNUP_COLABORADOR),
  });

  assert.equal(res.status, 201, res.text);

  const newMail = await confirmationMail(email, seen, 'e-mail do cadastro recomeçado');
  const newToken = tokenOfMail(newMail);

  assert.notEqual(newToken, oldToken);
  // Nada duplicado: a mesma conta, a mesma organização pessoal, um CPF guardado.
  assert.equal(db(`select count(*) from "User" where lower(email) = ${sql(email)}`), '1');
  assert.equal(userIdOf(email), userId);
  assert.equal(db(`select count(*) from "Organisation" where "ownerUserId" = ${userId}`), orgsBefore);
  assert.equal(db(`select count(*) from "RevalleSignupIdentity" where "userId" = ${userId}`), '1');
  assert.equal(db(`select name from "User" where id = ${userId}`), 'Nome Corrigido');

  // Senha nova vale (a conta ainda não confirmada: "Unverified email"); a antiga, não.
  assert.equal(await authorize(email, NEW_PASSWORD), 'UNVERIFIED_EMAIL');
  assert.equal(await authorize(email, PASSWORD), 'INVALID_CREDENTIALS');

  const tokens = tokensOf(email);

  assert.equal(tokens.find((token) => token.token === oldToken)?.valid, false, 'o link anterior deveria ter vencido');
  assert.equal(tokens.find((token) => token.token === newToken)?.valid, true);

  // O link anterior diz que venceu; o novo confirma.
  assert.equal((await verify(oldToken)).body?.state, 'EXPIRED');
  assert.equal((await verify(newToken)).body?.state, 'VERIFIED');
  assert.equal(db(`select count(*) from "RevalleEmailLink" where email = ${sql(email)}`), '1');
});

test('recomeçar sem CPF ou com os dados de outra pessoa é recusado, e nada muda', async () => {
  const { email } = await createPending('recusa');
  const hashBefore = db(`select password from "User" where email = ${sql(email)}`);

  const missing = await signup(email, { password: NEW_PASSWORD });

  assert.equal(missing.status, 400, missing.text);
  assert.equal(missing.body.code, 'SIGNUP_RESTART_IDENTITY_REQUIRED');

  const other = await signup(email, { password: NEW_PASSWORD, ...withIdentity(MARIA) });

  assert.equal(other.status, 400, other.text);
  assert.equal(other.body.code, 'SIGNUP_RESTART_MISMATCH');

  const wrongDate = await signup(email, {
    password: NEW_PASSWORD,
    revalleCpf: SIGNUP_COLABORADOR.cpf,
    revalleBirthDate: '01/01/1970',
  });

  assert.equal(wrongDate.body.code, 'SIGNUP_IDENTITY_INVALID');
  assert.equal(db(`select password from "User" where email = ${sql(email)}`), hashBefore);
});

test('conta confirmada continua com ALREADY_EXISTS', async () => {
  const { email, firstMail } = await createPending('confirmada');

  assert.equal((await verify(tokenOfMail(firstMail))).body?.state, 'VERIFIED');

  const again = await signup(email, { password: NEW_PASSWORD, ...withIdentity(SIGNUP_COLABORADOR) });

  assert.equal(again.body.code, 'ALREADY_EXISTS', again.text);
});

test('o "Reenviar" da página manda no máximo um e-mail a cada 2 minutos, sem revelar se a conta existe', async () => {
  const { email } = await createPending('reenviar');

  // Logo depois do cadastro: trava de 2 minutos, nenhum e-mail novo.
  const seen = await mailIdsTo(email);

  assert.equal((await resend(email)).status, 201);
  await sleep(4000);
  assert.equal((await mailIdsTo(email)).size, seen.size, 'não deveria sair outro e-mail em menos de 2 minutos');

  // Passados os 2 minutos (e com o e-mail em maiúsculas): sai um e-mail novo.
  ageTokens(email);
  assert.equal((await resend(email.toUpperCase())).status, 201);
  await confirmationMail(email, seen, 'e-mail reenviado pela página');

  // Conta que não existe: a mesma resposta.
  assert.equal((await resend(newEmail('ninguem'))).status, 201);
});

test('Admin → Pessoas: contas sem confirmar, "Reenviar" e "Reenviar para todos"; 403 para quem não é admin', async () => {
  const { email } = await createPending('admin');
  const userId = userIdOf(email);
  const adminCookie = await signIn(admin.email, admin.password);
  const userCookie = await signIn(user.email, user.password);

  const denied = await trpcAs(userCookie, 'query', 'revalle.people.unconfirmed.list');

  assert.equal(denied.status, 403, denied.text);
  assert.equal((await trpcAs(userCookie, 'mutation', 'revalle.people.unconfirmed.resendAll', {})).status, 403);

  const list = data(await trpcAs(adminCookie, 'query', 'revalle.people.unconfirmed.list'));
  const row = list.accounts.find((account) => account.email === email);

  assert.ok(row, 'a conta pendente deveria estar na lista');
  assert.equal(row.sendCount, 1);
  assert.ok(row.lastEmailAt);
  assert.ok(list.total >= 1);

  const tooSoon = data(await trpcAs(adminCookie, 'mutation', 'revalle.people.unconfirmed.resend', { userId }));

  assert.equal(tooSoon.result, 'TOO_SOON');

  ageTokens(email);

  const seen = await mailIdsTo(email);
  const sent = data(await trpcAs(adminCookie, 'mutation', 'revalle.people.unconfirmed.resend', { userId }));

  assert.equal(sent.result, 'SENT');
  await confirmationMail(email, seen, 'e-mail do "Reenviar" do admin');

  const all = data(await trpcAs(adminCookie, 'mutation', 'revalle.people.unconfirmed.resendAll', {}));

  assert.ok(all.total >= 1);
  assert.equal(db(`select retry from "RevalleConfirmationResend" where "userId" = ${userId}`), 'f');

  // Conta confirmada sai da lista (e da fila, sem e-mail, na próxima varredura).
  db(`update "User" set "emailVerified" = now() where id = ${userId}`);

  const after = data(await trpcAs(adminCookie, 'query', 'revalle.people.unconfirmed.list'));

  assert.equal(
    after.accounts.some((account) => account.email === email),
    false,
  );
  db(`delete from "RevalleConfirmationResend"`);
});

test('servidor de e-mail fora do ar: a confirmação fica para depois, o Admin vê a falha e o e-mail sai quando ele volta', {
  timeout: 6 * 60_000,
}, async () => {
  const { email } = await createPending('smtp');
  const userId = userIdOf(email);

  ageTokens(email);
  execFileSync('docker', ['stop', MAILPIT_CONTAINER], { stdio: 'ignore' });

  try {
    assert.equal((await resend(email)).status, 201);

    let retryRow = '';

    for (let i = 0; i < 60 && !retryRow; i += 1) {
      await sleep(1000);
      retryRow = db(`select retry || '|' || attempts from "RevalleConfirmationResend" where "userId" = ${userId}`);
    }

    assert.equal(retryRow, 'true|1', 'a falha deveria marcar a nova tentativa');

    const status = db(`select "failuresSinceSuccess" > 0 and "lastErrorCode" is not null from "RevalleSmtpStatus"`);

    assert.equal(status, 't');

    const adminCookie = await signIn(admin.email, admin.password);
    const list = data(await trpcAs(adminCookie, 'query', 'revalle.people.unconfirmed.list'));

    assert.ok(list.smtp.failuresSinceSuccess > 0);
    assert.ok(list.accounts.find((account) => account.email === email)?.retryAt);
    // O link que não saiu não conta como e-mail enviado.
    assert.equal(list.accounts.find((account) => account.email === email)?.sendCount, 1);
  } finally {
    execFileSync('docker', ['start', MAILPIT_CONTAINER], { stdio: 'ignore' });
  }

  await sleep(3000);

  // Sem esperar os 2 minutos da espera: a nova tentativa fica vencida e a varredura de cada minuto manda.
  const seen = await mailIdsTo(email);

  db(`update "RevalleConfirmationResend" set "notBefore" = now() - interval '1 minute' where "userId" = ${userId}`);

  await waitNewMail(email, seen, {
    matches: (mail) => /\/verify-email\//.test(mail.HTML ?? ''),
    what: 'e-mail da nova tentativa',
    timeoutMs: 150_000,
  });

  for (let i = 0; i < 20; i += 1) {
    if (db(`select count(*) from "RevalleConfirmationResend" where "userId" = ${userId}`) === '0') {
      break;
    }

    await sleep(500);
  }

  assert.equal(db(`select count(*) from "RevalleConfirmationResend" where "userId" = ${userId}`), '0');
  assert.equal(db(`select "failuresSinceSuccess" from "RevalleSmtpStatus"`), '0');
});
