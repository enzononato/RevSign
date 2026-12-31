// v.55: a base do RH lida do Sólides (cópia local em RevalleHrPerson), contra o Sólides FALSO
// (scripts/revalle/tests/fake-solides.mjs). Confere:
//   - cópia vazia = base fora do ar, e a própria consulta pede a primeira sincronização;
//   - a cópia não guarda data de nascimento (só a chave) nem e-mail pessoal; setor, unidade e situação vêm certos;
//   - cadastro e portão (e-mail de fora) com CPF + data de nascimento passando pela cópia;
//   - e-mail da empresa no Sólides: v.73: o cadastro com ele também pede CPF; outro e-mail com o mesmo CPF dá conflito;
//   - "Unidade no RH" lista as unidades do Sólides;
//   - token recusado, lista vazia, erro do servidor e queda grande de ativos: a cópia anterior fica;
//   - CPF não achado pede uma atualização (no máximo uma a cada 10 minutos);
//   - quem não é admin: 403 no estado e no "Atualizar agora".
//
// Só roda com a stack subida também com revalle/deploy/compose.solides-test.yml (o app aponta para o Sólides falso). Sem
// ele, pula tudo. Nunca roda contra a API de verdade: se o app tiver outro endereço do Sólides, pula também.
// Sessões: REVSIGN_ADMIN_* (admin) e REVSIGN_USER_* (usuário comum). Pessoas e CPFs fictícios.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

import { appContainerEnv, createEnvelope, db, distribute, postSignup, signIn, trpc, trpcAs } from './helpers.mjs';

const FAKE_URL = 'http://127.0.0.1:8798';
const FAKE_IN_STACK = 'http://fake-solides:8798/pt-BR/api/v1';
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = 'Revalle-Teste-2026!';

// Do fake-solides.mjs (lista padrão).
const ATIVA = { cpf: '90123456770', birthDate: '14/05/1992' };
const EMPRESA = { cpf: '90234567856', birthDate: '22/08/1988', email: 'solides.empresa.teste@revalle.com.br' };
const DESLIGADA = { cpf: '90345678931' };
const RECONTRATADA = { cpf: '90456789189' };
// Fora da lista padrão: "contratada hoje" (entra depois) e um CPF que nunca existe.
const NOVA = { cpf: '90567891208', birthDate: '17/07/1999' };
const INEXISTENTE = { cpf: '90678912319', birthDate: '01/01/1990' };
const CPFS = [ATIVA, EMPRESA, DESLIGADA, RECONTRATADA, NOVA, INEXISTENTE].map((person) => `'${person.cpf}'`).join(',');

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let skipReason = null;
let adminCookie;
let userCookie;
let defaultPeople;

const fake = async (path, body) => {
  const res = await fetch(`${FAKE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  assert.equal(res.status, 200, `fake-solides ${path}: ${res.status}`);

  return res.json();
};

const data = (res) => res.body?.result?.data?.json;
const hrSync = (cookie, kind, name) => trpcAs(cookie, kind, `revalle.people.hrSync.${name}`, undefined);
const status = async () => {
  const res = await hrSync(adminCookie, 'query', 'status');

  assert.equal(res.status, 200, res.text);

  return data(res);
};

// A última tentativa gravada (o relógio do teste e o do banco podem diferir: compara a tentativa, não a hora).
const lastAttempt = async () => (await status()).lastAttemptAt ?? null;

// Espera uma tentativa NOVA (diferente de `previous`) terminar. Devolve o estado.
const waitSync = async (previous, { timeoutMs = 90_000 } = {}) => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const current = await status();

    if (!current.running && current.lastAttemptAt && current.lastAttemptAt !== previous) {
      return current;
    }

    await sleep(1000);
  }

  throw new Error('a sincronização com o Sólides falso não terminou a tempo');
};

// "Atualizar agora" e a espera pelo fim.
const runSync = async () => {
  const previous = await lastAttempt();
  const res = await hrSync(adminCookie, 'mutation', 'run');

  assert.equal(res.status, 200, res.text);
  assert.equal(data(res).reason, 'STARTED', res.text);

  return waitSync(previous);
};

const copyCount = () => Number(db('select count(*) from "RevalleHrPerson"'));
const signup = (email, fields = {}) => postSignup({ name: 'Teste Sólides', email, password: PASSWORD, ...fields });
const withIdentity = (person) => ({ revalleCpf: person.cpf, revalleBirthDate: person.birthDate });
const companyEmail = (tag) => `solides-${tag}-${RUN}@revalle.com.br`;

// CPF fictício válido a partir de 9 dígitos.
const cpfFrom = (base) => {
  const digit = (digits) => {
    const sum = [...digits].reduce((total, char, index) => total + Number(char) * (digits.length + 1 - index), 0);
    const rest = (sum * 10) % 11;

    return rest === 10 ? 0 : rest;
  };
  const first = digit(base);

  return `${base}${first}${digit(`${base}${first}`)}`;
};

const extraActive = Array.from({ length: 15 }, (_, index) => ({
  id: 9100 + index,
  name: `Sólides Extra ${index + 1} Teste`,
  idNumber: cpfFrom(`8800000${String(index + 10).padStart(2, '0')}`),
  birthDate: '01/01/1995',
  email: null,
  active: true,
  dateAdmission: '01/01/2022',
  unity: { id: 1, name: 'Juazeiro' },
  department: { id: 15, name: '[JUAZEIRO] - Puxada' },
  position: { id: 25, name: 'Ajudante' },
}));

const novaRecord = {
  id: 9200,
  name: 'Sólides Nova Teste',
  idNumber: NOVA.cpf,
  birthDate: NOVA.birthDate,
  email: null,
  active: true,
  dateAdmission: '22/12/2026',
  unity: { id: 4, name: 'Serrinha' },
  department: { id: 16, name: '[SERRINHA] - Vendas' },
  position: { id: 26, name: 'Vendedora' },
};

const solidesTest = (name, fn) =>
  test(name, async (t) => {
    if (skipReason) {
      t.skip(skipReason);

      return;
    }

    await fn(t);
  });

const cleanUp = () => {
  db('delete from "RateLimit"');
  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
  db(`delete from "RevalleSignupIdentity" where cpf in (${CPFS})`);
};

before(async () => {
  let solidesUrl = '';

  try {
    solidesUrl = appContainerEnv('NEXT_PRIVATE_REVALLE_SOLIDES_URL');
  } catch {
    skipReason = 'stack de testes fora do ar';

    return;
  }

  if (!appContainerEnv('NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN')) {
    skipReason = 'app sem o Sólides (suba com revalle/deploy/compose.solides-test.yml)';

    return;
  }

  if (solidesUrl !== FAKE_IN_STACK) {
    skipReason = 'o app aponta para outro Sólides: esta suíte só roda contra o falso';

    return;
  }

  if (!admin.email || !admin.password || !user.email || !user.password) {
    skipReason = 'credenciais de sessão não informadas (REVSIGN_ADMIN_*, REVSIGN_USER_*)';

    return;
  }

  await fake('/__reset', {});
  defaultPeople = null;
  cleanUp();
  // Começa sem cópia, como no primeiro deploy (a do boot é apagada).
  db('delete from "RevalleHrPerson"');
  db(
    `update "RevalleHrSyncState" set "lastSuccessAt" = null, "lastAttemptAt" = null, "runningSince" = null, "lastErrorCode" = null, "lastErrorAt" = null, "peopleCount" = 0, "activeCount" = 0, "skippedCount" = 0`,
  );

  adminCookie = await signIn(admin.email, admin.password);
  userCookie = await signIn(user.email, user.password);
});

beforeEach(() => {
  if (!skipReason) {
    db('delete from "RateLimit"');
  }
});

after(async () => {
  if (skipReason) {
    return;
  }

  cleanUp();
  await fake('/__reset', {});
});

solidesTest('cópia vazia: base fora do ar, e a consulta pede a primeira sincronização', async () => {
  const previous = await lastAttempt();
  const res = await signup(companyEmail('vazia'), withIdentity(ATIVA));

  assert.equal(res.body?.code, 'SIGNUP_IDENTITY_UNAVAILABLE', res.text);

  const state = await waitSync(previous);

  assert.equal(state.lastErrorCode, null, JSON.stringify(state));
  assert.ok(state.lastSuccessAt);
  // 6 registros: 1 CPF inválido e 1 repetido (recontratada) ficam de fora.
  assert.equal(state.peopleCount, 4);
  assert.equal(state.activeCount, 3);
  assert.equal(state.skippedCount, 2);
  assert.equal(copyCount(), 4);

  const calls = await fake('/__calls');

  assert.ok(calls.length >= 2, 'lê até a página vazia');
  assert.ok(
    calls.every((call) => call.tokenOk && call.status === 'todos'),
    'token certo e todos os status',
  );
});

solidesTest('a cópia não guarda data de nascimento nem e-mail pessoal; setor, unidade e situação certos', () => {
  const columns = db(
    `select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_name = 'RevalleHrPerson'`,
  );

  assert.ok(!/birthDate(,|$)/.test(columns), columns);
  assert.ok(columns.includes('birthDateKey'), columns);
  assert.equal(db(`select count(*) from "RevalleHrPerson" where "birthDateKey" ~ '^[0-9a-f]{64}$'`), '4');
  assert.equal(db(`select count(*) from "RevalleHrPerson" where email is not null`), '1');
  assert.equal(db(`select email from "RevalleHrPerson" where cpf = '${EMPRESA.cpf}'`), EMPRESA.email);
  assert.equal(db(`select coalesce(email, '-') from "RevalleHrPerson" where cpf = '${ATIVA.cpf}'`), '-');
  assert.equal(db(`select count(*) from "RevalleHrPerson" where email like '%gmail%'`), '0');
  // v.60: o e-mail do Sólides como está fica só na tabela à parte (o código dos termos), nunca na cópia do RH.
  assert.equal(
    db(`select email from "RevalleHrPersonalEmail" where cpf = '${ATIVA.cpf}'`),
    'solides.ativa.pessoal@gmail.com',
  );

  assert.equal(
    db(`select sector || '|' || unit || '|' || status from "RevalleHrPerson" where cpf = '${ATIVA.cpf}'`),
    'Distribuição|Juazeiro|Ativo',
  );
  // v.72: o departamento por inteiro, o "Centro de custo" dos contratos.
  assert.equal(db(`select department from "RevalleHrPerson" where cpf = '${ATIVA.cpf}'`), '[JUAZEIRO] - Entrega');
  assert.equal(
    db(`select sector || '|' || unit from "RevalleHrPerson" where cpf = '${EMPRESA.cpf}'`),
    'Cultura e Marketing|Senhor do Bonfim',
  );
  assert.equal(db(`select status from "RevalleHrPerson" where cpf = '${DESLIGADA.cpf}'`), 'Desligado');
  assert.equal(
    db(`select status || '|' || registration from "RevalleHrPerson" where cpf = '${RECONTRATADA.cpf}'`),
    'Ativo|S9004-B',
  );
});

solidesTest('cadastro com CPF + data de nascimento pela cópia: data errada recusa, a certa passa', async () => {
  const email = companyEmail('cadastro');
  const wrong = await signup(email, { revalleCpf: ATIVA.cpf, revalleBirthDate: '15/05/1992' });

  assert.equal(wrong.body?.code, 'SIGNUP_IDENTITY_INVALID', wrong.text);
  assert.equal(db(`select count(*) from "User" where email = '${email}'`), '0');

  // O e-mail pessoal da pessoa no Sólides não entra na cópia, então não vira conflito com o da empresa.
  const right = await signup(email, withIdentity(ATIVA));

  assert.equal(right.status, 201, right.text);
  assert.equal(
    db(`select s.cpf from "RevalleSignupIdentity" s join "User" u on u.id = s."userId" where u.email = '${email}'`),
    ATIVA.cpf,
  );
});

solidesTest(
  'e-mail da empresa no Sólides: v.73: o cadastro com ele também pede CPF; outro e-mail com o mesmo CPF dá conflito',
  async () => {
    db(`delete from "User" where email = '${EMPRESA.email}'`);

    const conflict = await signup(companyEmail('outro'), withIdentity(EMPRESA));

    assert.equal(conflict.body?.code, 'SIGNUP_IDENTITY_CONFLICT', conflict.text);

    assert.equal((await signup(EMPRESA.email)).body?.code, 'SIGNUP_IDENTITY_REQUIRED');

    const own = await signup(EMPRESA.email, withIdentity(EMPRESA));

    assert.equal(own.status, 201, own.text);
  },
);

solidesTest('portão de quem assina por um e-mail de fora: CPF + data conferidos na cópia', async () => {
  const created = await createEnvelope({ recipients: [{ email: `solides-ext-${RUN}@gmail.com` }] });

  assert.equal(created.status, 200, created.text);

  const [recipient] = await distribute(created.id);
  const gate = async (procedure, input) => data(await trpc(`revalle.gate.${procedure}`, input));

  assert.equal((await gate('acceptTerm', { token: recipient.token, termVersion: '1' }))?.status, 'IDENTITY_REQUIRED');

  const wrong = await gate('verifyIdentity', { token: recipient.token, cpf: ATIVA.cpf, birthDate: '14/05/1993' });

  assert.equal(wrong?.status, 'IDENTITY_REQUIRED');
  assert.equal(wrong?.attemptsLeft, 4);

  const right = await gate('verifyIdentity', { token: recipient.token, cpf: ATIVA.cpf, birthDate: ATIVA.birthDate });

  assert.equal(right?.status, 'IDENTITY_CONFIRM');
  assert.equal(right?.preview?.primeiroNome, 'Sólides');
});

solidesTest('sugestões de destinatário buscam o nome na cópia (sem acento), sem CPF; % é texto', async () => {
  const email = `solides-sugestao-${RUN}@revalle.com.br`;

  db(`insert into "RevalleEmailLink" (id, email, cpf) values ('solides-sug-${RUN}', '${email}', '${ATIVA.cpf}')`);

  const suggest = async (query) => {
    const res = await trpcAs(userCookie, 'query', 'recipient.suggestions.find', { query });

    assert.equal(res.status, 200, res.text);
    assert.ok(!res.text.includes(ATIVA.cpf));

    return data(res).results.filter((item) => item.email === email);
  };

  for (const query of ['solides ativa', 'SÓLIDES  ATIVA']) {
    const found = await suggest(query);

    assert.equal(found.length, 1, query);
    assert.equal(found[0].name, 'Sólides Ativa Teste');
  }

  assert.equal((await suggest('sol%ativa')).length, 0);
});

solidesTest('"Unidade no RH" lista as unidades do Sólides com as pessoas ativas', async () => {
  const res = await trpcAs(adminCookie, 'query', 'revalle.units.hrUnits', undefined);

  assert.equal(res.status, 200, res.text);

  const result = data(res);
  const byName = Object.fromEntries(result.options.map((option) => [option.unidade, option.activePeople]));

  assert.equal(result.hrAvailable, true);
  assert.equal(byName.Juazeiro, 1, JSON.stringify(byName));
  assert.equal(byName['Senhor do Bonfim'], 1, JSON.stringify(byName));
  assert.equal(byName.Pernambuco, 1, JSON.stringify(byName));
});

solidesTest('token recusado, lista vazia e erro do servidor: a cópia anterior fica e o erro aparece', async () => {
  for (const [mode, code] of [
    ['unauthorized', 'SOLIDES_TOKEN_REJECTED'],
    ['empty', 'SOLIDES_EMPTY'],
    ['error', 'SOLIDES_NETWORK'],
  ]) {
    await fake('/__program', { mode });

    const state = await runSync();

    assert.equal(state.lastErrorCode, code, mode);
    assert.equal(state.peopleCount, 4, mode);
    assert.equal(copyCount(), 4, mode);
  }

  await fake('/__program', { mode: 'ok' });

  const fixed = await runSync();

  assert.equal(fixed.lastErrorCode, null);
  assert.equal(copyCount(), 4);
});

solidesTest('queda grande de ativos: a sincronização para e a cópia anterior fica', async () => {
  defaultPeople = await fetch(`${FAKE_URL}/pt-BR/api/v1/colaboradores?page=1&page_size=500`, {
    headers: { Authorization: 'Token token=fake-solides-token' },
  }).then((res) => res.json());

  await fake('/__program', { mode: 'ok', people: [...defaultPeople, ...extraActive] });

  const grown = await runSync();

  assert.equal(grown.lastErrorCode, null);
  assert.equal(grown.activeCount, 18);

  // 18 ativos → 3: caem 15, mais que o limite (10 pessoas ou 20%).
  await fake('/__program', { people: defaultPeople });

  const dropped = await runSync();

  assert.equal(dropped.lastErrorCode, 'SOLIDES_SUSPICIOUS_DROP');
  assert.equal(dropped.activeCount, 18);
  assert.equal(copyCount(), 19);
});

solidesTest('CPF não achado pede uma atualização (uma a cada 10 minutos); a contratada de hoje entra', async () => {
  assert.ok(defaultPeople, 'depende do teste anterior');

  await fake('/__program', { mode: 'ok', people: [...defaultPeople, ...extraActive, novaRecord] });
  // A última tentativa foi agora há pouco: com ela recente, um CPF não achado não chama o Sólides.
  const callsBefore = (await fake('/__calls')).length;
  const tooSoon = await signup(companyEmail('cedo'), withIdentity(INEXISTENTE));

  assert.equal(tooSoon.body?.code, 'SIGNUP_IDENTITY_INVALID', tooSoon.text);
  await sleep(3000);
  assert.equal((await fake('/__calls')).length, callsBefore, 'nenhuma chamada nova antes de 10 minutos');

  db(`update "RevalleHrSyncState" set "lastAttemptAt" = now() - interval '11 minutes'`);

  const previous = await lastAttempt();
  const email = companyEmail('nova');
  const first = await signup(email, withIdentity(NOVA));

  assert.equal(first.body?.code, 'SIGNUP_IDENTITY_INVALID', first.text);

  const state = await waitSync(previous);

  assert.equal(state.lastErrorCode, null, JSON.stringify(state));
  assert.equal(db(`select status || '|' || unit from "RevalleHrPerson" where cpf = '${NOVA.cpf}'`), 'Ativo|Serrinha');

  const second = await signup(email, withIdentity(NOVA));

  assert.equal(second.status, 201, second.text);
});

solidesTest('quem não é admin: 403 no estado e no "Atualizar agora"', async () => {
  assert.equal((await hrSync(userCookie, 'query', 'status')).status, 403);

  const callsBefore = (await fake('/__calls')).length;

  assert.equal((await hrSync(userCookie, 'mutation', 'run')).status, 403);
  await sleep(1500);
  assert.equal((await fake('/__calls')).length, callsBefore);
});
