// v.52: "E-mail mudou de dono". Roda contra a stack local.
//   - reconhecimento pelo e-mail do RH só de quem está ativo, e só quando é o único ativo com o e-mail;
//   - o admin marca a conta (não admin: 403; admin do sistema e conta de fora: 400): o vínculo sai, os documentos
//     pendentes voltam a pedir o CPF, as sessões caem, chega o e-mail e o histórico registra;
//   - a conta marcada só abre "Confirme seus dados"; o dono anterior, data errada e desligado não passam; a pessoa nova
//     passa, a conta fica no nome dela, o vínculo novo nasce e "Suas unidades" volta;
//   - "Desfazer" tira a marca.
//
// Pessoas FICTÍCIAS 21 a 26 de revalle/colaboradores/dev-seed.sql (bloco email-dono), exclusivas deste teste: o bloco
// idempotente é aplicado na base de teste do RH antes de começar. Sessões: REVSIGN_USER_* (não admin) e REVSIGN_ADMIN_*.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { ensureTestAccount, signInAs } from './account-helpers.mjs';
import {
  BASE_URL,
  createEnvelope,
  db,
  distribute,
  mailIdsTo,
  runBrowserScript,
  signIn,
  trpc,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const PREVIOUS = { cpf: '45000000110', birthDate: '11/02/1983', name: 'Teste Dono Anterior' };
const NEW_OWNER = { cpf: '45000000200', birthDate: '25/08/1997', name: 'Teste Dono Novo' };
const DISMISSED = { cpf: '45000000382', birthDate: '04/05/1975', email: 'dono-desligado@revalle.com.br' };
const DOUBLE_EMAIL = 'dono-duplo@revalle.com.br';
const SINGLE_EMAIL = 'dono-unico@revalle.com.br';
const CPFS = ['45000000110', '45000000200', '45000000382', '45000000463', '45000000544', '45000000625']
  .map((cpf) => `'${cpf}'`)
  .join(',');

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
const idOf = (email) => Number(db(`select id from "User" where email = ${sql(email)}`));
const eventsOf = (id) =>
  db(`select action || '|' || source from "RevalleUserStatusEvent" where "userId" = ${id} order by "createdAt", id`)
    .split('\n')
    .filter(Boolean);

const baseSql = (query) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'revsign-hml-colaboradores-db-1',
      'psql',
      '-U',
      'postgres',
      '-d',
      'colaboradores',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { encoding: 'utf8', input: query },
  ).trim();

const json = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json?.data?.appError ?? res.body?.error?.json?.message ?? res.text;

/** Página logada sem seguir o redirecionamento: devolve { status, location }. */
const page = async (cookie, path) => {
  const res = await fetch(`${BASE_URL}${path}`, { headers: { Cookie: cookie }, redirect: 'manual' });

  return { status: res.status, location: res.headers.get('location') };
};

/** Documento pendente para o e-mail; devolve o token do destinatário e o id. */
const pendingTo = async (email) => {
  const created = await createEnvelope({ recipients: [{ email, name: 'Teste' }], title: `[TESTE v.52] ${RUN}` });

  assert.equal(created.status, 200, created.text);

  const [recipient] = await distribute(created.id);

  return { token: recipient.token, recipientId: recipient.id };
};

/** Aceita o termo como a pessoa logada e devolve o estado do portão. */
const gateAfterTerm = async (token, cookie) => {
  const res = await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' }, { Cookie: cookie });

  assert.equal(res.status, 200, res.text);

  return json(res)?.status;
};

/** O dono da caixa de e-mail cria a senha pelo link do "Esqueci minha senha" e entra. */
const resetPasswordFromMailbox = async (email, password) => {
  const seen = await mailIdsTo(email);
  const origin = new URL(BASE_URL).origin;
  const post = (route, body) =>
    fetch(`${BASE_URL}/api/auth/email-password/${route}`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.52' },
      body: JSON.stringify(body),
    });

  assert.ok((await post('forgot-password', { email })).ok);

  const pattern = /\/reset-password\/([A-Za-z0-9_-]+)/;
  const tokenOf = (mail) => mail.HTML?.match(pattern)?.[1] ?? mail.Text?.match(pattern)?.[1];
  const token = tokenOf(
    await waitNewMail(email, seen, { what: 'e-mail de redefinição de senha', matches: (mail) => !!tokenOf(mail) }),
  );

  assert.ok(token, 'e-mail sem o link de redefinição');
  assert.ok((await post('reset-password', { token, password })).ok);

  return await signInAs(email, password);
};

const fx = {};

before(async () => {
  assert.ok(admin.email && admin.password && user.email && user.password, 'defina REVSIGN_ADMIN_* e REVSIGN_USER_*');

  const seed = readFileSync('revalle/colaboradores/dev-seed.sql', 'utf8');
  const block = seed.match(/-- email-dono:inicio\n([\s\S]*?)-- email-dono:fim/)?.[1];

  assert.ok(block, 'bloco email-dono ausente do dev-seed.sql');
  baseSql(block);

  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
  db(`delete from "RateLimit" where action = 'revalle.owner-check'`);

  fx.email = ensureTestAccount(`dono-${RUN}@revalle.com.br`, PREVIOUS.name);
  fx.userId = idOf(fx.email);
  db(
    `insert into "RevalleEmailLink" (id, email, cpf) values (${sql(`dono-${RUN}`)}, ${sql(fx.email)}, '${PREVIOUS.cpf}')`,
  );

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.userCookie = await signIn(user.email, user.password);
});

after(() => {
  db(
    `delete from "RevalleOwnerCheck" where "userId" in (select id from "User" where email like 'dono-%@revalle.com.br')`,
  );
  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
});

test('RH: o e-mail da ficha não reconhece ninguém sozinho', async () => {
  for (const email of [DISMISSED.email, DOUBLE_EMAIL]) {
    ensureTestAccount(email, 'Conta de Teste');
  }

  // v.73: nem o único ativo com o e-mail é reconhecido só por ele, mesmo com o nome igual ao da ficha.
  ensureTestAccount(SINGLE_EMAIL);
  db(`update "User" set name = 'Teste Dono Unico' where email = ${sql(SINGLE_EMAIL)}`);

  const dismissed = await pendingTo(DISMISSED.email);
  const double = await pendingTo(DOUBLE_EMAIL);
  const single = await pendingTo(SINGLE_EMAIL);

  assert.equal(await gateAfterTerm(dismissed.token, await signInAs(DISMISSED.email)), 'IDENTITY_REQUIRED');
  assert.equal(await gateAfterTerm(double.token, await signInAs(DOUBLE_EMAIL)), 'IDENTITY_REQUIRED');
  assert.equal(await gateAfterTerm(single.token, await signInAs(SINGLE_EMAIL)), 'IDENTITY_REQUIRED');
});

test('não admin não marca; admin do sistema e conta de fora não podem ser marcados', async () => {
  const denied = await trpcAs(fx.userCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: fx.userId });

  assert.equal(denied.status, 403, denied.text);

  const adminFlag = await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', {
    userId: idOf(admin.email.trim().toLowerCase()),
  });

  assert.equal(adminFlag.status, 400, adminFlag.text);
  assert.match(adminFlag.text, /administrador do sistema não pode ser marcada/);

  const outside = ensureTestAccount(`dono-${RUN}@exemplo-fora.com`, 'Conta de Fora');
  const outsideFlag = await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: idOf(outside) });

  assert.equal(outsideFlag.status, 400, outsideFlag.text);
  assert.match(outsideFlag.text, /Só contas de e-mail da empresa/);

  // v.53: Pessoas esconde o botão de quem o servidor recusa (canFlag), e mostra para a conta comum da empresa.
  const canFlagOf = async (email) => {
    const list = await trpcAs(fx.adminCookie, 'query', 'revalle.people.list', { query: email });

    return json(list)?.rows?.find((person) => person.email === email)?.ownerCheck?.canFlag;
  };

  assert.equal(await canFlagOf(fx.email), true);
  assert.equal(await canFlagOf(admin.email.trim().toLowerCase()), false);
  assert.equal(await canFlagOf(outside), false);
  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${fx.userId}`), '0');
});

test('marcar: vínculo sai, documento pendente volta a pedir CPF, sessões caem, e-mail e histórico', async () => {
  const doc = await pendingTo(fx.email);
  const ownerCookie = await signInAs(fx.email);

  fx.doc = doc;
  fx.doc2 = await pendingTo(fx.email);
  db(
    `insert into "ApiToken" (name, token, "userId", "teamId") values ('teste v.52', ${sql(`v52-${RUN}`)}, ${fx.userId}, (select min(id) from "Team"))`,
  );
  assert.equal(await gateAfterTerm(doc.token, ownerCookie), 'PASSED');
  assert.equal(
    db(`select "identityStatus" from "RevalleRecipientGate" where "recipientId" = ${doc.recipientId}`),
    'LINKED',
  );

  const seen = await mailIdsTo(fx.email);
  const flagged = await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: fx.userId });

  assert.equal(flagged.status, 200, flagged.text);
  assert.equal(json(flagged)?.pending, true);

  assert.equal(db(`select count(*) from "RevalleEmailLink" where email = ${sql(fx.email)}`), '0');
  assert.equal(db(`select cardinality("previousCpfKeys") from "RevalleOwnerCheck" where "userId" = ${fx.userId}`), '1');
  // Só quem tem a caixa de e-mail entra de novo: senha e tokens de API deixam de valer.
  assert.equal(db(`select coalesce(password, 'null') from "User" where id = ${fx.userId}`), 'null');
  assert.equal(db(`select count(*) from "ApiToken" where "userId" = ${fx.userId}`), '0');
  await assert.rejects(signInAs(fx.email), /login de .* falhou/);
  assert.equal(
    db(`select "identityStatus" from "RevalleRecipientGate" where "recipientId" = ${doc.recipientId}`),
    'PENDING',
  );
  assert.equal(db(`select count(*) from "Session" where "userId" = ${fx.userId}`), '0');
  assert.deepEqual(eventsOf(fx.userId), ['OWNER_CHANGE_FLAGGED|ADMIN']);

  const mail = await waitNewMail(fx.email, seen, {
    matches: (message) => message.Subject === 'Confirme seus dados no RevSign',
    what: 'e-mail "Confirme seus dados"',
  });

  assert.ok(mail);

  // Marcar de novo não repete o histórico nem a chave.
  const again = await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: fx.userId });

  assert.equal(again.status, 200, again.text);
  assert.deepEqual(eventsOf(fx.userId), ['OWNER_CHANGE_FLAGGED|ADMIN']);
  assert.equal(db(`select cardinality("previousCpfKeys") from "RevalleOwnerCheck" where "userId" = ${fx.userId}`), '1');

  // Pessoas: a conta aparece no filtro "Aguardando confirmar".
  const list = await trpcAs(fx.adminCookie, 'query', 'revalle.people.list', { filter: 'OWNER_CHECK', query: fx.email });
  const row = json(list)?.rows?.find((person) => person.email === fx.email);

  assert.equal(row?.flags?.ownerCheck, true, list.text);
  // v.53: marcada, o "Desfazer" continua; o botão vale pela mesma regra do servidor.
  assert.equal(row?.ownerCheck?.canFlag, true, list.text);
});

test('conta marcada: só "Confirme seus dados"; anterior, data errada e desligado não passam', async () => {
  fx.password = `Dono-Novo-${RUN}-9`;

  const cookie = await resetPasswordFromMailbox(fx.email, fx.password);

  fx.ownerCookie = cookie;

  for (const path of ['/inbox', '/settings/profile', '/suas-unidades']) {
    const res = await page(cookie, path);

    assert.equal(res.status, 302, `${path}: ${res.status}`);
    assert.equal(res.location, '/confirme-seus-dados', path);
  }

  assert.equal((await page(cookie, '/confirme-seus-dados')).status, 200);

  // v.53: a tela sai na moldura das telas de acesso, sem o menu da conta, o seletor de time e a barra lateral.
  const html = await (await fetch(`${BASE_URL}/confirme-seus-dados`, { headers: { Cookie: cookie } })).text();

  assert.match(html, /data-testid="owner-check-layout"/);
  assert.doesNotMatch(html, /data-testid="menu-switcher"/);
  assert.doesNotMatch(html, /data-testid="app-sidebar"/);

  // O documento pendente pede o CPF (o e-mail não reconhece ninguém enquanto a conta está marcada).
  assert.equal(await gateAfterTerm(fx.doc.token, cookie), 'IDENTITY_REQUIRED');

  const confirm = (person) =>
    trpcAs(cookie, 'mutation', 'revalle.ownerCheck.confirm', { cpf: person.cpf, birthDate: person.birthDate });

  const previous = await confirm(PREVIOUS);

  assert.equal(previous.status, 400, previous.text);
  assert.match(previous.text, /não está mais ligado a você/);

  const wrongDate = await confirm({ ...NEW_OWNER, birthDate: '01/01/2000' });

  assert.equal(wrongDate.status, 400, wrongDate.text);
  assert.match(wrongDate.text, /não conferem/);

  const dismissed = await confirm(DISMISSED);

  assert.equal(dismissed.status, 400, dismissed.text);
  assert.match(dismissed.text, /não conferem/);

  // Num documento, o CPF de quem usava o e-mail bloqueia o link (o admin é avisado).
  assert.equal(await gateAfterTerm(fx.doc2.token, cookie), 'IDENTITY_REQUIRED');

  const verified = await trpc(
    'revalle.gate.verifyIdentity',
    { token: fx.doc2.token, cpf: PREVIOUS.cpf, birthDate: PREVIOUS.birthDate },
    { Cookie: cookie },
  );

  assert.equal(json(verified)?.status, 'IDENTITY_CONFIRM', verified.text);

  const locked = await trpc('revalle.gate.confirmIdentity', { token: fx.doc2.token, isMe: true }, { Cookie: cookie });

  assert.equal(json(locked)?.status, 'LOCKED', locked.text);
  assert.equal(db(`select count(*) from "RevalleEmailLink" where email = ${sql(fx.email)}`), '0');

  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${fx.userId}`), '1');
});

test('a pessoa nova confirma: nome do RH, vínculo novo, "Suas unidades" de novo e o documento passa', async () => {
  const cookie = fx.ownerCookie;
  const confirmed = await trpcAs(cookie, 'mutation', 'revalle.ownerCheck.confirm', {
    cpf: '450.000.002-00',
    birthDate: NEW_OWNER.birthDate,
  });

  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(json(confirmed)?.confirmed, true);

  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${fx.userId}`), '0');
  assert.equal(db(`select cpf from "RevalleEmailLink" where email = ${sql(fx.email)}`), NEW_OWNER.cpf);
  assert.equal(db(`select name from "User" where id = ${fx.userId}`), NEW_OWNER.name);
  assert.equal(
    db(`select coalesce("standardTeamChosenAt"::text, 'null') from "RevalleUnitChoice" where "userId" = ${fx.userId}`),
    'null',
  );
  assert.deepEqual(eventsOf(fx.userId), ['OWNER_CHANGE_FLAGGED|ADMIN', 'OWNER_CONFIRMED|SELF']);

  const inbox = await page(cookie, '/inbox');

  assert.notEqual(inbox.location, '/confirme-seus-dados');
  // A pessoa nova escolhe o time dela.
  assert.equal((await page(cookie, '/settings/profile')).location, '/suas-unidades');

  // Já confirmado: a tela manda embora.
  assert.equal((await page(cookie, '/confirme-seus-dados')).status, 302);

  // O documento pendente passa pelo vínculo novo, com o nome do RH da pessoa nova.
  assert.equal(await gateAfterTerm(fx.doc.token, cookie), 'PASSED');
  assert.equal(db(`select name from "Recipient" where id = ${fx.doc.recipientId}`), NEW_OWNER.name);
});

test('Desfazer tira a marca e a conta volta a abrir as páginas', async () => {
  const email = ensureTestAccount(`dono-desfazer-${RUN}@revalle.com.br`, 'Teste Desfazer');
  const id = idOf(email);

  assert.equal((await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: id })).status, 200);

  const cookie = await resetPasswordFromMailbox(email, `Desfazer-${RUN}-7`);

  assert.equal((await page(cookie, '/inbox')).location, '/confirme-seus-dados');

  const cancelled = await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.cancel', { userId: id });

  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(json(cancelled)?.pending, false);
  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${id}`), '0');
  assert.deepEqual(eventsOf(id), ['OWNER_CHANGE_FLAGGED|ADMIN', 'OWNER_CHANGE_CANCELLED|ADMIN']);

  const after = await signInAs(email, `Desfazer-${RUN}-7`);

  assert.notEqual((await page(after, '/inbox')).location, '/confirme-seus-dados');
});

// v.73: o caso real. A caixa está na ficha de outra pessoa no RH, e quem a usa já tem o CPF ligado a outro e-mail.
test('v.73: conta com outro nome não assina como a pessoa da ficha; o admin indica quem usa e só ela confirma', async () => {
  const OWNER_NAME = 'Teste Dono Novo';
  const oldEmail = `dono-antigo-${RUN}@revalle.com.br`;

  db(`update "User" set name = 'Outro Nome Qualquer' where email = ${sql(SINGLE_EMAIL)}`);
  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
  db(`delete from "RateLimit" where action = 'revalle.owner-check'`);
  db(
    `insert into "RevalleEmailLink" (id, email, cpf) values (${sql(`antigo-${RUN}`)}, ${sql(oldEmail)}, '${NEW_OWNER.cpf}')`,
  );

  const id = idOf(SINGLE_EMAIL);
  const personRow = async () =>
    json(
      await trpcAs(fx.adminCookie, 'query', 'revalle.people.list', { filter: 'CHECK_IDENTITY', query: SINGLE_EMAIL }),
    )?.rows?.find((person) => person.email === SINGLE_EMAIL);

  // Assinar: pede o CPF em vez de reconhecer a pessoa da ficha; e o CPF que já está em outro e-mail bloqueia.
  const doc = await pendingTo(SINGLE_EMAIL);
  const cookie = await signInAs(SINGLE_EMAIL);

  assert.equal(await gateAfterTerm(doc.token, cookie), 'IDENTITY_REQUIRED');
  assert.notEqual(db(`select name from "Recipient" where id = ${doc.recipientId}`), 'Teste Dono Unico');

  const verify = (token, session) =>
    trpc(
      'revalle.gate.verifyIdentity',
      { token, cpf: NEW_OWNER.cpf, birthDate: NEW_OWNER.birthDate },
      { Cookie: session },
    );

  assert.equal(json(await verify(doc.token, cookie))?.status, 'LOCKED');

  // Pessoas avisa o admin.
  assert.equal((await personRow())?.identityAlert?.hrName, 'Teste Dono Unico');

  const browser = await runBrowserScript({
    script: 'owner-identity.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      adminCookie: fx.adminCookie,
      email: SINGLE_EMAIL,
      hrName: 'Teste Dono Unico',
      owner: OWNER_NAME,
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
  });

  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);

  // A busca: só admin, sem CPF na resposta.
  const query = { query: OWNER_NAME };

  assert.equal((await trpcAs(fx.userCookie, 'query', 'revalle.ownerCheck.searchPeople', query)).status, 403);

  const found = await trpcAs(fx.adminCookie, 'query', 'revalle.ownerCheck.searchPeople', query);
  const candidate = json(found)?.find((person) => person.name === OWNER_NAME);

  assert.equal(candidate?.linkedEmail, oldEmail, found.text);
  assert.ok(!found.text.includes(NEW_OWNER.cpf), 'a busca devolveu o CPF');

  const flag = (person) => trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: id, person });
  const forged = await flag({ key: 'a'.repeat(64), name: OWNER_NAME });

  assert.equal(forged.status, 400, forged.text);
  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${id}`), '0');

  const flagged = await flag({ key: candidate.key, name: candidate.name });

  assert.equal(flagged.status, 200, flagged.text);
  assert.equal(db(`select "expectedName" from "RevalleOwnerCheck" where "userId" = ${id}`), OWNER_NAME);
  assert.equal(await personRow(), undefined, 'marcada, sai de "Conferir identidade"');

  const password = `Indicada-${RUN}-3`;
  const session = await resetPasswordFromMailbox(SINGLE_EMAIL, password);
  const confirm = (person) =>
    trpcAs(session, 'mutation', 'revalle.ownerCheck.confirm', { cpf: person.cpf, birthDate: person.birthDate });

  // Nem a própria pessoa da ficha confirma: a conta foi indicada para outra.
  const other = await confirm(PREVIOUS);

  assert.equal(other.status, 400, other.text);
  assert.match(other.text, /indicou esta conta para outra pessoa/);

  const confirmed = await confirm(NEW_OWNER);

  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(db(`select email from "RevalleEmailLink" where cpf = '${NEW_OWNER.cpf}'`), SINGLE_EMAIL);
  assert.equal(db(`select count(*) from "RevalleOwnerCheck" where "userId" = ${id}`), '0');

  // O documento que tinha bloqueado por conflito volta a abrir e sai no nome certo.
  assert.equal(await gateAfterTerm(doc.token, session), 'PASSED');
  assert.equal(db(`select name from "Recipient" where id = ${doc.recipientId}`), OWNER_NAME);

  // Documento novo: passa sem CPF e sai no nome certo, mesmo com o e-mail ainda na ficha de outra pessoa.
  const next = await pendingTo(SINGLE_EMAIL);

  assert.equal(await gateAfterTerm(next.token, session), 'PASSED');
  assert.equal(db(`select name from "Recipient" where id = ${next.recipientId}`), OWNER_NAME);
  assert.equal(db(`select cpf from "RevalleRecipientGate" where "recipientId" = ${next.recipientId}`), NEW_OWNER.cpf);
});

test('v.73: a pessoa indicada também confirma direto num documento, antes de abrir a tela', async () => {
  const email = ensureTestAccount(`dono-doc-${RUN}@revalle.com.br`, 'Conta de Teste');
  const id = idOf(email);

  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
  db(
    `insert into "RevalleEmailLink" (id, email, cpf) values (${sql(`doc-${RUN}`)}, ${sql(`dono-velho-${RUN}@revalle.com.br`)}, '${NEW_OWNER.cpf}')`,
  );

  const found = await trpcAs(fx.adminCookie, 'query', 'revalle.ownerCheck.searchPeople', { query: NEW_OWNER.name });
  const { key, name } = json(found).find((person) => person.name === NEW_OWNER.name);

  assert.equal(
    (await trpcAs(fx.adminCookie, 'mutation', 'revalle.ownerCheck.flag', { userId: id, person: { key, name } })).status,
    200,
  );

  const session = await resetPasswordFromMailbox(email, `Documento-${RUN}-4`);
  const doc = await pendingTo(email);

  assert.equal(await gateAfterTerm(doc.token, session), 'IDENTITY_REQUIRED');

  const verified = await trpc(
    'revalle.gate.verifyIdentity',
    { token: doc.token, cpf: NEW_OWNER.cpf, birthDate: NEW_OWNER.birthDate },
    { Cookie: session },
  );

  assert.equal(json(verified)?.status, 'IDENTITY_CONFIRM', verified.text);

  const done = await trpc('revalle.gate.confirmIdentity', { token: doc.token, isMe: true }, { Cookie: session });

  assert.equal(json(done)?.status, 'PASSED', done.text);
  assert.equal(db(`select email from "RevalleEmailLink" where cpf = '${NEW_OWNER.cpf}'`), email);
});
