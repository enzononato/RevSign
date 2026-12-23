// v.57: aba Formulários. Roda contra a stack local.
//   - perfil "Criador de formulários": o admin dá em Pessoas (revalle.forms.setCreator); sem o perfil, 403 nas rotas e a
//     página manda para o início;
//   - quem cria vê só os dele: a criadora B recebe 404 no formulário da A (get, resultados, quem falta, planilha e PDF);
//     o admin vê;
//   - formulário (público por unidade): CPF e data conferidos na base do RH; fora do público, inativo e data errada têm a
//     mesma mensagem; responde uma vez (a segunda conferência devolve o protocolo; um segundo envio é recusado);
//     resposta com instantâneo e SHA-256; resultados com CPF mascarado, "quem falta" e planilha;
//   - encerrar e reabrir; termo "li e concordo" (lista de CPFs) exige o aceite;
//   - termo com assinatura: a pessoa segue para /sign já identificada (o portão não pede CPF), assina com o código do
//     e-mail (da empresa, sem exigir conta) e o criador abre o PDF assinado.
//
// Pessoas fictícias de revalle/colaboradores/dev-seed.sql. Sessão do admin: REVSIGN_ADMIN_* (bootstrap-creds.mjs). Nunca
// imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  completeWithCode,
  createConfirmedAccount,
  db,
  fetchIdempotent,
  signIn,
  trpc,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `Formularios-${RUN}-Senha1`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const MARIA = { cpf: '390.533.447-05', birthDate: '07/03/1990' }; // ativa, Juazeiro
const JOAO = { cpf: '52871936455', birthDate: '20/11/1985' }; // ativo, Petrolina
const BEATRIZ = { cpf: '68340192787', birthDate: '09/09/1988' }; // ativa, Ribeira do Pombal
const FERNANDO = { cpf: '93457210888', birthDate: '31/12/1999' }; // ativo, Serrinha
const ANA = { cpf: '74612058380', birthDate: '15/01/1978' }; // desligada

const IDENTITY_ERROR = 'Não foi possível confirmar seus dados para este formulário.';

const fx = {};
const data = (res) => res.body?.result?.data?.json;
const as = (cookie, kind, procedure, input) => trpcAs(cookie, kind, `revalle.forms.${procedure}`, input);
const pub = (procedure, input) => trpc(`revalle.forms.public.${procedure}`, input);

const sessionTest = (name, fn) =>
  test(name, { timeout: 300_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_*)');

      return;
    }

    await fn(t);
  });

const get = (pathname, cookie) =>
  fetchIdempotent(
    `${BASE_URL}${pathname}`,
    { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' },
    async (res) => ({
      status: res.status,
      type: res.headers.get('content-type'),
      disposition: res.headers.get('content-disposition'),
      location: res.headers.get('location'),
      bytes: Buffer.from(await res.arrayBuffer()),
    }),
  );

const waitFor = async (check, what, timeoutMs = 120_000) => {
  const deadline = performance.now() + timeoutMs;

  while (performance.now() < deadline) {
    if (check()) {
      return;
    }

    await sleep(1000);
  }

  assert.fail(`${what} não aconteceu em ${timeoutMs / 1000} s`);
};

const createForm = async (cookie, definition) => {
  const res = await as(cookie, 'mutation', 'save', { definition });

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const verify = (code, person) => pub('verify', { code, cpf: person.cpf, birthDate: person.birthDate });

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  db(`delete from "RateLimit" where action like 'revalle.form%'`);

  fx.adminCookie = await signIn(admin.email, admin.password);

  const a = await createConfirmedAccount({ email: `forms-a-${RUN}@revalle.com.br`, name: 'Criadora A', password });
  const b = await createConfirmedAccount({ email: `forms-b-${RUN}@revalle.com.br`, name: 'Criadora B', password });
  const c = await createConfirmedAccount({ email: `forms-c-${RUN}@revalle.com.br`, name: 'Sem Perfil C', password });

  fx.a = a;
  fx.b = b;
  fx.c = c;
  fx.accounts = [a.id, b.id, c.id];
  fx.ready = true;
});

after(() => {
  if (!fx.accounts) {
    return;
  }

  const ids = fx.accounts.join(',');
  const safe = (sql) => {
    try {
      db(sql);
    } catch (error) {
      console.error(`limpeza: ${error.message.split('\n')[0]}`);
    }
  };

  safe(
    `delete from "Envelope" where id in (select "envelopeId" from "RevalleFormResponse" r join "RevalleForm" f on f.id = r."formId" where f."createdById" in (${ids}) and r."envelopeId" is not null)`,
  );
  safe(`delete from "RevalleForm" where "createdById" in (${ids})`);
  safe(`delete from "RevalleFormCreator" where "userId" in (${ids})`);
  safe(`delete from "OrganisationMember" where "userId" in (${ids})`);
  safe(`delete from "RateLimit" where action like 'revalle.form%'`);
});

sessionTest('perfil: sem "Criador de formulários" não usa a aba; o admin dá o perfil', async () => {
  const denied = await as(fx.c.cookie, 'query', 'list', undefined);

  assert.equal(denied.status, 403, denied.text);

  const page = await get('/formularios', fx.c.cookie);

  assert.ok([301, 302, 303].includes(page.status) || page.status === 204, `status ${page.status}`);

  const notAdmin = await as(fx.a.cookie, 'mutation', 'setCreator', { userId: fx.a.id, isCreator: true });

  assert.equal(notAdmin.status, 403, 'só o admin dá o perfil');

  for (const user of [fx.a, fx.b]) {
    const granted = await as(fx.adminCookie, 'mutation', 'setCreator', { userId: user.id, isCreator: true });

    assert.equal(granted.status, 200, granted.text);
  }

  assert.equal(data(await as(fx.a.cookie, 'query', 'me', undefined)).canUse, true);
  assert.deepEqual(data(await as(fx.a.cookie, 'query', 'list', undefined)), []);
  assert.equal((await get('/formularios', fx.a.cookie)).status, 200);
});

sessionTest('formulário: confere CPF e data, uma resposta por CPF, mesma mensagem para qualquer recusa', async () => {
  const created = await createForm(fx.a.cookie, {
    kind: 'FORM',
    title: `Pesquisa de clima ${RUN}`,
    intro: 'Responda com sinceridade.',
    questions: [
      { id: 'nome_chefe', label: 'Nome do seu líder', type: 'SHORT_TEXT', required: true },
      { id: 'turno', label: 'Turno', type: 'SINGLE', required: true, options: ['Manhã', 'Tarde'] },
      { id: 'nota', label: 'Nota para o ambiente', type: 'SCORE', required: true },
      { id: 'extras', label: 'Benefícios', type: 'MULTI', required: false, options: ['Plano', 'Vale'] },
    ],
    audience: { mode: 'FILTER', units: ['juazeiro', 'Petrolina'], sectors: [] },
    closesAt: null,
  });

  fx.form = created;

  const page = await get(`/f/${created.code}`);

  assert.equal(page.status, 200);
  assert.ok(page.bytes.toString('utf8').includes(`Pesquisa de clima ${RUN}`));
  assert.equal((await get('/f/naoexiste00')).status, 404);

  // Recusas: fora do público, desligada, data errada e CPF inválido têm a mesma mensagem.
  for (const person of [
    BEATRIZ,
    ANA,
    { ...JOAO, birthDate: '21/11/1985' },
    { cpf: '11111111111', birthDate: '01/01/1990' },
  ]) {
    const refused = await verify(created.code, person);

    assert.equal(refused.ok, false);
    assert.ok(refused.text.includes(IDENTITY_ERROR), refused.text);
  }

  const ok = await verify(created.code, MARIA);

  assert.equal(ok.status, 200, ok.text);
  assert.equal(data(ok).status, 'OK');
  assert.equal(data(ok).person.unit, 'Juazeiro');

  const missingRequired = await pub('submit', { code: created.code, pass: data(ok).pass, answers: { turno: 'Manhã' } });

  assert.equal(missingRequired.ok, false, 'pergunta obrigatória sem resposta');

  const badOption = await pub('submit', {
    code: created.code,
    pass: data(ok).pass,
    answers: { nome_chefe: 'Fulano', turno: 'Noite', nota: 8 },
  });

  assert.equal(badOption.ok, false, 'opção que não existe');

  const answers = { nome_chefe: 'Fulano de Tal', turno: 'Tarde', nota: 9, extras: ['Vale', 'Plano'] };
  const sent = await pub('submit', { code: created.code, pass: data(ok).pass, answers });

  assert.equal(sent.status, 200, sent.text);
  assert.match(data(sent).protocol, /^F-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  fx.mariaProtocol = data(sent).protocol;

  const again = await pub('submit', { code: created.code, pass: data(ok).pass, answers });

  assert.equal(again.ok, false, 'segundo envio do mesmo CPF');
  assert.ok(again.text.includes('já respondeu'), again.text);

  const already = await verify(created.code, MARIA);

  assert.equal(data(already).status, 'ALREADY');
  assert.equal(data(already).protocol, fx.mariaProtocol);

  const [snapshot, sha, stored] = db(
    `select snapshot || '§' || "snapshotSha256" || '§' || answers::text from "RevalleFormResponse" where protocol = '${fx.mariaProtocol}'`,
  ).split('§');

  assert.equal(createHash('sha256').update(snapshot).digest('hex'), sha);
  assert.deepEqual(JSON.parse(stored).extras, ['Plano', 'Vale'], 'múltipla escolha na ordem das opções');
});

sessionTest('resultados: CPF mascarado, quem falta, planilha; outra criadora não vê, o admin vê', async () => {
  const results = data(await as(fx.a.cookie, 'query', 'results', { formId: fx.form.id }));

  assert.equal(results.total, 1);
  assert.equal(results.rows[0].protocol, fx.mariaProtocol);
  assert.ok(!results.rows[0].cpfMasked.includes('390.533.447'), 'CPF inteiro nos resultados');
  assert.equal(results.rows[0].answers.nota, '9');

  const missing = data(await as(fx.a.cookie, 'query', 'missing', { formId: fx.form.id }));
  const missingNames = missing.rows.map((row) => row.name);

  assert.ok(missingNames.includes('João Exemplo Pereira'), 'João (Petrolina) falta');
  assert.ok(!missingNames.includes('Maria Teste da Silva'), 'Maria já respondeu');
  assert.ok(!missingNames.includes('Beatriz Modelo Andrade'), 'Beatriz está fora do público');

  const csv = await get(`/formularios/${fx.form.id}/csv`, fx.a.cookie);

  assert.equal(csv.status, 200);
  assert.match(csv.type ?? '', /text\/csv/);
  assert.ok(csv.bytes.toString('utf8').includes(fx.mariaProtocol));
  assert.ok(!csv.bytes.toString('utf8').includes('39053344705'), 'CPF inteiro na planilha');

  for (const [kind, procedure, input] of [
    ['query', 'get', { formId: fx.form.id }],
    ['query', 'results', { formId: fx.form.id }],
    ['query', 'missing', { formId: fx.form.id }],
    ['mutation', 'setClosed', { formId: fx.form.id, closed: true }],
  ]) {
    const denied = await as(fx.b.cookie, kind, procedure, input);

    assert.equal(denied.status, 404, `${procedure}: ${denied.text}`);
  }

  assert.equal((await get(`/formularios/${fx.form.id}/csv`, fx.b.cookie)).status, 404);
  assert.deepEqual(
    data(await as(fx.b.cookie, 'query', 'list', undefined)),
    [],
    'a lista da B não tem o formulário da A',
  );

  const asAdmin = await as(fx.adminCookie, 'query', 'get', { formId: fx.form.id });

  assert.equal(asAdmin.status, 200, asAdmin.text);
  assert.equal(data(asAdmin).responseCount, 1);
});

sessionTest('encerrar e reabrir; com respostas, as perguntas não mudam', async () => {
  assert.equal((await as(fx.a.cookie, 'mutation', 'setClosed', { formId: fx.form.id, closed: true })).status, 200);

  const closed = await verify(fx.form.code, JOAO);

  assert.equal(closed.ok, false);
  assert.ok(closed.text.includes('encerrado'), closed.text);
  assert.equal(data(await verify(fx.form.code, MARIA)).status, 'ALREADY', 'quem respondeu ainda vê o protocolo');

  assert.equal((await as(fx.a.cookie, 'mutation', 'setClosed', { formId: fx.form.id, closed: false })).status, 200);
  assert.equal(data(await verify(fx.form.code, JOAO)).status, 'OK');

  const form = data(await as(fx.a.cookie, 'query', 'get', { formId: fx.form.id }));
  const base = {
    kind: form.kind,
    title: `${form.title} (editado)`,
    intro: form.intro,
    termText: form.termText,
    questions: form.questions,
    audience: form.audience,
    closesAt: null,
  };

  const renamed = await as(fx.a.cookie, 'mutation', 'save', { id: form.id, definition: base });

  assert.equal(renamed.status, 200, `o título muda com respostas: ${renamed.text}`);

  const changed = await as(fx.a.cookie, 'mutation', 'save', {
    id: form.id,
    definition: { ...base, questions: base.questions.slice(1) },
  });

  assert.equal(changed.ok, false, 'as perguntas não mudam com respostas');
  assert.equal((await as(fx.a.cookie, 'mutation', 'delete', { formId: form.id })).ok, false, 'não apaga com respostas');
});

sessionTest('termo "li e concordo": lista de CPFs, exige o aceite', async () => {
  const created = await createForm(fx.a.cookie, {
    kind: 'TERM_ACCEPT',
    title: `Código de conduta ${RUN}`,
    intro: '',
    termText: 'Declaro que li o código de conduta.',
    questions: [],
    audience: { mode: 'CPFS', cpfs: [JOAO.cpf] },
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
  });

  const outside = await verify(created.code, MARIA);

  assert.ok(outside.text.includes(IDENTITY_ERROR), 'Maria não está na lista');

  const ok = data(await verify(created.code, JOAO));

  assert.equal(ok.status, 'OK');

  const notAccepted = await pub('submit', { code: created.code, pass: ok.pass, accepted: false });

  assert.equal(notAccepted.ok, false, 'sem o aceite');

  const sent = await pub('submit', { code: created.code, pass: ok.pass, accepted: true });

  assert.equal(sent.status, 200, sent.text);
  assert.equal(data(sent).signUrl, null);
  assert.ok(
    db(`select snapshot from "RevalleFormResponse" where protocol = '${data(sent).protocol}'`).includes(
      'Declaro que li o código de conduta.',
    ),
    'o instantâneo guarda o texto do termo que a pessoa aceitou',
  );
});

sessionTest(
  'termo com assinatura: segue para assinar sem pedir CPF de novo e o criador abre o PDF assinado',
  async () => {
    const created = await createForm(fx.a.cookie, {
      kind: 'TERM_SIGN',
      title: `Termo de uso do uniforme ${RUN}`,
      intro: '',
      termText: 'Recebi o uniforme e me comprometo a usá-lo em serviço.',
      questions: [],
      audience: { mode: 'ALL' },
      closesAt: null,
    });

    const email = `forms-assina-${RUN}@revalle.com.br`;
    const ok = data(await verify(created.code, FERNANDO));

    assert.equal(ok.status, 'OK');

    const noEmail = await pub('submit', { code: created.code, pass: ok.pass, accepted: true, email: '' });

    assert.equal(noEmail.ok, false, 'o termo com assinatura exige e-mail');

    const sent = await pub('submit', { code: created.code, pass: ok.pass, accepted: true, email });

    assert.equal(sent.status, 200, sent.text);

    const signUrl = data(sent).signUrl;

    assert.match(signUrl ?? '', /^\/sign\/[A-Za-z0-9_-]+$/);

    const token = signUrl.split('/').pop();
    const [recipientId, envelopeId] = db(
      `select id || '|' || "envelopeId" from "Recipient" where token = '${token}'`,
    ).split('|');

    // E-mail da empresa sem conta: a página de assinatura abre (não manda para o login).
    const signPage = await get(signUrl);

    assert.equal(signPage.status, 200, `a página de assinatura mandou para ${signPage.location}`);

    const accepted = await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });

    assert.equal(accepted.status, 200, accepted.text);
    assert.equal(data(accepted)?.status, 'PASSED', 'o portão não pede CPF de novo');

    const fieldId = Number(db(`select id from "Field" where "recipientId" = ${recipientId} and type = 'SIGNATURE'`));
    const signed = await trpc('envelope.field.sign', {
      token,
      fieldId,
      fieldValue: { type: 'SIGNATURE', value: 'Fernando Ensaio Barbosa' },
    });

    assert.equal(signed.status, 200, signed.text);

    const documentId = Number(db(`select "secondaryId" from "Envelope" where id = '${envelopeId}'`).replace(/\D/g, ''));
    const done = await completeWithCode({ token, documentId, email });

    assert.ok(done.ok, done.text);
    await waitFor(
      () => db(`select status from "Envelope" where id = '${envelopeId}'`) === 'COMPLETED',
      'a selagem do termo',
    );

    const results = data(await as(fx.a.cookie, 'query', 'results', { formId: created.id }));

    assert.equal(results.rows[0].sign.state, 'SIGNED');

    const responseId = results.rows[0].id;
    const pdf = await get(`/formularios/${created.id}/assinado/${responseId}`, fx.a.cookie);

    assert.equal(pdf.status, 200);
    assert.match(pdf.type ?? '', /application\/pdf/);
    assert.equal(pdf.bytes.subarray(0, 4).toString('latin1'), '%PDF');
    assert.equal((await get(`/formularios/${created.id}/assinado/${responseId}`, fx.b.cookie)).status, 404);

    const already = data(await verify(created.code, FERNANDO));

    assert.equal(already.status, 'ALREADY');
    assert.equal(already.signed, true);
    assert.equal(already.signUrl, null);

    // O envelope fica no time oculto dos contratos para colaboradores (fora das listas de documentos).
    assert.match(
      db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${envelopeId}'`),
      /^contratos-colab-/,
    );
  },
);
