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
// v.58 (revisão):
//   - sem e-mail da empresa no RH, o destinatário é sintético (.invalid): assina sem código, sem lembrete, e baixa o PDF
//     assinado na própria página; o cadastro recusa esse e-mail. Com e-mail da empresa (João), ele é o destinatário;
//   - lista de CPFs só do admin; "quem falta" sem CPF;
//   - o texto mudou depois que a página abriu: o envio é recusado;
//   - termo recusado libera uma resposta nova;
//   - limite por CPF: só a recusa conta.
// v.60 (código no e-mail pessoal, opção A):
//   - "sim, é meu": o código vai ao e-mail do Sólides (mascarado na tela); sem o código, nem protocolo nem passe de
//     responder; código errado conta tentativa; reenviar só depois de 60 s; aviso "você aceitou" depois;
//   - "não é meu": o código vai ao e-mail digitado, a resposta fica marcada INFORMED e o e-mail do Sólides recebe o
//     aviso; o e-mail digitado aparece na lista do admin (e só para o admin);
//   - sem e-mail no Sólides: digita o e-mail; termo com assinatura com destinatário da v.58, aviso depois de assinar.
// v.63 (times que acompanham, opção B, e o link a quem falta):
//   - quem está no Departamento Pessoal de Juazeiro (sem o perfil) vê o formulário que o DP acompanha, só com as respostas
//     e o "quem falta" de Juazeiro; planilha só de Juazeiro; editar, encerrar, apagar e mudar os times: 403; o
//     construtor manda para o início; quem está noutro time: 404;
//   - "Reenviar o link" (quem acompanha, dentro das revendas dele): o link chega ao e-mail do Sólides (Mailpit), sem
//     código; 1 por pessoa em 24 h, de quem quer que seja; pessoa de outra revenda: 404; sem e-mail: 400;
//   - "Avisar quem falta": plano com quem fica de fora, um lote por vez (409 também para o dono) e o primeiro e-mail
//     sai na varredura do minuto.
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
  createConfirmedAccount,
  db,
  dbWithoutProofLock,
  emailCodeOf,
  fetchIdempotent,
  hasPlaywrightImage,
  mailIdsTo,
  postSignup,
  runBrowserScript,
  SIGNUP_COLABORADOR,
  signIn,
  trpc,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// v.63/v.64: a máscara do e-mail na página (o domínio inteiro; um * por letra escondida, até 8). 9+: 3 primeiras e 2
// últimas; 7-8: 2 e 1; 4-6: 2 e nada; até 3: a primeira e ** fixo.
const maskedLocal = (email) => {
  const [local, domain] = email.toLowerCase().split('@');

  if (local.length <= 3) {
    return `${local.slice(0, 1)}**@${domain}`;
  }

  const [head, tail] = local.length >= 9 ? [3, 2] : local.length >= 7 ? [2, 1] : [2, 0];

  return `${local.slice(0, head)}${'*'.repeat(Math.min(8, local.length - head - tail))}${local.slice(local.length - tail)}@${domain}`;
};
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

// A versão (SHA-256 do texto) que a página recebe ao abrir: o envio a devolve.
const versionOf = async (code) => {
  const res = await trpcAs('', 'query', 'revalle.forms.public.get', { code });

  assert.equal(res.status, 200, res.text);

  return data(res).version;
};

const submit = async (code, input, version) =>
  pub('submit', { code, ...input, version: version ?? (await versionOf(code)) });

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
  fx.adminForms = [];
  fx.ready = true;
});

after(() => {
  if (!fx.accounts) {
    return;
  }

  const ids = fx.accounts.join(',');
  const safe = (sql) => {
    try {
      dbWithoutProofLock(sql);
    } catch (error) {
      console.error(`limpeza: ${error.message.split('\n')[0]}`);
    }
  };

  safe(
    `delete from "Envelope" where id in (select "envelopeId" from "RevalleFormResponse" r join "RevalleForm" f on f.id = r."formId" where f."createdById" in (${ids}) and r."envelopeId" is not null)`,
  );
  safe(`delete from "RevalleForm" where "createdById" in (${ids})`);

  if (fx.adminForms?.length) {
    safe(`delete from "RevalleForm" where id in (${fx.adminForms.map((id) => `'${id}'`).join(',')})`);
  }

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

  const missingRequired = await submit(created.code, { pass: data(ok).pass, answers: { turno: 'Manhã' } });

  assert.equal(missingRequired.ok, false, 'pergunta obrigatória sem resposta');

  const badOption = await submit(created.code, {
    pass: data(ok).pass,
    answers: { nome_chefe: 'Fulano', turno: 'Noite', nota: 8 },
  });

  assert.equal(badOption.ok, false, 'opção que não existe');

  const answers = { nome_chefe: 'Fulano de Tal', turno: 'Tarde', nota: 9, extras: ['Vale', 'Plano'] };
  const sent = await submit(created.code, { pass: data(ok).pass, answers });

  assert.equal(sent.status, 200, sent.text);
  assert.match(data(sent).protocol, /^F-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  fx.mariaProtocol = data(sent).protocol;

  const again = await submit(created.code, { pass: data(ok).pass, answers });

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
  assert.ok(
    missing.rows.every((row) => !('cpfMasked' in row) && !('cpf' in row)),
    '"quem falta" não leva CPF (v.58)',
  );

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
  const joao = data(await verify(fx.form.code, JOAO));

  assert.equal(joao.status, 'OK');

  const versionBefore = await versionOf(fx.form.code);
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

  // A página do João abriu antes da mudança: o envio é recusado (o registro seria de um texto que ele não leu).
  const stale = await submit(
    fx.form.code,
    { pass: joao.pass, answers: { nome_chefe: 'Fulano', turno: 'Manhã', nota: 7 } },
    versionBefore,
  );

  assert.equal(stale.status, 409, stale.text);
  assert.ok(stale.text.includes('mudou'), stale.text);

  const changed = await as(fx.a.cookie, 'mutation', 'save', {
    id: form.id,
    definition: { ...base, questions: base.questions.slice(1) },
  });

  assert.equal(changed.ok, false, 'as perguntas não mudam com respostas');
  assert.equal((await as(fx.a.cookie, 'mutation', 'delete', { formId: form.id })).ok, false, 'não apaga com respostas');
});

sessionTest('termo "li e concordo": lista de CPFs (só o admin), exige o aceite', async () => {
  const definition = {
    kind: 'TERM_ACCEPT',
    title: `Código de conduta ${RUN}`,
    intro: '',
    termText: 'Declaro que li o código de conduta.',
    questions: [],
    audience: { mode: 'CPFS', cpfs: [JOAO.cpf] },
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    emailCode: false, // v.60: o código tem o teste dele
  };

  // v.58 (LGPD): a lista de CPFs, com o "quem falta", diria a quem é cada CPF.
  const byCreator = await as(fx.a.cookie, 'mutation', 'save', { definition });

  assert.equal(byCreator.status, 403, byCreator.text);

  const created = await createForm(fx.adminCookie, definition);

  fx.adminForms.push(created.id);

  const outside = await verify(created.code, MARIA);

  assert.ok(outside.text.includes(IDENTITY_ERROR), 'Maria não está na lista');

  const ok = data(await verify(created.code, JOAO));

  assert.equal(ok.status, 'OK');

  const notAccepted = await submit(created.code, { pass: ok.pass, accepted: false });

  assert.equal(notAccepted.ok, false, 'sem o aceite');

  const sent = await submit(created.code, { pass: ok.pass, accepted: true });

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
  'termo com assinatura sem e-mail da empresa: destinatário sintético, assina sem código e baixa o PDF na página',
  async () => {
    const created = await createForm(fx.a.cookie, {
      kind: 'TERM_SIGN',
      title: `Termo de uso do uniforme ${RUN}`,
      intro: '',
      termText: 'Recebi o uniforme e me comprometo a usá-lo em serviço.',
      questions: [],
      audience: { mode: 'ALL' },
      closesAt: null,
      emailCode: false, // v.60: o código tem o teste dele
    });

    fx.signForm = created;

    const ok = data(await verify(created.code, FERNANDO));

    assert.equal(ok.status, 'OK');
    assert.ok(!('email' in ok.person), 'a conferência não devolve e-mail');

    // Um e-mail digitado (página antiga) é ignorado: o destinatário sai do RH.
    const sent = await submit(created.code, {
      pass: ok.pass,
      accepted: true,
      email: `forms-digitado-${RUN}@revalle.com.br`,
    });

    assert.equal(sent.status, 200, sent.text);

    const signUrl = data(sent).signUrl;

    assert.match(signUrl ?? '', /^\/sign\/[A-Za-z0-9_-]+$/);

    const token = signUrl.split('/').pop();
    const [recipientId, envelopeId, recipientEmail, reminder, recipientAuth] = db(
      `select id || '|' || "envelopeId" || '|' || email || '|' || coalesce("nextReminderAt"::text, 'null') || '|' || "authOptions"::text from "Recipient" where token = '${token}'`,
    ).split('|');

    assert.match(recipientEmail, /^resposta-[a-z0-9]+@formularios\.revsign\.invalid$/);
    assert.equal(reminder, 'null', 'sem lembrete agendado');
    assert.ok(!recipientAuth.includes('TWO_FACTOR_AUTH'), recipientAuth);
    assert.ok(
      !db(`select "authOptions"::text from "Envelope" where id = '${envelopeId}'`).includes('TWO_FACTOR_AUTH'),
      'o documento não pede o código por e-mail',
    );

    // Ninguém cria conta com o endereço sintético.
    const signup = await postSignup({
      name: 'Tentativa',
      email: recipientEmail,
      password,
      revalleCpf: SIGNUP_COLABORADOR.cpf,
      revalleBirthDate: SIGNUP_COLABORADOR.birthDate,
    });

    assert.equal(signup.ok, false, signup.text);
    assert.equal(db(`select count(*) from "User" where lower(email) = '${recipientEmail}'`), '0');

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
    const done = await trpc('recipient.completeDocumentWithToken', { token, documentId });

    assert.ok(done.ok, `conclui sem o código por e-mail: ${done.text}`);
    await waitFor(
      () => db(`select status from "Envelope" where id = '${envelopeId}'`) === 'COMPLETED',
      'a selagem do termo',
    );

    // Depois de assinar, a volta para a página do formulário traz o passe de baixar.
    const redirectUrl = db(
      `select m."redirectUrl" from "Envelope" e join "DocumentMeta" m on m.id = e."documentMetaId" where e.id = '${envelopeId}'`,
    );
    const back = new URL(redirectUrl);

    assert.equal(back.pathname, `/f/${created.code}`);
    assert.ok(back.searchParams.get('protocolo'));

    // O passe vai no endereço (histórico, logs): leva o id da resposta, nunca o CPF.
    const downloadPass = back.searchParams.get('t');

    assert.ok(!Buffer.from(downloadPass.split('.')[0], 'base64url').toString('utf8').includes(FERNANDO.cpf));

    const download = await get(`/f/${created.code}/assinado?t=${encodeURIComponent(downloadPass)}`);

    assert.equal(download.status, 200);
    assert.match(download.type ?? '', /application\/pdf/);
    assert.match(download.disposition ?? '', /attachment/);
    assert.equal(download.bytes.subarray(0, 4).toString('latin1'), '%PDF');

    // O passe de responder não baixa, e passe adulterado também não.
    assert.equal((await get(`/f/${created.code}/assinado?t=${encodeURIComponent(ok.pass)}`)).status, 404);
    assert.equal((await get(`/f/${created.code}/assinado?t=x.y`)).status, 404);

    const results = data(await as(fx.a.cookie, 'query', 'results', { formId: created.id }));

    assert.equal(results.rows[0].sign.state, 'SIGNED');

    const responseId = results.rows[0].id;
    const pdf = await get(`/formularios/${created.id}/assinado/${responseId}`, fx.a.cookie);

    assert.equal(pdf.status, 200);
    assert.equal(pdf.bytes.subarray(0, 4).toString('latin1'), '%PDF');
    assert.equal((await get(`/formularios/${created.id}/assinado/${responseId}`, fx.b.cookie)).status, 404);

    // Conferindo de novo: já assinado, com o endereço de baixar.
    const already = data(await verify(created.code, FERNANDO));

    assert.equal(already.status, 'ALREADY');
    assert.equal(already.signed, true);
    assert.equal(already.signUrl, null);
    assert.match(already.downloadUrl ?? '', new RegExp(`^/f/${created.code}/assinado\\?t=`));
    assert.equal((await get(already.downloadUrl)).status, 200);

    // O envelope fica no time oculto dos contratos para colaboradores (fora das listas de documentos), e o Admin →
    // Documentos o chama de termo de formulário.
    assert.match(
      db(`select t.url from "Envelope" e join "Team" t on t.id = e."teamId" where e.id = '${envelopeId}'`),
      /^contratos-colab-/,
    );

    const adminDocs = await trpcAs(fx.adminCookie, 'query', 'revalle.adminDocuments.find', {
      query: envelopeId,
      situation: 'TODOS',
    });

    assert.equal(adminDocs.status, 200, adminDocs.text);
    assert.deepEqual(
      data(adminDocs).rows.map((row) => row.type),
      ['FORMULARIO'],
    );
  },
);

sessionTest(
  'termo com assinatura com e-mail da empresa: ele é o destinatário; termo recusado libera nova resposta',
  async () => {
    const ok = data(await verify(fx.signForm.code, JOAO));

    assert.equal(ok.status, 'OK');

    const sent = await submit(fx.signForm.code, { pass: ok.pass, accepted: true });

    assert.equal(sent.status, 200, sent.text);

    const token = data(sent).signUrl.split('/').pop();
    const [envelopeId, recipientEmail] = db(
      `select "envelopeId" || '|' || email from "Recipient" where token = '${token}'`,
    ).split('|');

    assert.equal(recipientEmail, 'com.email@revalle.com.br');
    assert.ok(
      db(`select "authOptions"::text from "Envelope" where id = '${envelopeId}'`).includes('TWO_FACTOR_AUTH'),
      'com caixa de e-mail, o código por e-mail continua',
    );

    const pending = data(await verify(fx.signForm.code, JOAO));

    assert.equal(pending.status, 'ALREADY');
    assert.ok(pending.signUrl, 'pendente: continua de onde parou');

    // A pessoa recusa o termo: a resposta não prende o CPF.
    assert.equal((await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' })).status, 200);

    const documentId = Number(db(`select "secondaryId" from "Envelope" where id = '${envelopeId}'`).replace(/\D/g, ''));
    const rejected = await trpc('recipient.rejectDocumentWithToken', { token, documentId, reason: 'Teste de recusa' });

    assert.ok(rejected.ok, rejected.text);
    await waitFor(() => db(`select status from "Envelope" where id = '${envelopeId}'`) === 'REJECTED', 'a recusa');

    const again = data(await verify(fx.signForm.code, JOAO));

    assert.equal(again.status, 'OK', 'termo recusado: responde de novo');

    const resent = await submit(fx.signForm.code, { pass: again.pass, accepted: true });

    assert.equal(resent.status, 200, resent.text);
    assert.notEqual(data(resent).protocol, data(sent).protocol);
    assert.notEqual(data(resent).signUrl, data(sent).signUrl);

    // O documento recusado continua existindo (histórico); a resposta nova aponta para o novo.
    dbWithoutProofLock(`delete from "Envelope" where id = '${envelopeId}'`);
  },
);

sessionTest('limite por CPF: só a recusa conta, em 24 horas móveis, sem CPF na chave', async () => {
  db(`delete from "RateLimit" where action like 'revalle.form%'`);

  const created = await createForm(fx.a.cookie, {
    kind: 'FORM',
    title: `Limite ${RUN}`,
    intro: '',
    questions: [{ id: 'q', label: 'Ok?', type: 'SINGLE', required: true, options: ['Sim', 'Não'] }],
    audience: { mode: 'ALL' },
    closesAt: null,
  });

  for (let index = 0; index < 12; index += 1) {
    assert.equal(data(await verify(created.code, BEATRIZ)).status, 'OK', `conferência certa ${index + 1}`);
  }

  for (let index = 0; index < 10; index += 1) {
    const wrong = await verify(created.code, { ...BEATRIZ, birthDate: '10/09/1988' });

    assert.ok(wrong.text.includes(IDENTITY_ERROR), `recusa ${index + 1}: ${wrong.text}`);
  }

  const locked = await verify(created.code, BEATRIZ);

  assert.equal(locked.status, 429, locked.text);

  const keys = db(`select distinct key from "RateLimit" where action = 'revalle.form-cpf-fail'`).split('\n');

  assert.equal(keys.length, 1);
  assert.ok(!keys[0].includes(BEATRIZ.cpf), 'sem CPF na chave');
  assert.equal(
    db(`select count(*) from "RateLimit" where action = 'revalle.form-cpf-fail'`),
    '10',
    'só as recusas ficam',
  );

  // A janela é móvel: as recusas de mais de 24 horas saem da conta.
  db(`update "RateLimit" set bucket = bucket - interval '25 hours' where action = 'revalle.form-cpf-fail'`);
  assert.equal(data(await verify(created.code, BEATRIZ)).status, 'OK');

  db(`delete from "RateLimit" where action like 'revalle.form%'`);
});

// v.60: o e-mail do Sólides de cada CPF (a sincronização enche; na base de teste, direto no banco).
const setSolidesEmail = (person, email) => {
  const cpf = person.cpf.replace(/\D/g, '');

  db(`delete from "RevalleHrPersonalEmail" where cpf = '${cpf}'`);

  if (email) {
    db(`insert into "RevalleHrPersonalEmail" (cpf, email) values ('${cpf}', '${email}')`);
  }
};

const termDefinition = (kind, title, extra = {}) => ({
  kind,
  title: `${title} ${RUN}`,
  intro: '',
  termText: 'Declaro que recebi as orientações de segurança.',
  questions: [],
  audience: { mode: 'ALL' },
  closesAt: null,
  ...extra,
});

/** Pede o código e o lê do e-mail que chegou a `to`. */
const sendAndReadCode = async (code, pass, choice, to) => {
  const seen = await mailIdsTo(to);
  const sent = await pub('sendCode', { code, pass, choice });

  assert.equal(sent.status, 200, sent.text);

  const mail = await waitNewMail(to, seen, { matches: (item) => !!emailCodeOf(item), what: 'o código' });

  return { sent: data(sent), otp: emailCodeOf(mail) };
};

sessionTest('código no e-mail: "sim, é meu" vai ao e-mail do Sólides e libera a resposta', async () => {
  db(`delete from "RateLimit" where action like 'revalle.form%'`);

  const personal = `forms-maria-${RUN}@pessoal.test`;

  setSolidesEmail(MARIA, personal);

  // Termo novo: o código vem ligado.
  const created = await createForm(fx.a.cookie, termDefinition('TERM_ACCEPT', 'Orientações de segurança'));

  assert.equal(data(await as(fx.a.cookie, 'query', 'get', { formId: created.id })).emailCode, true);

  const step = data(await verify(created.code, MARIA));

  assert.equal(step.status, 'EMAIL');
  assert.equal(step.maskedEmail, maskedLocal(personal));
  assert.ok(!JSON.stringify(step).includes(personal), 'o e-mail inteiro não vai para o navegador');

  // O passe do código não responde.
  const early = await submit(created.code, { pass: step.pass, accepted: true });

  assert.equal(early.status, 401, early.text);

  const { sent, otp } = await sendAndReadCode(created.code, step.pass, { target: 'SOLIDES' }, personal);

  assert.equal(sent.sentTo, maskedLocal(personal));
  assert.match(otp ?? '', /^\d{6}$/);

  const tooSoon = await pub('sendCode', { code: created.code, pass: step.pass, choice: { target: 'SOLIDES' } });

  assert.equal(tooSoon.status, 429, 'reenviar só depois de 60 s');

  const wrong = await pub('confirmCode', {
    code: created.code,
    pass: step.pass,
    otp: otp === '000000' ? '111111' : '000000',
  });

  assert.equal(wrong.ok, false);
  assert.ok(wrong.text.includes('Restam 4 tentativas'), wrong.text);

  const confirmed = await pub('confirmCode', { code: created.code, pass: step.pass, otp });

  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(data(confirmed).status, 'OK');

  const seen = await mailIdsTo(personal);
  const answered = await submit(created.code, { pass: data(confirmed).pass, accepted: true });

  assert.equal(answered.status, 200, answered.text);
  assert.equal(
    db(
      `select "codeEmail" || '|' || "codeEmailSource" from "RevalleFormResponse" where protocol = '${data(answered).protocol}'`,
    ),
    `${personal}|SOLIDES`,
  );

  await waitNewMail(personal, seen, {
    matches: (mail) => mail.Subject?.startsWith('Você aceitou o termo'),
    what: 'o aviso "você aceitou"',
  });

  // De novo: o protocolo também só sai depois do código.
  assert.equal(data(await verify(created.code, MARIA)).status, 'EMAIL');

  const results = data(await as(fx.a.cookie, 'query', 'results', { formId: created.id }));

  assert.deepEqual(results.rows[0].codeEmail, { masked: maskedLocal(personal), informed: false });

  // Formulário comum: o código vem desligado.
  const plain = await createForm(fx.a.cookie, {
    kind: 'FORM',
    title: `Sem código ${RUN}`,
    intro: '',
    questions: [{ id: 'q', label: 'Ok?', type: 'SINGLE', required: true, options: ['Sim', 'Não'] }],
    audience: { mode: 'ALL' },
    closesAt: null,
  });

  assert.equal(data(await verify(plain.code, MARIA)).status, 'OK');
});

sessionTest('código no e-mail: "não é meu" marca o e-mail informado, avisa o do Sólides e entra na lista', async () => {
  db(`delete from "RateLimit" where action like 'revalle.form%'`);

  const old = `forms-joao-${RUN}@pessoal.test`;
  const typed = `forms-joao-novo-${RUN}@outro.test`;

  setSolidesEmail(JOAO, old);

  const created = await createForm(fx.a.cookie, termDefinition('TERM_ACCEPT', 'Uso do celular'));
  const step = data(await verify(created.code, JOAO));

  assert.equal(step.status, 'EMAIL');

  const bad = await pub('sendCode', { code: created.code, pass: step.pass, choice: { target: 'OTHER', email: 'x' } });

  assert.equal(bad.ok, false, 'e-mail inválido');

  const oldSeen = await mailIdsTo(old);
  const { otp } = await sendAndReadCode(created.code, step.pass, { target: 'OTHER', email: typed }, typed);
  const confirmed = await pub('confirmCode', { code: created.code, pass: step.pass, otp });

  assert.equal(data(confirmed).status, 'OK', confirmed.text);

  const alert = await waitNewMail(old, oldSeen, {
    matches: (mail) => mail.Subject === 'Informaram um novo e-mail no seu CPF',
    what: 'o aviso ao e-mail do Sólides',
  });

  assert.ok(alert.Text.includes(maskedLocal(typed)), 'o aviso mostra o e-mail novo mascarado');
  assert.ok(!alert.Text.includes(typed));

  const answered = await submit(created.code, { pass: data(confirmed).pass, accepted: true });

  assert.equal(answered.status, 200, answered.text);
  assert.equal(
    db(`select "codeEmailSource" from "RevalleFormResponse" where protocol = '${data(answered).protocol}'`),
    'INFORMED',
  );

  const results = data(await as(fx.a.cookie, 'query', 'results', { formId: created.id }));

  assert.equal(results.rows[0].codeEmail.informed, true);

  // A lista do admin: com o e-mail do Sólides e o informado; só o admin abre.
  const list = await trpcAs(fx.adminCookie, 'query', 'revalle.people.informedEmails', { search: typed });

  assert.equal(list.status, 200, list.text);
  assert.deepEqual(
    data(list).rows.map((row) => [row.solidesEmail, row.email, row.confirmed, row.formTitle]),
    [[old, typed, true, `Uso do celular ${RUN}`]],
  );
  assert.ok(!JSON.stringify(data(list)).includes(JOAO.cpf), 'CPF mascarado');
  assert.equal((await trpcAs(fx.a.cookie, 'query', 'revalle.people.informedEmails', {})).status, 403);
});

sessionTest(
  'código no e-mail: sem e-mail no Sólides, digita o e-mail; termo com assinatura avisa depois de assinar',
  async () => {
    db(`delete from "RateLimit" where action like 'revalle.form%'`);

    const typed = `forms-fernando-${RUN}@pessoal.test`;

    setSolidesEmail(FERNANDO, null);

    const created = await createForm(fx.a.cookie, termDefinition('TERM_SIGN', 'Recebimento de EPI'));
    const step = data(await verify(created.code, FERNANDO));

    assert.equal(step.status, 'EMAIL');
    assert.equal(step.maskedEmail, null);

    const noSolides = await pub('sendCode', { code: created.code, pass: step.pass, choice: { target: 'SOLIDES' } });

    assert.equal(noSolides.ok, false, 'sem e-mail no Sólides, "é meu" não serve');

    const { otp } = await sendAndReadCode(created.code, step.pass, { target: 'OTHER', email: typed }, typed);
    const confirmed = data(await pub('confirmCode', { code: created.code, pass: step.pass, otp }));

    assert.equal(confirmed.status, 'OK');

    const sent = await submit(created.code, { pass: confirmed.pass, accepted: true });

    assert.equal(sent.status, 200, sent.text);

    // O destinatário continua o da v.58 (sintético, sem e-mail da empresa): o e-mail pessoal só recebe código e avisos.
    const token = data(sent).signUrl.split('/').pop();
    const [recipientId, envelopeId, recipientEmail] = db(
      `select id || '|' || "envelopeId" || '|' || email from "Recipient" where token = '${token}'`,
    ).split('|');

    assert.match(recipientEmail, /@formularios\.revsign\.invalid$/);
    assert.equal(
      db(`select "codeEmailSource" from "RevalleFormResponse" where "envelopeId" = '${envelopeId}'`),
      'INFORMED',
    );

    assert.equal((await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' })).status, 200);

    const fieldId = Number(db(`select id from "Field" where "recipientId" = ${recipientId} and type = 'SIGNATURE'`));

    assert.equal(
      (
        await trpc('envelope.field.sign', {
          token,
          fieldId,
          fieldValue: { type: 'SIGNATURE', value: 'Fernando Ensaio Barbosa' },
        })
      ).status,
      200,
    );

    const seen = await mailIdsTo(typed);
    const documentId = Number(db(`select "secondaryId" from "Envelope" where id = '${envelopeId}'`).replace(/\D/g, ''));
    const done = await trpc('recipient.completeDocumentWithToken', { token, documentId });

    assert.ok(done.ok, done.text);

    const notice = await waitNewMail(typed, seen, {
      matches: (mail) => mail.Subject?.startsWith('Você assinou o termo'),
      what: 'o aviso "você assinou"',
      timeoutMs: 120_000,
    });

    assert.ok(notice.Text.includes('Não foi você? Avise o DP'), notice.Text);
    assert.equal(
      db(
        `select count(*) from "RevalleFormResponse" where "envelopeId" = '${envelopeId}' and "signedNoticeAt" is not null`,
      ),
      '1',
    );
  },
);

// --- v.63: times que acompanham e o link a quem falta -------------------------------------------------------------

const ACEITE_JZ = { cpf: '41000000222', name: 'Teste Aceite F4 2' }; // ativa, Juazeiro
const CADASTRO_JZ = { cpf: '11144477735', name: 'Teste Cadastro' }; // ativa, Juazeiro
const DONO_JZ = { cpf: '45000000110', name: 'Teste Dono Anterior' }; // ativo, Juazeiro
const DONO_PE = { cpf: '45000000200', name: 'Teste Dono Novo' }; // ativo, Petrolina

const unitOrgId = (name) =>
  db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = '${name}'`,
  );

const putInUnitTeam = async (userId, orgId, teamName) => {
  const teamId = Number(db(`select id from "Team" where "organisationId" = '${orgId}' and name = '${teamName}'`));
  const res = await trpcAs(fx.adminCookie, 'mutation', 'revalle.people.save', {
    userId,
    primaryOrganisationId: orgId,
    units: [{ organisationId: orgId, teams: [{ teamId }] }],
    isFinanceMember: false,
    isAccountingMember: false,
    scopeOrganisationIds: [],
  });

  assert.equal(res.status, 200, res.text);
};

const answerForm = async (code, person) => {
  const ok = await verify(code, person);

  assert.equal(data(ok)?.status, 'OK', ok.text);

  const sent = await submit(code, { pass: data(ok).pass, answers: { q1: 'ok' } });

  assert.equal(sent.status, 200, sent.text);

  return data(sent).protocol;
};

const trackingSetup = async () => {
  if (fx.tracking) {
    return fx.tracking;
  }

  db(`delete from "RateLimit" where action like 'revalle.form%'`);

  const juazeiro = unitOrgId('Juazeiro');
  const dpTeamId = db(`select id from "RevalleStandardTeam" where name = 'Departamento Pessoal'`);

  assert.ok(juazeiro && dpTeamId, 'unidade Juazeiro e time padrão Departamento Pessoal (bootstrap-creds.mjs)');

  const dp = await createConfirmedAccount({ email: `forms-dp-${RUN}@revalle.com.br`, name: 'Acompanha DP', password });
  const fin = await createConfirmedAccount({ email: `forms-fin-${RUN}@revalle.com.br`, name: 'Outro Time', password });

  fx.accounts.push(dp.id, fin.id);
  await putInUnitTeam(dp.id, juazeiro, 'Departamento Pessoal');
  await putInUnitTeam(fin.id, juazeiro, 'Financeiro');

  const res = await as(fx.a.cookie, 'mutation', 'save', {
    definition: {
      kind: 'FORM',
      title: `Acompanhado pelo DP ${RUN}`,
      intro: '',
      questions: [{ id: 'q1', label: 'Comentário', type: 'SHORT_TEXT', required: false }],
      audience: { mode: 'ALL' },
      closesAt: null,
    },
    trackingTeamIds: [dpTeamId],
  });

  assert.equal(res.status, 200, res.text);

  const form = data(res);
  const mariaProtocol = await answerForm(form.code, MARIA); // Juazeiro
  const joaoProtocol = await answerForm(form.code, JOAO); // Petrolina

  fx.tracking = { form, dp, fin, dpTeamId, mariaProtocol, joaoProtocol };

  return fx.tracking;
};

sessionTest('v.63: o DP de Juazeiro acompanha só para ler, só com Juazeiro; outro time não vê', async () => {
  const { form, dp, fin, dpTeamId, mariaProtocol, joaoProtocol } = await trackingSetup();

  // O dono vê tudo e os times.
  const asOwner = data(await as(fx.a.cookie, 'query', 'get', { formId: form.id }));

  assert.equal(asOwner.canManage, true);
  assert.deepEqual(
    asOwner.trackingTeams.map((team) => team.id),
    [dpTeamId],
  );
  assert.equal(data(await as(fx.a.cookie, 'query', 'results', { formId: form.id })).total, 2);

  // Quem acompanha: na lista, na página, só Juazeiro.
  const list = data(await as(dp.cookie, 'query', 'list', undefined));
  const row = list.find((item) => item.id === form.id);

  assert.ok(row, 'o formulário está na lista de quem acompanha');
  assert.equal(row.access, 'TRACKER');
  assert.equal(row.responseCount, 1);

  const asTracker = data(await as(dp.cookie, 'query', 'get', { formId: form.id }));

  assert.equal(asTracker.canManage, false);
  assert.deepEqual(asTracker.scopeUnits, ['Juazeiro']);
  assert.equal(asTracker.responseCount, 1);

  const results = data(await as(dp.cookie, 'query', 'results', { formId: form.id }));

  assert.deepEqual(
    results.rows.map((item) => item.protocol),
    [mariaProtocol],
  );

  const missing = data(await as(dp.cookie, 'query', 'missing', { formId: form.id }));

  assert.ok(missing.rows.length > 0);
  assert.ok(
    missing.rows.every((item) => item.unit === 'Juazeiro'),
    missing.rows.map((item) => item.unit).join(', '),
  );
  assert.ok(missing.rows.some((item) => item.name === ACEITE_JZ.name));
  assert.ok(
    missing.rows.every((item) => !('cpf' in item)),
    '"quem falta" sem CPF',
  );

  const csv = await get(`/formularios/${form.id}/csv`, dp.cookie);

  assert.equal(csv.status, 200);
  assert.ok(csv.bytes.toString('utf8').includes(mariaProtocol));
  assert.ok(!csv.bytes.toString('utf8').includes(joaoProtocol), 'a planilha não traz Petrolina');

  assert.equal((await get('/formularios', dp.cookie)).status, 200, 'a aba aparece sem o perfil');
  assert.equal((await get(`/formularios/${form.id}`, dp.cookie)).status, 200);
  assert.ok([301, 302, 303].includes((await get(`/formularios/${form.id}/editar`, dp.cookie)).status));

  // Só ler: mudar é do dono e do admin.
  const definition = {
    kind: asOwner.kind,
    title: 'mudado',
    intro: asOwner.intro,
    questions: asOwner.questions,
    audience: asOwner.audience,
    closesAt: null,
  };

  for (const [procedure, input] of [
    ['save', { id: form.id, definition, trackingTeamIds: [] }],
    ['setClosed', { formId: form.id, closed: true }],
    ['delete', { formId: form.id }],
    ['setTrackingTeams', { formId: form.id, standardTeamIds: [] }],
  ]) {
    const denied = await as(dp.cookie, 'mutation', procedure, input);

    assert.equal(denied.status, 403, `${procedure}: ${denied.text}`);
  }

  assert.equal(db(`select count(*) from "RevalleFormTeam" where "formId" = '${form.id}'`), '1');
  assert.equal(db(`select "closedAt" is null from "RevalleForm" where id = '${form.id}'`), 't');

  // Outro time (Financeiro de Juazeiro), sem o perfil: não vê.
  for (const procedure of ['get', 'results', 'missing']) {
    assert.equal((await as(fin.cookie, 'query', procedure, { formId: form.id })).status, 404, procedure);
  }

  assert.equal((await get(`/formularios/${form.id}/csv`, fin.cookie)).status, 404);
  assert.ok(!(data(await as(fin.cookie, 'query', 'list', undefined)) ?? []).some((item) => item.id === form.id));
});

sessionTest('v.63: "Reenviar o link" e "Avisar quem falta" (quem acompanha, dentro das revendas dele)', async () => {
  const { form, dp, fin } = await trackingSetup();

  const aceiteEmail = `forms-link-aceite-${RUN}@pessoal.test`;
  const donoJzEmail = `forms-link-donojz-${RUN}@pessoal.test`;

  setSolidesEmail(ACEITE_JZ, aceiteEmail);
  setSolidesEmail(DONO_JZ, donoJzEmail);
  setSolidesEmail(DONO_PE, `forms-link-donope-${RUN}@pessoal.test`);
  setSolidesEmail(CADASTRO_JZ, null);

  try {
    const missing = data(await as(dp.cookie, 'query', 'missing', { formId: form.id }));
    const byName = (rows, name) => rows.find((item) => item.name === name);
    const aceite = byName(missing.rows, ACEITE_JZ.name);
    const cadastro = byName(missing.rows, CADASTRO_JZ.name);

    assert.equal(aceite.emailMasked, maskedLocal(aceiteEmail));
    assert.ok(!JSON.stringify(missing).includes(aceiteEmail), 'o e-mail inteiro não vai para a tela');
    assert.equal(cadastro.emailMasked, null);

    // Uma pessoa, na hora: chega o link, sem código.
    const seen = await mailIdsTo(aceiteEmail);
    const sent = await as(dp.cookie, 'mutation', 'linkSend', { formId: form.id, ref: aceite.ref });

    assert.equal(sent.status, 200, sent.text);
    assert.equal(data(sent).sentTo, maskedLocal(aceiteEmail));

    const mail = await waitNewMail(aceiteEmail, seen, { what: 'o link do formulário' });

    assert.ok(mail.Subject.includes(`Acompanhado pelo DP ${RUN}`), mail.Subject);
    assert.ok(mail.Text.includes(`/f/${form.code}`), 'o e-mail traz o link');
    assert.ok(mail.Text.includes('Se não foi você quem pediu, ignore'), mail.Text);
    assert.equal(emailCodeOf(mail), undefined, 'nunca o código');
    assert.equal(
      db(
        `select count(*) from "RevalleFormLinkNotice" where "formId" = '${form.id}' and cpf = '${ACEITE_JZ.cpf}' and status = 'SENT' and "sentById" = ${dp.id}`,
      ),
      '1',
      'fica registrado quem mandou',
    );

    // 24 h por pessoa, venha de quem vier (o dono também não manda de novo).
    const ownerMissing = data(await as(fx.a.cookie, 'query', 'missing', { formId: form.id }));
    const again = await as(fx.a.cookie, 'mutation', 'linkSend', {
      formId: form.id,
      ref: byName(ownerMissing.rows, ACEITE_JZ.name).ref,
    });

    assert.equal(again.status, 429, again.text);
    assert.ok(byName(ownerMissing.rows, ACEITE_JZ.name).notifiedAt, '"Avisado em" na linha');

    // Fora das revendas de quem acompanha: 404. Sem e-mail: 400. Outro time: 404.
    const petrolina = await as(dp.cookie, 'mutation', 'linkSend', {
      formId: form.id,
      ref: byName(ownerMissing.rows, DONO_PE.name).ref,
    });

    assert.equal(petrolina.status, 404, petrolina.text);
    assert.equal((await as(dp.cookie, 'mutation', 'linkSend', { formId: form.id, ref: cadastro.ref })).status, 400);
    assert.equal((await as(fin.cookie, 'mutation', 'linkSend', { formId: form.id, ref: aceite.ref })).status, 404);

    // Em lote: o plano diz quem fica de fora; um lote por vez, para todos.
    const plan = data(await as(dp.cookie, 'query', 'linkBulkPlan', { formId: form.id }));

    assert.ok(plan.count >= 1, JSON.stringify(plan)); // ao menos o Dono Anterior
    assert.ok(plan.withoutEmail >= 1, 'quem está sem e-mail no Sólides fica de fora');
    assert.ok(plan.recent >= 1, 'quem recebeu há pouco fica de fora');
    assert.ok(plan.secondsBetween > 0);

    const seenDono = await mailIdsTo(donoJzEmail);
    const started = await as(dp.cookie, 'mutation', 'linkBulkStart', { formId: form.id });

    assert.equal(started.status, 200, started.text);
    assert.equal(data(started).running, true);
    assert.equal(data(started).total, plan.count);
    assert.equal(
      db(`select count(*) from "RevalleFormLinkNotice" where "formId" = '${form.id}' and cpf = '${DONO_PE.cpf}'`),
      '0',
      'o lote de quem acompanha não leva Petrolina',
    );

    assert.equal((await as(dp.cookie, 'mutation', 'linkBulkStart', { formId: form.id })).status, 409);
    assert.equal((await as(fx.a.cookie, 'mutation', 'linkBulkStart', { formId: form.id })).status, 409);
    assert.equal((await as(fin.cookie, 'mutation', 'linkBulkStart', { formId: form.id })).status, 404);

    // A varredura de cada minuto manda aos poucos (1 por minuto sem limite do SMTP).
    const bulkStatus = async () => data(await as(dp.cookie, 'query', 'linkBulkStatus', { formId: form.id }));
    const deadline = performance.now() + 150_000;
    let status = await bulkStatus();

    while (status.sent < 1 && performance.now() < deadline) {
      await sleep(3000);
      status = await bulkStatus();
    }

    assert.ok(status.sent >= 1, `o primeiro e-mail do lote não saiu: ${JSON.stringify(status)}`);

    if (plan.count === 1) {
      await waitNewMail(donoJzEmail, seenDono, { what: 'o link do "Avisar quem falta"', timeoutMs: 30_000 });

      for (let i = 0; i < 15 && status.running; i += 1) {
        await sleep(2000);
        status = await bulkStatus();
      }

      assert.equal(status.running, false, JSON.stringify(status));
    }
  } finally {
    for (const person of [ACEITE_JZ, DONO_JZ, DONO_PE, CADASTRO_JZ]) {
      setSolidesEmail(person, null);
    }
  }
});

sessionTest(
  'v.64: limite de quem manda no "Reenviar o link"; quem acompanha não vê os números do lote alheio',
  async () => {
    const { dp, dpTeamId } = await trackingSetup();
    const res = await as(fx.a.cookie, 'mutation', 'save', {
      definition: {
        kind: 'FORM',
        title: `Lote do dono ${RUN}`,
        intro: '',
        questions: [{ id: 'q1', label: 'Comentário', type: 'SHORT_TEXT', required: false }],
        audience: { mode: 'ALL' },
        closesAt: null,
      },
      trackingTeamIds: [dpTeamId],
    });

    assert.equal(res.status, 200, res.text);

    const form = data(res);
    const senderKey = `form-link-sender:${dp.id}`;

    setSolidesEmail(ACEITE_JZ, `forms-v64-aceite-${RUN}@pessoal.test`);
    setSolidesEmail(DONO_JZ, `forms-v64-donojz-${RUN}@pessoal.test`);
    setSolidesEmail(DONO_PE, `forms-v64-donope-${RUN}@pessoal.test`);

    try {
      // 30 links na última hora de quem acompanha: o 31º é recusado, com a mensagem, e nada sai.
      db(
        `insert into "RateLimit" (key, action, bucket) select '${senderKey}', 'revalle.form-link-sender', now() - (g || ' seconds')::interval from generate_series(1, 30) g`,
      );

      const missing = data(await as(dp.cookie, 'query', 'missing', { formId: form.id }));
      const aceite = missing.rows.find((item) => item.name === ACEITE_JZ.name);
      const limited = await as(dp.cookie, 'mutation', 'linkSend', { formId: form.id, ref: aceite.ref });

      assert.equal(limited.status, 429, limited.text);
      assert.ok(limited.text.includes('30 links'), limited.text);
      assert.equal(db(`select count(*) from "RevalleFormLinkNotice" where "formId" = '${form.id}'`), '0');

      db(`delete from "RateLimit" where key = '${senderKey}'`);

      // O dono começa o lote de todas as revendas: quem acompanha só sabe que há um aviso andando.
      const started = await as(fx.a.cookie, 'mutation', 'linkBulkStart', { formId: form.id });

      assert.equal(started.status, 200, started.text);
      assert.ok(data(started).total >= 2, JSON.stringify(data(started))); // Juazeiro e Petrolina

      const asTracker = data(await as(dp.cookie, 'query', 'linkBulkStatus', { formId: form.id }));

      assert.equal(asTracker.running, true);
      assert.equal(asTracker.othersRun, true);
      assert.equal(asTracker.total, 0);
      assert.equal(asTracker.sent + asTracker.queued + asTracker.skippedNoEmail + asTracker.skippedRecent, 0);
      assert.equal(asTracker.startedAt, null);

      const asOwner = data(await as(fx.a.cookie, 'query', 'linkBulkStatus', { formId: form.id }));

      assert.equal(asOwner.othersRun, false);
      assert.equal(asOwner.total, data(started).total);
      assert.equal(data(await as(dp.cookie, 'query', 'linkBulkPlan', { formId: form.id })).running, true);
      assert.equal((await as(dp.cookie, 'mutation', 'linkBulkStart', { formId: form.id })).status, 409);
    } finally {
      db(`delete from "RateLimit" where key = '${senderKey}'`);
      db(
        `update "RevalleFormLinkNotice" set status = 'SKIPPED', reason = 'TEST' where "formId" = '${form.id}' and status = 'QUEUED'`,
      );
      db(`update "RevalleFormLinkRun" set "activeFormId" = null, "finishedAt" = now() where "formId" = '${form.id}'`);

      for (const person of [ACEITE_JZ, DONO_JZ, DONO_PE]) {
        setSolidesEmail(person, null);
      }
    }
  },
);

sessionTest(
  'v.63: no navegador, o campo do construtor e a página de quem acompanha (computador e 390 px)',
  async (t) => {
    if (!hasPlaywrightImage()) {
      t.skip('sem a imagem do Playwright no Docker');

      return;
    }

    const { form, dp } = await trackingSetup();
    const shotDir = process.env.REVSIGN_V63_SHOTS;
    const result = await runBrowserScript({
      script: 'forms-tracking-ui.browser.mjs',
      payload: { baseUrl: BASE_URL, ownerCookie: fx.a.cookie, trackerCookie: dp.cookie, formId: form.id },
      shotDir,
    });

    console.log(result.stdout);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr.slice(-2000)}`);
  },
);
