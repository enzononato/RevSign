// v.22: contrato para colaboradores pela página própria (spec 2026-11-23-contrato-colaboradores-pagina-design.md). Roda
// contra a stack local.
//   - só admin: 403 em todas as rotas `revalle.collaboratorContract.page.*` para a conta comum;
//   - o admin cria o contrato pela API da página (rascunho → enviar); o representante recebe o convite com o remetente
//     fixo ("Revalle enviou "{título}" para você assinar") e a resposta para o admin; o documento fica no time
//     "Contratos para colaboradores" do admin;
//   - o representante assina e os documentos entram na fila sozinhos, uma vez só (o job de criação rodado de novo não
//     cria nada); a lista sai do banco;
//   - pausado, a varredura não envia; retomado, envia um convite por colaborador;
//   - "Reenviar" respeita 10 minutos (429 RESEND_TOO_SOON);
//   - a colaboradora assina sem conta com o CPF da lista; outro CPF da base é recusado com o erro comum e conta tentativa;
//   - o certificado traz "Assinado pela empresa"; a planilha da situação traz o CPF mascarado;
//   - o representante recusa: o contrato fica "Recusado pelo representante" e nada entra na fila;
//   - v.35: a linha mostra enviado em, abriu em, assinou em e os reenvios; "Ver histórico" traz os eventos na ordem, só
//     metadados (sem código, valor de campo, CPF inteiro, data de nascimento nem token); a pessoa de outro contrato é
//     recusada; a planilha tem as colunas novas e neutraliza fórmula;
//   - v.36: o rascunho guarda e devolve o quadro "Nome do colaborador" (e o tira); quadro numa página que o PDF não tem é
//     recusado; com o quadro, o PDF de cada colaborador traz o nome do RH dele em maiúsculas (e não o de outro), o do
//     representante não traz nenhum; sem o quadro, o PDF continua como antes; cada palavra do nome fica dentro do
//     quadro (pdftotext -bbox) e o nome impresso embaixo some da página renderizada (retângulo branco); o PDF à parte
//     de cada pessoa não sobra no banco.
//   - v.37: contrato em Word: só admin sobe o Word (403); arquivo que não é Word é recusado; os campos aparecem; o Word
//     de um rascunho não vale com outro PDF; a conferência junta as planilhas de dados pelo CPF e marca "Falta RG"; o
//     exemplo do pior caso acusa a linha de assinatura empurrada (MOVED) e passa com textos curtos; no envio, a linha sem
//     RG fica de fora; cada colaborador recebe o PDF com os dados dele no texto (CPF formatado, RG, endereço, o nome do
//     RH) e a assinatura do representante copiada no quadro azul; o do representante é o modelo com os campos; a página
//     de assinatura diz "Documento enviado por" o representante (não o admin).
//   - v.42: Word com {{EMPRESA}}, {{CNPJ EMPRESA}}, {{ENDEREÇO EMPRESA}} e {{CIDADE EMPRESA}}: cada colaborador recebe os
//     dados da revenda dele no RH: pela unidade do RevSign ligada ao código do RH (uma unidade de teste "... Petrolina"
//     ligada a "RV-TE"), pelo código ("RV-AL") ou pelo nome (Maria, Juazeiro; Fernando, Serrinha); a unidade do RH sem
//     revenda ("RV-TS") dá "Revenda do RH sem dados da empresa"; uma coluna EMPRESA das planilhas (ou do navegador) é
//     ignorada; o exemplo do pior caso usa a empresa e o endereço mais longos da conferência.
//
// Sessões: REVSIGN_USER_* (admin@hml.local, conta comum) e REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs.
// Pessoas fictícias de revalle/colaboradores/dev-seed.sql. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

import { strToU8, zipSync } from 'fflate';

import { sessionFor } from './account-helpers.mjs';
import {
  APP_CONTAINER,
  BASE_URL,
  completeWithCode,
  completeWithSentCode,
  db,
  ensureStandardTeams,
  fetchIdempotent,
  mailById,
  mailsTo,
  poppler,
  requestEmailCode,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpc,
  trpcAs,
  waitNewMail,
} from './helpers.mjs';

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Representante (Beatriz), colaboradoras (Maria e Fernando) e João (outro CPF da base, para a recusa no portão). Todos
// ativos e sem e-mail na base do RH.
const BEATRIZ = { cpf: '68340192787', birthDate: '09/09/1988' };
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };
const FERNANDO = { cpf: '93457210888', birthDate: '31/12/1999' };
const JOAO = { cpf: '52871936455', birthDate: '20/11/1985' };
const CPFS = [BEATRIZ, MARIA, FERNANDO, JOAO].map(({ cpf }) => `'${cpf}'`).join(',');
// CPF válido que não está na base: a linha não entra.
const NOT_IN_BASE_CPF = '529.982.247-25';

const repEmail = `contrato-pag-rep-${RUN}@revalle.com.br`;
const rep2Email = `contrato-pag-rep2-${RUN}@revalle.com.br`;
const colabA = `contrato-pag-a-${RUN}@revalle.com.br`;
const colabB = `contrato-pag-b-${RUN}@revalle.com.br`;
const colabOut = `contrato-pag-fora-${RUN}@revalle.com.br`;
const title = `[TESTE] contrato página ${RUN}`;
const rejectedTitle = `[TESTE] contrato recusado ${RUN}`;
// v.36: contrato com o quadro "Nome do colaborador".
const rep3Email = `contrato-pag-rep3-${RUN}@revalle.com.br`;
const colabNameA = `contrato-pag-nome-a-${RUN}@revalle.com.br`;
const colabNameB = `contrato-pag-nome-b-${RUN}@revalle.com.br`;
const nameTitle = `[TESTE] contrato com nome ${RUN}`;
const nameDraftTitle = `[TESTE] rascunho com nome ${RUN}`;
// Nomes do RH (dev-seed.sql) em maiúsculas, como vão no PDF.
const rep4Email = `contrato-pag-rep4-${RUN}@revalle.com.br`;
const colabWordA = `contrato-pag-word-a-${RUN}@revalle.com.br`;
const colabWordB = `contrato-pag-word-b-${RUN}@revalle.com.br`;
const wordTitle = `[TESTE] contrato em Word ${RUN}`;
// v.42: Word com os dados da empresa pela revenda do RH.
const rep5Email = `contrato-pag-rep5-${RUN}@revalle.com.br`;
const colabCompanyA = `contrato-pag-empresa-a-${RUN}@revalle.com.br`;
const colabCompanyB = `contrato-pag-empresa-b-${RUN}@revalle.com.br`;
const colabCompanyOut = `contrato-pag-empresa-fora-${RUN}@revalle.com.br`;
const colabCompanyUnit = `contrato-pag-empresa-unidade-${RUN}@revalle.com.br`;
const colabCompanyCode = `contrato-pag-empresa-codigo-${RUN}@revalle.com.br`;
const companyTitle = `[TESTE] contrato com a empresa ${RUN}`;
// Pessoa 15 do dev-seed.sql (bloco unidade-codigo-rh): ativa, unidade "RV-TS", que não é de nenhuma revenda da tabela.
// Só entra na conferência (nada é gravado para ela).
const CODIGO_RH = { cpf: '43000000186' };
// Pessoas 19 e 20 do dev-seed.sql (bloco contrato-empresa), com a unidade em código como na base real do RH: "RV-TE",
// que só a unidade de teste ligada a ele leva a uma revenda, e "RV-AL", o código de Alagoinhas (sem unidade ligada).
const EMPRESA_UNIDADE = { cpf: '44000000101' };
const EMPRESA_CODIGO = { cpf: '44000000284' };
const COMPANY_TEST_HR_CODE = 'RV-TE';

const MARIA_PDF_NAME = 'MARIA TESTE DA SILVA';
const FERNANDO_PDF_NAME = 'FERNANDO ENSAIO BARBOSA';

const REP_RECT = { page: 1, positionX: 10, positionY: 70, width: 30, height: 8 };
const COLAB_RECT = { page: 1, positionX: 55, positionY: 70, width: 30, height: 8 };
// Cobre a terceira linha do PDF de teste (o "nome impresso").
const NAME_RECT = { page: 1, positionX: 5, positionY: 7.6, width: 60, height: 2.5 };

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const data = (res) => res.body?.result?.data?.json;
const envelopeStatus = (envelopeId) => db(`select status from "Envelope" where id = '${envelopeId}'`);
const contractStatus = (contractId) =>
  db(`select status from "RevalleCollaboratorContract" where id = '${contractId}'`);
const queueCount = (contractId, status) =>
  Number(
    db(
      `select count(*) from "RevalleBulkSendQueue" where "contractId" = '${contractId}'${status ? ` and status = '${status}'` : ''}`,
    ),
  );

const page = (kind, procedure, input, cookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);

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

// O PDF guardado no banco (NEXT_PUBLIC_UPLOAD_TRANSPORT=database) pode passar do buffer padrão de `db`.
const pdfOfItem = (envelopeId, dir, name) => {
  const base64 = execFileSync(
    'docker',
    [
      'exec',
      'revsign-hml-database-1',
      'psql',
      '-U',
      'documenso',
      '-d',
      'documenso',
      '-At',
      '-c',
      `select d.data from "DocumentData" d join "EnvelopeItem" i on i."documentDataId" = d.id where i."envelopeId" = '${envelopeId}' order by i."order" limit 1`,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  ).trim();

  writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'));
};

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

const build = (contractId) =>
  runJobLikeTheApp({
    jobId: 'internal.revalle-collaborator-contract-build',
    name: 'Revalle Collaborator Contract Build',
    version: '1.0.0',
    payload: { contractId },
  });

const gate = async (procedure, input, headers = {}) => {
  const res = await trpc(`revalle.gate.${procedure}`, input, headers);

  return { ...res, state: res.body?.result?.data?.json };
};

// O PDF do assistente, pelo mesmo upload da tela (`/api/files/upload-pdf`).
const uploadPdf = async (cookie, lines, options) => {
  const form = new FormData();

  form.append('file', new File([textPdfBuffer(lines, options)], 'contrato.pdf', { type: 'application/pdf' }));

  const res = await fetch(`${BASE_URL}/api/files/upload-pdf`, {
    method: 'POST',
    headers: { Origin: new URL(BASE_URL).origin, Cookie: cookie },
    body: form,
  });

  assert.equal(res.status, 200, `upload: HTTP ${res.status}`);

  return (await res.json()).id;
};

// O representante passa o portão (termo, CPF e data, confirmação) com a sessão da conta dele.
const passGateAsRepresentative = async (token, cookie) => {
  await gate('acceptTerm', { token, termVersion: '1' }, cookie);
  assert.equal((await gate('verifyIdentity', { token, ...BEATRIZ }, cookie)).state?.status, 'IDENTITY_CONFIRM');
  assert.equal((await gate('confirmIdentity', { token, isMe: true }, cookie)).state?.status, 'PASSED');
};

const recipientOf = (envelopeId) => {
  const [id, token] = db(`select id || '|' || token from "Recipient" where "envelopeId" = '${envelopeId}'`).split('|');

  return { id: Number(id), token };
};

const documentIdOf = (envelopeId) =>
  Number(db(`select "secondaryId" from "Envelope" where id = '${envelopeId}'`).replace(/\D/g, ''));

const queueRowOf = (contractId, email) => {
  const [queueId, envelopeId] = db(
    `select id || '|' || "envelopeId" from "RevalleBulkSendQueue" where "contractId" = '${contractId}' and email = '${email}'`,
  ).split('|');

  return { queueId, envelopeId };
};

const replyToOf = (mail) => (mail.ReplyTo ?? []).map((address) => address.Address.toLowerCase());

const invitesTo = async (email, matchTitle) => {
  const invites = [];

  for (const message of await mailsTo(email)) {
    const mail = await mailById(message.ID);

    if ((mail.Subject ?? '').includes(`"${matchTitle}"`)) {
      invites.push(mail);
    }
  }

  return invites;
};

const fx = {};

const cleanupLinks = () => {
  db(`delete from "RevalleEmailLink" where cpf in (${CPFS})`);
  db(`delete from "RevalleEmailLink" where email like 'contrato-pag-%-${RUN}@revalle.com.br'`);
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!fx.adminCookie) {
      t.skip('credenciais de sessão não informadas (REVSIGN_USER_*, REVSIGN_ADMIN_*)');

      return;
    }

    await fn(t);
  });

const needs = (key) => assert.ok(fx[key], `depende do caso anterior (${key})`);

before(async () => {
  cleanupLinks();

  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  fx.userCookie = await signIn(user.email, user.password);
  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  fx.dir = mkdtempSync(path.join(tmpdir(), 'contrato-pagina-'));
});

beforeEach(() => {
  db('delete from "RateLimit"');
});

after(() => {
  cleanupLinks();

  // A fila deste teste não sai mais em outras varreduras (ex.: do cron da stack).
  for (const contractId of [
    fx.contractId,
    fx.rejectedContractId,
    fx.nameContractId,
    fx.wordContractId,
    fx.companyContractId,
  ].filter(Boolean)) {
    db(`update "RevalleCollaboratorContract" set paused = true where id = '${contractId}'`);
  }

  if (fx.companyUnitId) {
    deleteTestUnit(fx.companyUnitId);
  }
});

const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

/** v.42: a unidade de teste sai inteira; se não puder sair, pelo menos o código do RH fica livre para a próxima vez. */
const deleteTestUnit = (organisationId) => {
  try {
    const [settingsId, claimId, portalId] = db(
      `select "organisationGlobalSettingsId" || '|' || "organisationClaimId" || '|' || "organisationAuthenticationPortalId"
       from "Organisation" where id = ${sqlText(organisationId)}`,
    ).split('|');

    db(`delete from "Organisation" where id = ${sqlText(organisationId)}`);

    if (settingsId) {
      db(`delete from "OrganisationGlobalSettings" where id = ${sqlText(settingsId)}`);
      db(`delete from "OrganisationClaim" where id = ${sqlText(claimId)}`);
      db(`delete from "OrganisationAuthenticationPortal" where id = ${sqlText(portalId)}`);
    }
  } catch {
    db(
      `update "RevalleUnit" set "hrUnitName" = 'TESTE EMPRESA ANTIGO ' || "organisationId" where "organisationId" = ${sqlText(organisationId)}`,
    );
  }
};

/** v.42: roda um bloco do dev-seed.sql na base do RH de teste (os blocos são idempotentes). */
const runHrSeedBlock = (name) => {
  const seed = readFileSync('revalle/colaboradores/dev-seed.sql', 'utf8');
  const block = seed.match(new RegExp(`-- ${name}:inicio\\n([\\s\\S]*?)-- ${name}:fim`))?.[1];

  assert.ok(block, `bloco ${name} ausente do dev-seed.sql`);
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
    { encoding: 'utf8', input: block },
  );
};

sessionTest('não admin: 403 em todas as rotas da página', async () => {
  const id = 'contrato-inexistente';
  const calls = [
    ['query', 'list', {}],
    ['query', 'get', { contractId: id }],
    ['query', 'rows', { contractId: id }],
    ['query', 'history', { contractId: id, queueId: 'x' }],
    ['mutation', 'saveDraft', { data: { title: 'x' } }],
    [
      'mutation',
      'create',
      {
        title: 'x',
        documentDataId: 'x',
        representativeEmail: repEmail,
        representativeRect: REP_RECT,
        collaboratorRect: COLAB_RECT,
        rows: [{ name: 'A', email: colabA, cpf: MARIA.cpf }],
      },
    ],
    ['mutation', 'resend', { contractId: id, queueId: 'x' }],
    ['mutation', 'resendRepresentative', { contractId: id }],
    ['mutation', 'setPaused', { contractId: id, paused: true }],
    ['mutation', 'exportCsv', { contractId: id }],
    ['mutation', 'setTrackingTeams', { contractId: id, standardTeamIds: [] }],
    ['mutation', 'previewRows', { text: `Maria;${colabA};${MARIA.cpf}` }],
    ['mutation', 'uploadWordModel', { fileName: 'x.docx', docxBase64: 'eA==' }],
    [
      'mutation',
      'previewWordDocument',
      { contractId: id, values: {}, representativeRect: REP_RECT, collaboratorRect: COLAB_RECT },
    ],
  ];

  for (const [kind, procedure, input] of calls) {
    const res = await page(kind, procedure, input, fx.userCookie);

    assert.equal(res.status, 403, `${procedure}: HTTP ${res.status} ${res.text}`);
  }

  assert.equal(
    db(`select count(*) from "RevalleCollaboratorContract" where title = 'x' and "createdById" <> ${fx.adminId}`),
    '0',
  );
});

sessionTest('admin cria o contrato e o representante recebe o convite com o remetente fixo', async () => {
  const documentDataId = await uploadPdf(fx.adminCookie, ['Contrato de teste da página', RUN]);

  // O assistente grava o rascunho; enviar usa o mesmo contrato.
  const draft = await page('mutation', 'saveDraft', { data: { title, representativeRect: REP_RECT } }, fx.adminCookie);

  assert.equal(draft.status, 200, draft.text);
  fx.contractId = data(draft).contractId;
  assert.equal(contractStatus(fx.contractId), 'DRAFT');

  // Rascunho de outra pessoa: quem envia vira o dono (time, modelo e resposta ao convite são de quem enviou).
  db(
    `update "RevalleCollaboratorContract" set "createdById" = (select id from "User" where email = '${user.email}') where id = '${fx.contractId}'`,
  );

  const seenRep = new Set((await mailsTo(repEmail)).map((message) => message.ID));
  const input = {
    contractId: fx.contractId,
    title,
    documentDataId,
    representativeEmail: repEmail,
    representativeRect: REP_RECT,
    collaboratorRect: COLAB_RECT,
    rows: [
      { name: 'Maria digitada', email: colabA, cpf: '390.533.447-05' },
      { name: 'Fernando', email: colabB.toUpperCase(), cpf: FERNANDO.cpf },
      { name: 'Fora da base', email: colabOut, cpf: NOT_IN_BASE_CPF },
      { name: 'Maria de novo', email: `contrato-pag-dup-${RUN}@revalle.com.br`, cpf: MARIA.cpf },
    ],
  };

  const res = await page('mutation', 'create', input, fx.adminCookie);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), { contractId: fx.contractId });

  // O segundo clique não envia de novo.
  const again = await page('mutation', 'create', input, fx.adminCookie);

  assert.equal(again.status, 409, again.text);

  const [status, repEnvelopeId, teamUrl, senderName] = db(
    `select c.status || '|' || c."representativeEnvelopeId" || '|' || t.url || '|' || c."senderName" from "RevalleCollaboratorContract" c join "Team" t on t.id = c."teamId" where c.id = '${fx.contractId}'`,
  ).split('|');

  assert.equal(status, 'AWAITING_REPRESENTATIVE');
  assert.equal(teamUrl, `contratos-colab-${fx.adminId}`);
  assert.equal(
    db(`select "createdById" from "RevalleCollaboratorContract" where id = '${fx.contractId}'`),
    String(fx.adminId),
  );
  assert.equal(senderName, 'Revalle');
  assert.equal(envelopeStatus(repEnvelopeId), 'PENDING');
  fx.repEnvelopeId = repEnvelopeId;

  // Só as 2 linhas prontas ficam guardadas (fora da base e repetida não entram); nada na fila ainda.
  assert.equal(
    db(
      `select string_agg(r->>'email', ',' order by r->>'email') from "RevalleBulkSendUpload" u, jsonb_array_elements(u.rows) r where u."contractId" = '${fx.contractId}'`,
    ),
    [colabA, colabB].sort().join(','),
  );
  assert.equal(queueCount(fx.contractId), 0);

  const invite = await waitNewMail(repEmail, seenRep, {
    matches: (mail) => (mail.Subject ?? '').includes(title),
    what: 'convite do representante',
  });

  assert.ok(invite.Subject.startsWith('Revalle enviou "'), invite.Subject);
  assert.deepEqual(replyToOf(invite), [admin.email.toLowerCase()]);

  // O time do contrato não aparece para a conta comum (nem é dela).
  const session = await trpcAs(fx.userCookie, 'query', 'organisation.internal.getOrganisationSession', undefined);

  assert.ok(!JSON.stringify(data(session) ?? []).includes('contratos-colab-'), 'o time do contrato apareceu');
});

sessionTest('conclusão do representante cria os documentos uma vez só', async () => {
  needs('repEnvelopeId');

  const rep = recipientOf(fx.repEnvelopeId);
  const cookie = { Cookie: await sessionFor(repEmail) };
  const fieldId = Number(db(`select id from "Field" where "recipientId" = ${rep.id} and type = 'SIGNATURE'`));

  await passGateAsRepresentative(rep.token, cookie);

  // Sem o vínculo, a selagem não agenda a criação: o contrato fica "Aguardando representante" com o documento
  // concluído, para as duas criações abaixo correrem juntas desde o começo.
  db(`update "RevalleCollaboratorContract" set "representativeEnvelopeId" = null where id = '${fx.contractId}'`);

  const signed = await trpc(
    'envelope.field.sign',
    { token: rep.token, fieldId, fieldValue: { type: 'SIGNATURE', value: 'Representante' } },
    cookie,
  );

  assert.equal(signed.status, 200, signed.text);

  const done = await completeWithCode({
    token: rep.token,
    documentId: documentIdOf(fx.repEnvelopeId),
    email: repEmail,
    headers: cookie,
  });

  assert.ok(done.ok, done.text);
  await waitFor(() => envelopeStatus(fx.repEnvelopeId) === 'COMPLETED', 'a selagem do documento do representante');
  await sleep(2000);
  assert.equal(contractStatus(fx.contractId), 'AWAITING_REPRESENTATIVE');
  db(
    `update "RevalleCollaboratorContract" set "representativeEnvelopeId" = '${fx.repEnvelopeId}' where id = '${fx.contractId}'`,
  );

  // Duas criações ao mesmo tempo e mais uma depois (o mesmo evento repetido): N documentos, nenhum a mais.
  assert.deepEqual(await Promise.all([build(fx.contractId), build(fx.contractId)]), ['COMPLETED', 'COMPLETED']);
  await waitFor(
    () =>
      queueCount(fx.contractId) === 2 &&
      db(
        `select count(*) from "RevalleBulkSendUpload" where "contractId" = '${fx.contractId}' and "completedAt" is null`,
      ) === '0',
    'a criação dos documentos dos colaboradores',
  );
  assert.equal(await build(fx.contractId), 'COMPLETED');

  fx.repCode = db(`select "verificationCode" from "RevalleSignatureProof" where "recipientId" = ${rep.id}`);
  fx.repName = db(`select employee->>'nome' from "RevalleSignatureProof" where "recipientId" = ${rep.id}`);

  assert.equal(queueCount(fx.contractId), 2);
  assert.equal(queueCount(fx.contractId, 'QUEUED'), 2);
  assert.equal(contractStatus(fx.contractId), 'SENDING');
  assert.equal(
    db(`select count(*) from "Envelope" where type = 'TEMPLATE' and title = '${title}' and "teamId" is not null`),
    '1',
  );

  for (const email of [colabA, colabB]) {
    assert.equal(
      db(
        `select count(*) from "Envelope" e join "Recipient" r on r."envelopeId" = e.id where e.type = 'DOCUMENT' and e.title = '${title}' and r.email = '${email}'`,
      ),
      '1',
      `${email}: documentos`,
    );
  }

  // A fila guarda o CPF da lista e o nome do RH; a lista sai do banco.
  assert.equal(
    db(
      `select (cpf = '${MARIA.cpf}')::text || '|' || name from "RevalleBulkSendQueue" where "contractId" = '${fx.contractId}' and email = '${colabA}'`,
    ),
    'true|Maria Teste da Silva',
  );
  assert.equal(
    db(
      `select count(*) from "RevalleBulkSendUpload" where "contractId" = '${fx.contractId}' and jsonb_array_length(rows) > 0`,
    ),
    '0',
  );

  // Os documentos estão no time do contrato, com a assinatura no quadro verde.
  const { envelopeId } = queueRowOf(fx.contractId, colabA);

  assert.equal(
    db(
      `select t.url || '|' || f.page || '|' || round(f."positionX"::numeric) from "Envelope" e join "Team" t on t.id = e."teamId" join "Field" f on f."envelopeId" = e.id where e.id = '${envelopeId}' and f.type = 'SIGNATURE'`,
    ),
    `contratos-colab-${fx.adminId}|1|55`,
  );
});

sessionTest('o modelo do contrato não aceita a planilha da v.21 (sem o CPF da lista)', async () => {
  needs('repCode');

  const [templateEnvelopeId, secondaryId, teamId] = db(
    `select e.id || '|' || e."secondaryId" || '|' || e."teamId" from "RevalleCollaboratorContract" c join "Envelope" e on e.id = c."templateEnvelopeId" where c.id = '${fx.contractId}'`,
  ).split('|');

  assert.ok(templateEnvelopeId, 'o contrato não tem modelo');

  const res = await trpcAs(
    fx.adminCookie,
    'mutation',
    'template.uploadBulkSend',
    {
      templateId: Number(secondaryId.replace(/\D/g, '')),
      teamId: Number(teamId),
      csv: `recipient_1_email,recipient_1_name\ncontrato-pag-v21-${RUN}@revalle.com.br,X\n`,
      sendImmediately: false,
    },
    { 'x-team-id': teamId },
  );

  assert.equal(res.status, 403, res.text);
  assert.equal(queueCount(fx.contractId), 2);
});

sessionTest('pausar e retomar', async () => {
  needs('repCode');

  const paused = await page('mutation', 'setPaused', { contractId: fx.contractId, paused: true }, fx.adminCookie);

  assert.equal(paused.status, 200, paused.text);
  assert.equal(await sweep(), 'COMPLETED');
  assert.equal(queueCount(fx.contractId, 'QUEUED'), 2);
  assert.equal(
    data(await page('query', 'get', { contractId: fx.contractId }, fx.adminCookie)).contract.status,
    'PAUSED',
  );

  const resumed = await page('mutation', 'setPaused', { contractId: fx.contractId, paused: false }, fx.adminCookie);

  assert.equal(resumed.status, 200, resumed.text);
  assert.equal(
    data(await page('query', 'get', { contractId: fx.contractId }, fx.adminCookie)).contract.status,
    'SENDING',
  );
});

sessionTest('varredura envia um convite por colaborador', async () => {
  needs('repCode');

  // Outras filas abertas na stack (de rodadas anteriores) podem vir antes: a varredura roda até a nossa sair.
  for (let i = 0; i < 10 && queueCount(fx.contractId, 'QUEUED') > 0; i += 1) {
    assert.equal(await sweep(), 'COMPLETED');
  }

  assert.equal(queueCount(fx.contractId, 'SENT'), 2);

  for (const email of [colabA, colabB]) {
    await waitNewMail(email, new Set(), {
      matches: (mail) => (mail.Subject ?? '').includes(title),
      what: `convite para ${email}`,
    });

    const invites = await invitesTo(email, title);

    assert.equal(invites.length, 1, `${email}: ${invites.length} convites`);
    assert.ok(invites[0].Subject.startsWith('Revalle enviou "'), invites[0].Subject);
    assert.deepEqual(replyToOf(invites[0]), [admin.email.toLowerCase()]);
  }

  const rows = data(
    await page('query', 'rows', { contractId: fx.contractId, filter: 'SENT', search: 'maria' }, fx.adminCookie),
  );

  assert.equal(rows.total, 1);
  assert.equal(rows.rows[0].email, colabA);
  assert.equal(rows.rows[0].cpfMasked, '***.533.447-**');
});

// v.72: a base antiga só tem o setor (o departamento por inteiro vem do Sólides, em solides.test.mjs).
sessionTest('v.72: centro de custo na lista, nas opções e no filtro', async () => {
  needs('repCode');

  const rowsWith = async (input) => {
    const res = await page('query', 'rows', { contractId: fx.contractId, ...input }, fx.adminCookie);

    assert.equal(res.status, 200, res.text);

    return data(res);
  };

  const all = await rowsWith({});

  assert.equal(all.rows.find((row) => row.email === colabA).costCenter, 'Administrativo');
  assert.equal(all.rows.find((row) => row.email === colabB).costCenter, 'Comercial');
  assert.deepEqual(all.costCenters, {
    options: [
      { name: 'Administrativo', people: 1 },
      { name: 'Comercial', people: 1 },
    ],
    without: 0,
  });
  assert.equal(all.statusCounts, null);

  const commercial = await rowsWith({ costCenter: 'Comercial' });

  assert.deepEqual(
    commercial.rows.map((row) => row.email),
    [colabB],
  );
  assert.equal(commercial.total, 1);
  // As contagens dos botões são só do centro; as opções continuam as do contrato inteiro.
  assert.equal(
    Object.values(commercial.statusCounts).reduce((sum, count) => sum + count, 0),
    1,
  );
  assert.equal(commercial.costCenters.options.length, 2);

  // Junto com a busca e com a situação.
  assert.equal((await rowsWith({ costCenter: 'Comercial', search: 'maria' })).total, 0);
  assert.equal((await rowsWith({ costCenter: 'Comercial', filter: 'SIGNED' })).total, 0);
  assert.equal((await rowsWith({ costCenter: 'Não existe' })).total, 0);

  // "Sem centro de custo": quem está sem CPF na fila ou não está na base.
  assert.equal((await rowsWith({ costCenter: null })).total, 0);

  const { queueId } = queueRowOf(fx.contractId, colabB);

  db(`update "RevalleBulkSendQueue" set cpf = null where id = '${queueId}'`);

  try {
    const without = await rowsWith({ costCenter: null });

    assert.deepEqual(
      without.rows.map((row) => [row.email, row.costCenter]),
      [[colabB, null]],
    );
    assert.equal(without.costCenters.without, 1);
  } finally {
    db(`update "RevalleBulkSendQueue" set cpf = '${FERNANDO.cpf}' where id = '${queueId}'`);
  }
});

sessionTest('reenviar respeita 10 minutos', async () => {
  needs('repCode');

  const { queueId } = queueRowOf(fx.contractId, colabB);
  const seen = new Set((await mailsTo(colabB)).map((message) => message.ID));
  const resend = () => page('mutation', 'resend', { contractId: fx.contractId, queueId }, fx.adminCookie);

  const first = await resend();

  assert.equal(first.status, 200, first.text);
  await waitNewMail(colabB, seen, {
    matches: (mail) => (mail.Subject ?? '').includes(`Revalle enviou "${title}"`),
    what: 'o reenvio',
  });

  const tooSoon = await resend();

  assert.equal(tooSoon.status, 429, tooSoon.text);
  assert.ok(tooSoon.text.includes('RESEND_TOO_SOON'), tooSoon.text);

  // Passados 10 minutos, pode de novo.
  db(`update "RevalleBulkSendQueue" set "resentAt" = now() - interval '11 minutes' where id = '${queueId}'`);
  assert.equal((await resend()).status, 200);

  // v.35: a coluna "Reenvios" conta os dois (o primeiro convite não entra); ele não abriu o link.
  const row = data(
    await page('query', 'rows', { contractId: fx.contractId, search: colabB }, fx.adminCookie),
  ).rows.find((item) => item.queueId === queueId);

  assert.equal(row.resendCount, 2);
  assert.ok(row.sentAt, 'sem "Enviado em"');
  assert.equal(row.openedAt, null);
  assert.equal(row.signedAt, null);
});

sessionTest('colaborador assina com o CPF da lista; outro CPF da base é recusado', async () => {
  needs('repCode');

  const { envelopeId } = queueRowOf(fx.contractId, colabA);
  const colab = recipientOf(envelopeId);

  // Sem conta: a página de assinatura abre sem sessão.
  const signPage = await fetchIdempotent(`${BASE_URL}/sign/${colab.token}`, { redirect: 'manual' }, async (res) => ({
    status: res.status,
  }));

  assert.equal(signPage.status, 200);

  // v.35: depois de abrir o link, um "Reenviar" (conta 1 reenvio no histórico e na tabela).
  const { queueId } = queueRowOf(fx.contractId, colabA);
  const resent = await page('mutation', 'resend', { contractId: fx.contractId, queueId }, fx.adminCookie);

  assert.equal(resent.status, 200, resent.text);

  const accepted = await gate('acceptTerm', { token: colab.token, termVersion: '1' });

  assert.equal(accepted.state?.status, 'IDENTITY_REQUIRED', accepted.text);

  const attemptsLeft = accepted.state.attemptsLeft;

  // João existe na base, com CPF e data certos, mas não é o CPF da lista: o erro comum, e a tentativa conta.
  const other = await gate('verifyIdentity', { token: colab.token, ...JOAO });

  assert.equal(other.state?.status, 'IDENTITY_REQUIRED', other.text);
  assert.equal(other.state?.attemptsLeft, attemptsLeft - 1);
  assert.ok(!other.text.includes('João'), 'o portão revelou dado de outra pessoa');

  assert.equal((await gate('verifyIdentity', { token: colab.token, ...MARIA })).state?.status, 'IDENTITY_CONFIRM');
  assert.equal((await gate('confirmIdentity', { token: colab.token, isMe: true })).state?.status, 'PASSED');

  // Nenhum vínculo e-mail ↔ CPF nasce do contrato.
  assert.equal(db(`select count(*) from "RevalleEmailLink" where email = '${colabA}'`), '0');

  const fieldId = Number(db(`select id from "Field" where "recipientId" = ${colab.id} and type = 'SIGNATURE'`));
  // O valor do campo é único desta rodada: o histórico não pode trazê-lo.
  const fieldValue = `assinatura-${RUN}`;
  const signed = await trpc('envelope.field.sign', {
    token: colab.token,
    fieldId,
    fieldValue: { type: 'SIGNATURE', value: fieldValue },
  });

  assert.equal(signed.status, 200, signed.text);

  // O código separado da conclusão: o histórico também não pode trazê-lo.
  const { requested, code } = await requestEmailCode({ token: colab.token, email: colabA });

  assert.ok(requested.ok, requested.text);

  const done = await completeWithSentCode({ token: colab.token, documentId: documentIdOf(envelopeId), code });

  assert.ok(done.ok, done.text);
  await waitFor(() => envelopeStatus(envelopeId) === 'COMPLETED', 'a selagem do documento da colaboradora');

  fx.docA = envelopeId;
  fx.queueA = queueId;

  // v.35: a linha mostra as datas (enviado, abriu, assinou) e 1 reenvio.
  const row = data(
    await page('query', 'rows', { contractId: fx.contractId, search: colabA }, fx.adminCookie),
  ).rows.find((item) => item.queueId === queueId);

  assert.equal(row.status, 'SIGNED');
  assert.ok(row.sentAt && row.openedAt && row.signedAt, JSON.stringify(row));
  assert.equal(row.rejectedAt, null);
  assert.equal(row.resendCount, 1);
  assert.ok(new Date(row.sentAt) <= new Date(row.openedAt), '"Abriu em" antes de "Enviado em"');
  assert.ok(new Date(row.openedAt) <= new Date(row.signedAt), '"Assinou em" antes de "Abriu em"');

  // "Ver histórico": os eventos na ordem (o "Documento concluído" é gravado na selagem).
  const expected = [
    'INVITE_SENT',
    'LINK_OPENED',
    'INVITE_RESENT',
    'TERM_ACCEPTED',
    'IDENTITY_FAILED',
    'IDENTITY_CONFIRMED',
    'CODE_REQUESTED',
    'CODE_CONFIRMED',
    'SIGNED',
    'DOCUMENT_COMPLETED',
  ];
  let history = null;

  for (let i = 0; i < 30; i += 1) {
    const res = await page('query', 'history', { contractId: fx.contractId, queueId }, fx.adminCookie);

    assert.equal(res.status, 200, res.text);
    history = data(res);

    if (history.events.some((event) => event.kind === 'DOCUMENT_COMPLETED')) {
      break;
    }

    await sleep(1000);
  }

  // "Abriu em" e "Reenvios" do histórico (regra em TypeScript) iguais aos da tabela (regra em SQL).
  assert.equal(history.person.resendCount, row.resendCount);
  assert.equal(new Date(history.person.openedAt).getTime(), new Date(row.openedAt).getTime());
  assert.equal(history.viewsOmitted, false);

  const kinds = history.events.map((event) => event.kind);
  let cursor = -1;

  for (const kind of expected) {
    const index = kinds.indexOf(kind, cursor + 1);

    assert.ok(index > cursor, `histórico fora de ordem ou sem ${kind}: ${kinds.join(', ')}`);
    cursor = index;
  }

  assert.equal(kinds.filter((kind) => kind === 'INVITE_RESENT' || kind === 'REMINDER_SENT').length, 1);
  assert.equal(history.events.find((event) => event.kind === 'INVITE_SENT').label, 'Convite enviado');
  assert.equal(history.events.find((event) => event.kind === 'SIGNED').label, 'Assinou');
  assert.ok(history.events.find((event) => event.kind === 'LINK_OPENED').browser, 'abertura sem navegador');
  assert.equal(history.events.find((event) => event.kind === 'INVITE_RESENT').ipAddress, null);

  const raw = JSON.stringify(history);

  for (const [secret, what] of [
    [code, 'o código'],
    [fieldValue, 'o valor do campo'],
    [colab.token, 'o token'],
    [MARIA.cpf, 'o CPF'],
    ['390.533.447-05', 'o CPF'],
    [JOAO.cpf, 'o CPF digitado'],
    ['533.447', 'o CPF mascarado no evento'],
    ['871.936', 'o CPF digitado mascarado'],
    [MARIA.birthDate, 'a data de nascimento'],
    ['1990-03-07', 'a data de nascimento'],
    ['/sign/', 'o link de assinatura'],
  ]) {
    assert.ok(!raw.slice(raw.indexOf('"events"')).includes(secret), `o histórico trouxe ${what}`);
  }
});

sessionTest('certificado traz a linha Assinado pela empresa', async () => {
  needs('docA');

  pdfOfItem(fx.docA, fx.dir, 'colab.pdf');

  const text = poppler(fx.dir, 'pdftotext -raw /pdf/colab.pdf -').replace(/\s+/g, ' ');

  assert.ok(text.includes(`Assinado pela empresa: ${fx.repName} em `), 'o certificado não traz a linha da empresa');
  assert.ok(text.includes(`código ${fx.repCode}`), 'o certificado não traz o código do representante');

  const csv = data(await page('mutation', 'exportCsv', { contractId: fx.contractId }, fx.adminCookie)).csv;
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');

  const date = '\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}';

  assert.equal(
    lines[0],
    'nome;e-mail;CPF;situação;entrou na fila em;enviado em;abriu em;assinou em;recusou em;reenvios;falhou em;motivo da falha;centro de custo',
  );
  assert.ok(
    lines.some((line) =>
      new RegExp(
        `^Maria Teste da Silva;${colabA.replace(/[.]/g, '\\.')};\\*\\*\\*\\.533\\.447-\\*\\*;Assinado;${date};${date};${date};${date};;1;;;Administrativo$`,
      ).test(line),
    ),
    `linha da Maria: ${lines.find((line) => line.includes(colabA))}`,
  );
  assert.ok(
    lines.some((line) => new RegExp(`;Enviado;${date};${date};;;;2;;;Comercial$`).test(line) && line.includes(colabB)),
    `linha do Fernando: ${lines.find((line) => line.includes(colabB))}`,
  );
  assert.ok(!/\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11}/.test(csv), 'a planilha trouxe CPF completo');

  // Proteção contra fórmula: um nome que começa com "=" sai como texto.
  const { queueId: queueB } = queueRowOf(fx.contractId, colabB);
  const nameB = db(`select name from "RevalleBulkSendQueue" where id = '${queueB}'`);

  db(`update "RevalleBulkSendQueue" set name = '=SOMA(1;2)' where id = '${queueB}'`);

  try {
    const formulaCsv = data(await page('mutation', 'exportCsv', { contractId: fx.contractId }, fx.adminCookie)).csv;

    assert.ok(formulaCsv.includes(`"'=SOMA(1;2)";${colabB};`), 'a fórmula não foi neutralizada');
  } finally {
    db(`update "RevalleBulkSendQueue" set name = '${nameB.replace(/'/g, "''")}' where id = '${queueB}'`);
  }

  const summary = data(await page('query', 'get', { contractId: fx.contractId }, fx.adminCookie));

  assert.equal(summary.counts.signed, 1);
  assert.equal(summary.representative.status, 'SIGNED');
});

sessionTest('representante recusa: nada entra na fila', async () => {
  // O vínculo da Beatriz com o primeiro representante sairia como conflito no portão do segundo e-mail.
  cleanupLinks();

  const documentDataId = await uploadPdf(fx.adminCookie, ['Contrato recusado', RUN]);
  const res = await page(
    'mutation',
    'create',
    {
      title: rejectedTitle,
      senderName: 'RH Revalle',
      documentDataId,
      representativeEmail: rep2Email,
      representativeRect: REP_RECT,
      collaboratorRect: COLAB_RECT,
      rows: [{ name: 'Fernando', email: colabB, cpf: FERNANDO.cpf }],
    },
    fx.adminCookie,
  );

  assert.equal(res.status, 200, res.text);
  fx.rejectedContractId = data(res).contractId;

  const repEnvelopeId = db(
    `select "representativeEnvelopeId" from "RevalleCollaboratorContract" where id = '${fx.rejectedContractId}'`,
  );
  const invite = await waitNewMail(rep2Email, new Set(), {
    matches: (mail) => (mail.Subject ?? '').includes(rejectedTitle),
    what: 'convite do segundo representante',
  });

  assert.ok(invite.Subject.startsWith('RH Revalle enviou "'), invite.Subject);

  const rep = recipientOf(repEnvelopeId);
  const cookie = { Cookie: await sessionFor(rep2Email) };

  await passGateAsRepresentative(rep.token, cookie);

  const refusal = await trpc(
    'recipient.rejectDocumentWithToken',
    { token: rep.token, documentId: documentIdOf(repEnvelopeId), reason: 'Teste' },
    cookie,
  );

  assert.equal(refusal.status, 200, refusal.text);
  await waitFor(
    () => contractStatus(fx.rejectedContractId) === 'REJECTED_BY_REPRESENTATIVE',
    'o contrato ficar recusado',
  );

  // Nem o job de criação rodado de novo põe alguém na fila.
  assert.equal(await build(fx.rejectedContractId), 'COMPLETED');
  assert.equal(queueCount(fx.rejectedContractId), 0);
  assert.equal(
    db(
      `select coalesce("templateEnvelopeId", '-') from "RevalleCollaboratorContract" where id = '${fx.rejectedContractId}'`,
    ),
    '-',
  );
  assert.equal(
    db(
      `select count(*) from "RevalleBulkSendUpload" where "contractId" = '${fx.rejectedContractId}' and jsonb_array_length(rows) > 0`,
    ),
    '0',
  );
  assert.equal(
    data(await page('query', 'get', { contractId: fx.rejectedContractId }, fx.adminCookie)).contract.status,
    'REJECTED_BY_REPRESENTATIVE',
  );

  // v.35: "Ver histórico" de uma pessoa de outro contrato (ou que não existe) é recusado.
  if (fx.queueA) {
    const other = await page(
      'query',
      'history',
      { contractId: fx.rejectedContractId, queueId: fx.queueA },
      fx.adminCookie,
    );

    assert.equal(other.status, 404, other.text);
  }

  const missing = await page(
    'query',
    'history',
    { contractId: fx.contractId ?? fx.rejectedContractId, queueId: 'nao-existe' },
    fx.adminCookie,
  );

  assert.equal(missing.status, 404, missing.text);
});

// v.36: o texto do PDF de um documento (o arquivo que a pessoa recebe), numa linha só.
const pdfTextOf = (envelopeId, name) => {
  pdfOfItem(envelopeId, fx.dir, name);

  return poppler(fx.dir, `pdftotext -raw /pdf/${name} -`).replace(/\s+/g, ' ');
};

// v.36: o mesmo poppler do helpers, com a pasta gravável (o pdftoppm grava a imagem) e o usuário atual como dono.
const POPPLER_IMAGE = 'revsign-test-poppler:local';

const popplerWritable = (script) =>
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '--user',
      `${process.getuid()}:${process.getgid()}`,
      '-v',
      `${fx.dir}:/pdf`,
      POPPLER_IMAGE,
      'sh',
      '-c',
      script,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );

// Palavras da página 1 com posição em pontos, origem no topo à esquerda (pdftotext -bbox), e o tamanho da página.
const wordsOfFirstPage = (name) => {
  const html = poppler(fx.dir, `pdftotext -f 1 -l 1 -bbox /pdf/${name} -`);
  const [, width, height] = html.match(/<page width="([\d.]+)" height="([\d.]+)"/);
  const words = [
    ...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)<\/word>/g),
  ].map(([, x, y, x2, y2, text]) => ({
    x: Number(x),
    y: Number(y),
    x2: Number(x2),
    y2: Number(y2),
    text: text.replaceAll('&amp;', '&').trim(),
  }));

  return { width: Number(width), height: Number(height), words };
};

// Página 1 renderizada em cinza a 72 dpi (1 pixel = 1 ponto): quantos pixels escuros há dentro de uma caixa em pontos.
const darkPixelsOf = (name) => {
  const base = name.replace(/\.pdf$/, '');

  popplerWritable(`pdftoppm -r 72 -gray -f 1 -l 1 -singlefile /pdf/${name} /pdf/${base}`);

  const pgm = readFileSync(path.join(fx.dir, `${base}.pgm`));
  const header = pgm
    .subarray(0, 40)
    .toString('latin1')
    .match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
  const width = Number(header[1]);
  const height = Number(header[2]);

  return (box) => {
    let dark = 0;

    for (let y = Math.max(0, Math.ceil(box.y)); y < Math.min(height, Math.floor(box.y2)); y += 1) {
      for (let x = Math.max(0, Math.ceil(box.x)); x < Math.min(width, Math.floor(box.x2)); x += 1) {
        if (pgm[header[0].length + y * width + x] < 128) {
          dark += 1;
        }
      }
    }

    return dark;
  };
};

const overlaps = (a, b) => a.x < b.x2 && b.x < a.x2 && a.y < b.y2 && b.y < a.y2;

// O nome impresso no PDF de teste (a terceira linha), que o quadro cobre.
const PRINTED_WORDS = ['NOME', 'IMPRESSO', 'DE', 'OUTRA', 'PESSOA'];

/**
 * Onde o nome caiu no PDF da pessoa: cada palavra dele dentro do quadro (em pontos, com 1 pt de folga; na vertical, o
 * meio da palavra) e, nas palavras do nome impresso que o nome novo não cobre, nenhum pixel escuro (o retângulo branco
 * está por cima). Devolve uma dessas caixas, para o controle no PDF do representante.
 */
const assertNamePlaced = (name, expectedName) => {
  const page = wordsOfFirstPage(name);
  const box = {
    x: (NAME_RECT.positionX / 100) * page.width - 1,
    y: (NAME_RECT.positionY / 100) * page.height - 1,
    x2: ((NAME_RECT.positionX + NAME_RECT.width) / 100) * page.width + 1,
    y2: ((NAME_RECT.positionY + NAME_RECT.height) / 100) * page.height + 1,
  };
  const stamped = expectedName.split(' ').map((token) => {
    const word = page.words.find((item) => item.text === token);

    assert.ok(word, `${name}: sem a palavra ${token} do nome`);
    // Na horizontal, a palavra inteira; na vertical, o meio dela (a altura que o poppler mede depende da fonte).
    const middle = (word.y + word.y2) / 2;

    assert.ok(
      word.x >= box.x && word.x2 <= box.x2 && middle >= box.y && middle <= box.y2,
      `${name}: ${token} fora do quadro (${JSON.stringify(word)} em ${JSON.stringify(box)})`,
    );

    return word;
  });

  const printed = page.words.filter((word) => PRINTED_WORDS.includes(word.text));

  assert.equal(printed.length, PRINTED_WORDS.length, `${name}: o nome impresso saiu do arquivo`);

  // Só as palavras impressas fora do nome novo (onde só o branco pode estar), encolhidas 1 pt contra o antisserrilhado.
  const uncovered = printed
    .filter((word) => !stamped.some((item) => overlaps(word, item)))
    .map((word) => ({ x: word.x + 1, y: word.y + 1, x2: word.x2 - 1, y2: word.y2 - 1 }));

  assert.ok(uncovered.length > 0, `${name}: o nome novo cobre todo o nome impresso; o teste não diz nada`);

  const dark = darkPixelsOf(name);

  for (const area of uncovered) {
    assert.equal(dark(area), 0, `${name}: o nome impresso ainda aparece em ${JSON.stringify(area)}`);
  }

  return uncovered[0];
};

/**
 * O PDF à parte da pessoa (o modelo com o nome, antes da cópia) foi apagado. Ele tinha `data` igual ao `initialData` do
 * arquivo do documento. O Documenso já deixa, ele mesmo, uma linha solta por documento (a do PDF normalizado, `data`
 * igual ao `data` do documento): ela só entra na conta se a normalização não mudou nada (`data` = `initialData`).
 */
const assertNoTemporaryPdf = (envelopeId) => {
  const [loose, unchanged] = db(
    `with doc as (select d.id, d.data, d."initialData" from "DocumentData" d join "EnvelopeItem" i on i."documentDataId" = d.id where i."envelopeId" = '${envelopeId}' order by i."order" limit 1)
     select (select count(*) from "DocumentData" o, doc where o.data = doc."initialData" and o.id <> doc.id and not exists (select 1 from "EnvelopeItem" i where i."documentDataId" = o.id))
       || '|' || (select (data = "initialData")::text from doc)`,
  ).split('|');

  assert.ok(unchanged === 'true' || unchanged === 'false', `${envelopeId}: documento sem arquivo`);
  assert.equal(Number(loose), unchanged === 'true' ? 1 : 0, `${envelopeId}: o PDF à parte da pessoa sobrou no banco`);
};

sessionTest('v.36: rascunho guarda e devolve o quadro do nome; quadro fora do PDF é recusado', async () => {
  const documentDataId = await uploadPdf(fx.adminCookie, ['Rascunho com nome', RUN]);
  const draft = await page(
    'mutation',
    'saveDraft',
    { data: { title: nameDraftTitle, documentDataId, representativeRect: REP_RECT, nameRect: NAME_RECT } },
    fx.adminCookie,
  );

  assert.equal(draft.status, 200, draft.text);

  const contractId = data(draft).contractId;
  const got = data(await page('query', 'get', { contractId }, fx.adminCookie)).contract;

  assert.deepEqual(got.nameRect, NAME_RECT);
  assert.equal(got.collaboratorRect, null);

  // Fora da página na tela: preso dentro dela (como os outros quadros), nunca maior que a página.
  const moved = await page(
    'mutation',
    'saveDraft',
    { contractId, data: { nameRect: { page: 1, positionX: 99, positionY: -3, width: 60, height: 0.1 } } },
    fx.adminCookie,
  );

  assert.equal(moved.status, 200, moved.text);

  const clamped = data(await page('query', 'get', { contractId }, fx.adminCookie)).contract.nameRect;

  assert.equal(clamped.positionX + clamped.width, 100);
  assert.equal(clamped.positionY, 0);
  assert.ok(clamped.height >= 1.5 && clamped.height < 4, `altura ${clamped.height}`);

  // "Tirar" apaga o quadro do rascunho.
  const removed = await page('mutation', 'saveDraft', { contractId, data: { nameRect: null } }, fx.adminCookie);

  assert.equal(removed.status, 200, removed.text);
  assert.equal(data(await page('query', 'get', { contractId }, fx.adminCookie)).contract.nameRect, null);

  // Quadro numa página que o PDF (1 página) não tem: recusado, e o rascunho continua rascunho.
  const outside = await page(
    'mutation',
    'create',
    {
      contractId,
      title: nameDraftTitle,
      documentDataId,
      representativeEmail: rep3Email,
      representativeRect: REP_RECT,
      collaboratorRect: COLAB_RECT,
      nameRect: { ...NAME_RECT, page: 2 },
      rows: [{ name: 'Maria', email: colabNameA, cpf: MARIA.cpf }],
    },
    fx.adminCookie,
  );

  assert.equal(outside.status, 400, outside.text);
  assert.ok(outside.text.includes('Um quadro está numa página que o PDF não tem.'), outside.text);
  assert.equal(contractStatus(contractId), 'DRAFT');

  const deleted = await page('mutation', 'deleteDraft', { contractId }, fx.adminCookie);

  assert.equal(deleted.status, 200, deleted.text);
});

sessionTest('v.36: cada colaborador recebe o PDF com o nome do RH dele; o do representante não muda', async () => {
  // O vínculo da Beatriz com os representantes anteriores sairia como conflito no portão deste e-mail.
  cleanupLinks();

  // A imagem do poppler não tem a Helvetica: o texto impresso não vira pixel. A faixa preta por trás da 3ª linha (onde
  // está o nome impresso) é o que a conferência dos pixels enxerga: some sob o branco no PDF da pessoa, fica no do
  // representante.
  const documentDataId = await uploadPdf(fx.adminCookie, ['Contrato com nome', RUN, 'NOME IMPRESSO DE OUTRA PESSOA'], {
    before: '0 g 40 762 205 10 re f',
  });
  const res = await page(
    'mutation',
    'create',
    {
      title: nameTitle,
      documentDataId,
      representativeEmail: rep3Email,
      representativeRect: REP_RECT,
      collaboratorRect: COLAB_RECT,
      nameRect: NAME_RECT,
      rows: [
        // Vale o nome do RH, não o digitado.
        { name: 'Maria digitada', email: colabNameA, cpf: MARIA.cpf },
        { name: 'Fernando', email: colabNameB, cpf: FERNANDO.cpf },
      ],
    },
    fx.adminCookie,
  );

  assert.equal(res.status, 200, res.text);
  fx.nameContractId = data(res).contractId;
  assert.deepEqual(
    data(await page('query', 'get', { contractId: fx.nameContractId }, fx.adminCookie)).contract.nameRect,
    NAME_RECT,
  );

  const repEnvelopeId = db(
    `select "representativeEnvelopeId" from "RevalleCollaboratorContract" where id = '${fx.nameContractId}'`,
  );

  await waitNewMail(rep3Email, new Set(), {
    matches: (mail) => (mail.Subject ?? '').includes(nameTitle),
    what: 'convite do terceiro representante',
  });

  const rep = recipientOf(repEnvelopeId);
  const cookie = { Cookie: await sessionFor(rep3Email) };
  const fieldId = Number(db(`select id from "Field" where "recipientId" = ${rep.id} and type = 'SIGNATURE'`));

  await passGateAsRepresentative(rep.token, cookie);

  const signed = await trpc(
    'envelope.field.sign',
    { token: rep.token, fieldId, fieldValue: { type: 'SIGNATURE', value: 'Representante' } },
    cookie,
  );

  assert.equal(signed.status, 200, signed.text);

  const done = await completeWithCode({
    token: rep.token,
    documentId: documentIdOf(repEnvelopeId),
    email: rep3Email,
    headers: cookie,
  });

  assert.ok(done.ok, done.text);
  await waitFor(() => envelopeStatus(repEnvelopeId) === 'COMPLETED', 'a selagem do documento do representante');

  // A selagem já agenda a criação; rodar de novo não cria nada a mais.
  assert.equal(await build(fx.nameContractId), 'COMPLETED');
  await waitFor(() => queueCount(fx.nameContractId) === 2, 'a criação dos documentos com o nome');

  const maria = pdfTextOf(queueRowOf(fx.nameContractId, colabNameA).envelopeId, 'nome-maria.pdf');
  const fernando = pdfTextOf(queueRowOf(fx.nameContractId, colabNameB).envelopeId, 'nome-fernando.pdf');

  assert.ok(maria.includes(MARIA_PDF_NAME), 'o PDF da Maria não traz o nome do RH dela');
  assert.ok(!maria.includes(FERNANDO_PDF_NAME), 'o PDF da Maria traz o nome do Fernando');
  assert.ok(!maria.toUpperCase().includes('MARIA DIGITADA'), 'o PDF da Maria traz o nome digitado');
  assert.ok(fernando.includes(FERNANDO_PDF_NAME), 'o PDF do Fernando não traz o nome do RH dele');
  assert.ok(!fernando.includes(MARIA_PDF_NAME), 'o PDF do Fernando traz o nome da Maria');
  // O texto original continua no arquivo, embaixo do retângulo branco.
  assert.ok(maria.includes('NOME IMPRESSO DE OUTRA PESSOA'), 'o texto original saiu do arquivo');

  // O documento do representante (o PDF original assinado) não traz nenhum nome.
  const representative = pdfTextOf(repEnvelopeId, 'nome-representante.pdf');

  assert.ok(!representative.includes(MARIA_PDF_NAME), 'o PDF do representante traz o nome da Maria');
  assert.ok(!representative.includes(FERNANDO_PDF_NAME), 'o PDF do representante traz o nome do Fernando');

  // Onde o nome caiu: dentro do quadro, com o nome impresso coberto (os PDFs já estão em fx.dir, de pdfTextOf).
  const coveredArea = assertNamePlaced('nome-maria.pdf', MARIA_PDF_NAME);

  assertNamePlaced('nome-fernando.pdf', FERNANDO_PDF_NAME);

  // Controle: no PDF do representante (sem o quadro), o nome impresso aparece ali.
  assert.ok(
    darkPixelsOf('nome-representante.pdf')(coveredArea) > 0,
    'o nome impresso não aparece nem no PDF do representante: a conferência dos pixels não diz nada',
  );

  // O PDF à parte de cada pessoa não sobrou no banco.
  for (const email of [colabNameA, colabNameB]) {
    assertNoTemporaryPdf(queueRowOf(fx.nameContractId, email).envelopeId);
  }

  // Sem o quadro (o primeiro contrato), o PDF do colaborador continua como antes.
  if (fx.contractId) {
    assert.equal(
      db(`select coalesce("nameRect"::text, '-') from "RevalleCollaboratorContract" where id = '${fx.contractId}'`),
      '-',
    );

    const plain = pdfTextOf(queueRowOf(fx.contractId, colabB).envelopeId, 'sem-nome.pdf');

    assert.ok(!plain.includes(FERNANDO_PDF_NAME), 'o contrato sem o quadro escreveu o nome');
  }
});

// v.37: um Word mínimo (A4, Arial 11) com o campo {{NOME}} partido em dois pedaços, como o corretor do Word deixa.
const wordRun = (text) =>
  `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const wordParagraph = (...runs) => `<w:p>${runs.join('')}</w:p>`;

const wordDocx = () =>
  wordDocxOf([
    wordParagraph(wordRun('TERMO ADITIVO AO CONTRATO DE TRABALHO')),
    wordParagraph(
      wordRun('Empregado: {{NO'),
      wordRun('ME}}, brasileiro, CPF {{CPF}}, RG {{RG}}, residente na {{ENDEREÇO}}, {{CIDADE}}.'),
    ),
    wordParagraph(wordRun(`Contrato de teste ${RUN}.`)),
    ...Array.from({ length: 8 }, () => wordParagraph(wordRun(' '))),
    wordParagraph(wordRun('______________________                    ______________________')),
    wordParagraph(wordRun('REVENDA VALLE')),
  ]);

const wordDocxOf = (paragraphs) => {
  const body = paragraphs.join('');

  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      'word/document.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701"/></w:sectPr></w:body></w:document>`,
      ),
    }),
  ).toString('base64');
};

const MARIA_WORD_FIELDS = { RG: '12.345.678 SSP/BA', ENDERECO: 'Rua das Flores, 100', CIDADE: 'Juazeiro' };

sessionTest(
  'v.37: subir o Word: só um .docx de verdade; os campos aparecem; o Word não vale com outro PDF',
  async () => {
    // O caso anterior fica parado no poppler e o socket guardado pode ter fechado: subir de novo só deixa um modelo órfão.
    const notWord = await retryCreateOnStaleSocket(() =>
      page(
        'mutation',
        'uploadWordModel',
        { fileName: 'contrato.docx', docxBase64: Buffer.from('não é um Word').toString('base64') },
        fx.adminCookie,
      ),
    );

    assert.equal(notWord.status, 400, notWord.text);
    assert.ok(notWord.text.includes('não é um Word (.docx) válido'), notWord.text);

    const uploaded = await retryCreateOnStaleSocket(() =>
      page('mutation', 'uploadWordModel', { fileName: 'termo.docx', docxBase64: wordDocx() }, fx.adminCookie),
    );

    assert.equal(uploaded.status, 200, uploaded.text);

    const word = data(uploaded);

    assert.deepEqual(
      word.placeholders.map((placeholder) => placeholder.key),
      ['NOME', 'CPF', 'RG', 'ENDERECO', 'CIDADE'],
    );
    assert.equal(Buffer.from(word.pdfBase64, 'base64').subarray(0, 5).toString(), '%PDF-');

    // O Word com o PDF de outro arquivo: recusado.
    const otherPdf = await uploadPdf(fx.adminCookie, ['Outro PDF', RUN]);
    const mismatch = await page(
      'mutation',
      'saveDraft',
      { data: { title: wordTitle, documentDataId: otherPdf, wordModelId: word.wordModelId } },
      fx.adminCookie,
    );

    assert.equal(mismatch.status, 400, mismatch.text);
    assert.ok(mismatch.text.includes('Suba o Word do contrato de novo.'), mismatch.text);

    fx.word = word;
  },
);

/** O quadro (em % da página) que acaba 6 pt acima da linha de assinatura do modelo, à esquerda ou à direita. */
const boxAboveSignatureLine = (pdfName, side) => {
  const pageWords = wordsOfFirstPage(pdfName);
  const line = pageWords.words.filter((word) => word.text.startsWith('____')).sort((a, b) => a.x - b.x)[
    side === 'left' ? 0 : 1
  ];

  assert.ok(line, `${pdfName}: sem a linha de assinatura`);

  const height = 6.5;
  const bottom = ((line.y - 6) / pageWords.height) * 100;

  return {
    page: 1,
    positionX: (line.x / pageWords.width) * 100,
    positionY: bottom - height,
    width: 30,
    height,
  };
};

sessionTest(
  'v.37: com Word, cada colaborador recebe os dados dele no texto e a assinatura do representante',
  async () => {
    needs('word');
    cleanupLinks();

    writeFileSync(path.join(fx.dir, 'word-modelo.pdf'), Buffer.from(fx.word.pdfBase64, 'base64'));

    const repRect = boxAboveSignatureLine('word-modelo.pdf', 'left');
    const colabRect = boxAboveSignatureLine('word-modelo.pdf', 'right');
    const draft = await page(
      'mutation',
      'saveDraft',
      {
        data: {
          title: wordTitle,
          documentDataId: fx.word.documentDataId,
          wordModelId: fx.word.wordModelId,
          representativeEmail: rep4Email,
          representativeRect: repRect,
          collaboratorRect: colabRect,
          nameRect: NAME_RECT,
        },
      },
      fx.adminCookie,
    );

    assert.equal(draft.status, 200, draft.text);

    const contractId = data(draft).contractId;
    const got = data(await page('query', 'get', { contractId }, fx.adminCookie)).contract;

    assert.equal(got.wordModel.id, fx.word.wordModelId);
    // Com Word, o quadro do nome não vale (o nome vem de {{NOME}}).
    assert.equal(got.nameRect, null);

    // A conferência junta as planilhas pelo CPF: a Maria tem tudo; o Fernando não tem RG.
    const preview = data(
      await page(
        'mutation',
        'previewRows',
        {
          text: `Nome;E-mail;CPF\nMaria;${colabWordA};${MARIA.cpf}\nFernando;${colabWordB};${FERNANDO.cpf}`,
          wordModelId: fx.word.wordModelId,
          wordData: [
            { cpf: MARIA.cpf, fields: MARIA_WORD_FIELDS },
            { cpf: FERNANDO.cpf, fields: { ENDERECO: 'Rua B, 2', CIDADE: 'Petrolina' } },
          ],
        },
        fx.adminCookie,
      ),
    );

    assert.equal(preview.ready, 1);
    assert.deepEqual(preview.rows[0].issues, []);
    assert.deepEqual(preview.rows[0].fields, MARIA_WORD_FIELDS);
    assert.deepEqual(preview.rows[1].issues, ['Falta RG']);

    // O exemplo do pior caso: endereço curto cabe; endereço enorme empurra a linha de assinatura.
    const values = { NOME: 'Maria Teste da Silva', CPF: '390.533.447-05', ...MARIA_WORD_FIELDS };
    const fits = data(
      await page(
        'mutation',
        'previewWordDocument',
        { contractId, values, representativeRect: repRect, collaboratorRect: colabRect },
        fx.adminCookie,
      ),
    );

    assert.deepEqual(fits.problems, []);

    const tooLong = data(
      await page(
        'mutation',
        'previewWordDocument',
        {
          contractId,
          values: { ...values, ENDERECO: 'Rua muito comprida '.repeat(15) },
          representativeRect: repRect,
          collaboratorRect: colabRect,
        },
        fx.adminCookie,
      ),
    );

    assert.ok(tooLong.problems.includes('MOVED'), JSON.stringify(tooLong.problems));

    // No envio, a linha sem RG fica de fora (o servidor confere de novo).
    const res = await page(
      'mutation',
      'create',
      {
        contractId,
        title: wordTitle,
        documentDataId: fx.word.documentDataId,
        wordModelId: fx.word.wordModelId,
        representativeEmail: rep4Email,
        representativeRect: repRect,
        collaboratorRect: colabRect,
        rows: [
          { name: 'Maria', email: colabWordA, cpf: MARIA.cpf, fields: MARIA_WORD_FIELDS },
          {
            name: 'Fernando',
            email: colabWordB,
            cpf: FERNANDO.cpf,
            fields: { ENDERECO: 'Rua B, 2', CIDADE: 'Petrolina' },
          },
        ],
      },
      fx.adminCookie,
    );

    assert.equal(res.status, 200, res.text);
    fx.wordContractId = contractId;
    assert.equal(db(`select "totalRows" from "RevalleBulkSendUpload" where "contractId" = '${contractId}'`), '1');

    const repEnvelopeId = db(
      `select "representativeEnvelopeId" from "RevalleCollaboratorContract" where id = '${contractId}'`,
    );

    await waitNewMail(rep4Email, new Set(), {
      matches: (mail) => (mail.Subject ?? '').includes(wordTitle),
      what: 'convite do representante do contrato em Word',
    });

    const rep = recipientOf(repEnvelopeId);
    const cookie = { Cookie: await sessionFor(rep4Email) };
    const fieldId = Number(db(`select id from "Field" where "recipientId" = ${rep.id} and type = 'SIGNATURE'`));

    await passGateAsRepresentative(rep.token, cookie);

    const signed = await trpc(
      'envelope.field.sign',
      { token: rep.token, fieldId, fieldValue: { type: 'SIGNATURE', value: 'Representante' } },
      cookie,
    );

    assert.equal(signed.status, 200, signed.text);

    const done = await completeWithCode({
      token: rep.token,
      documentId: documentIdOf(repEnvelopeId),
      email: rep4Email,
      headers: cookie,
    });

    assert.ok(done.ok, done.text);
    await waitFor(() => envelopeStatus(repEnvelopeId) === 'COMPLETED', 'a selagem do documento do representante');
    assert.equal(await build(contractId), 'COMPLETED');
    await waitFor(() => queueCount(contractId) === 1, 'a criação do documento a partir do Word');

    const mariaEnvelopeId = queueRowOf(contractId, colabWordA).envelopeId;
    const maria = pdfTextOf(mariaEnvelopeId, 'word-maria.pdf');

    for (const expected of [
      'Maria Teste da Silva',
      '390.533.447-05',
      '12.345.678 SSP/BA',
      'Rua das Flores, 100',
      'Juazeiro',
    ]) {
      assert.ok(maria.includes(expected), `o PDF da Maria não traz "${expected}"`);
    }

    assert.ok(!maria.includes('{{'), 'o PDF da Maria ainda tem campo do Word');
    // O carimbo do representante veio do modelo assinado para o quadro azul.
    assert.ok(maria.includes('Assinado eletronicamente por'), 'o PDF da Maria não traz a assinatura do representante');
    assertNoTemporaryPdf(mariaEnvelopeId);

    // O documento do representante é o modelo, com os campos à mostra.
    assert.ok(pdfTextOf(repEnvelopeId, 'word-representante.pdf').includes('{{RG}}'), 'o modelo perdeu os campos');

    // A página de assinatura da Maria: "Documento enviado por" o representante, não o admin.
    for (let i = 0; i < 10 && queueCount(contractId, 'QUEUED') > 0; i += 1) {
      assert.equal(await sweep(), 'COMPLETED');
    }

    assert.equal(queueCount(contractId, 'SENT'), 1);

    const representativeName = db(
      `select "representativeName" from "RevalleCollaboratorContract" where id = '${contractId}'`,
    );
    const adminName = db(`select coalesce(name, '') from "User" where id = ${fx.adminId}`);
    const signPage = await (await fetch(`${BASE_URL}/sign/${recipientOf(mariaEnvelopeId).token}`)).text();

    assert.ok(representativeName, 'o contrato não guardou o nome do representante');
    assert.ok(
      signPage.includes(`Documento enviado por ${representativeName}`) ||
        signPage.includes(`Documento enviado por <!-- -->${representativeName}`),
      'a página de assinatura não mostra o representante',
    );
    assert.ok(!adminName || !signPage.includes(`enviado por ${adminName}`), 'a página de assinatura mostra o admin');
  },
);

// v.42: os campos da empresa ficam depois das linhas de assinatura, sozinhos, um por parágrafo e o endereço por último: o
// endereço pode quebrar a linha sem mudar o lugar do texto fixo (a conferência do layout só olha o texto sem campo).
const companyWordDocx = () =>
  wordDocxOf([
    wordParagraph(wordRun('TERMO ADITIVO AO CONTRATO DE TRABALHO (EMPRESA)')),
    wordParagraph(wordRun('Empregado: {{NOME}}.')),
    wordParagraph(wordRun(`Contrato de teste da empresa ${RUN}.`)),
    ...Array.from({ length: 8 }, () => wordParagraph(wordRun(' '))),
    wordParagraph(wordRun('______________________                    ______________________')),
    wordParagraph(wordRun('{{EMPRESA}}')),
    wordParagraph(wordRun('{{CNPJ EMPRESA}}')),
    wordParagraph(wordRun('{{CIDADE EMPRESA}}')),
    wordParagraph(wordRun('{{ENDEREÇO EMPRESA}}')),
  ]);

// Os dados das revendas, de packages/lib/revalle/unit-companies.ts.
const JUAZEIRO_COMPANY = {
  EMPRESA: 'REVENDA VALLE DA INTEGRAÇÃO LTDA',
  CNPJEMPRESA: '04.690.106/0001-15',
  ENDERECOEMPRESA: '01, S/N, DISTRITO INDUSTRIAL, JUAZEIRO/BA, CEP: 48909-733',
  CIDADEEMPRESA: 'JUAZEIRO/BA',
};
const SERRINHA_COMPANY = {
  EMPRESA: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
  CNPJEMPRESA: '54.677.520/0002-43',
  ENDERECOEMPRESA: 'LOMANTO JUNIOR VARGENS, S/N, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
  CIDADEEMPRESA: 'SERRINHA/BA',
};
const PETROLINA_COMPANY = {
  EMPRESA: 'BEIRA RIO REVENDA DE BEBIDAS LTDA',
  CNPJEMPRESA: '07.717.961/0001-60',
  ENDERECOEMPRESA: 'AV MARIO RODRIGUES COELHO, 99, COHAB MASSANGANO, PETROLINA/PE, CEP: 56310-780',
  CIDADEEMPRESA: 'PETROLINA/PE',
};
const ALAGOINHAS_COMPANY = {
  EMPRESA: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
  CNPJEMPRESA: '54.677.520/0001-62',
  ENDERECOEMPRESA: 'GOVERNADOR MARIO COVAS, 21, DISTRITO INDUSTRIAL, ALAGOINHAS/BA, CEP: 48008-280',
  CIDADEEMPRESA: 'ALAGOINHAS/BA',
};
const SPREADSHEET_COMPANY = 'Empresa da planilha';

/** O valor mais longo de cada campo entre as linhas prontas da conferência, como o assistente (`longestWordValues`). */
const longestOf = (rows) => {
  const longest = {};

  for (const row of rows) {
    for (const [key, value] of Object.entries({ ...row.fields, NOME: row.hrName || row.name })) {
      if (value.length > (longest[key]?.length ?? -1)) {
        longest[key] = value;
      }
    }
  }

  return longest;
};

sessionTest(
  'v.42: com Word, cada colaborador recebe os dados da empresa da revenda dele no RH; a planilha não muda a empresa',
  async () => {
    cleanupLinks();
    runHrSeedBlock('contrato-empresa');

    // Uma execução anterior interrompida pode ter deixado o código preso numa unidade de teste: solta.
    db(
      `update "RevalleUnit" set "hrUnitName" = 'TESTE EMPRESA ANTIGO ' || "organisationId"
       where lower("hrUnitName") = lower(${sqlText(COMPANY_TEST_HR_CODE)})
         and "organisationId" in (select id from "Organisation" where name like 'Unidade Empresa %')`,
    );

    // v.32: a unidade nova nasce com os times padrão. O nome termina com a cidade, como as 7 unidades ("Petrolina").
    await ensureStandardTeams(fx.adminCookie);

    const unit = await trpcAs(fx.adminCookie, 'mutation', 'revalle.units.create', {
      name: `Unidade Empresa ${RUN} Petrolina`,
      hrUnitName: COMPANY_TEST_HR_CODE,
    });

    assert.equal(unit.status, 200, unit.text);
    fx.companyUnitId = data(unit).organisationId;
    assert.ok(fx.companyUnitId, 'a unidade de teste não foi criada');

    const uploaded = await retryCreateOnStaleSocket(() =>
      page(
        'mutation',
        'uploadWordModel',
        { fileName: 'termo-empresa.docx', docxBase64: companyWordDocx() },
        fx.adminCookie,
      ),
    );

    assert.equal(uploaded.status, 200, uploaded.text);

    const word = data(uploaded);

    assert.deepEqual(
      word.placeholders.map((placeholder) => placeholder.key),
      ['NOME', 'EMPRESA', 'CNPJEMPRESA', 'CIDADEEMPRESA', 'ENDERECOEMPRESA'],
    );

    writeFileSync(path.join(fx.dir, 'empresa-modelo.pdf'), Buffer.from(word.pdfBase64, 'base64'));

    const repRect = boxAboveSignatureLine('empresa-modelo.pdf', 'left');
    const colabRect = boxAboveSignatureLine('empresa-modelo.pdf', 'right');
    const draft = await page(
      'mutation',
      'saveDraft',
      {
        data: {
          title: companyTitle,
          documentDataId: word.documentDataId,
          wordModelId: word.wordModelId,
          representativeEmail: rep5Email,
          representativeRect: repRect,
          collaboratorRect: colabRect,
        },
      },
      fx.adminCookie,
    );

    assert.equal(draft.status, 200, draft.text);

    const contractId = data(draft).contractId;
    // Uma coluna EMPRESA nas planilhas de dados (o navegador nem a procura; aqui vai direto para a API): ignorada.
    const spreadsheet = { EMPRESA: SPREADSHEET_COMPANY, CNPJEMPRESA: '00.000.000/0000-00' };
    const preview = data(
      await page(
        'mutation',
        'previewRows',
        {
          text: [
            'Nome;E-mail;CPF',
            `Maria;${colabCompanyA};${MARIA.cpf}`,
            `Fernando;${colabCompanyB};${FERNANDO.cpf}`,
            `Unidade;${colabCompanyUnit};${EMPRESA_UNIDADE.cpf}`,
            `Código AL;${colabCompanyCode};${EMPRESA_CODIGO.cpf}`,
            `Código;${colabCompanyOut};${CODIGO_RH.cpf}`,
          ].join('\n'),
          wordModelId: word.wordModelId,
          wordData: [
            { cpf: MARIA.cpf, fields: spreadsheet },
            { cpf: EMPRESA_UNIDADE.cpf, fields: spreadsheet },
            { cpf: CODIGO_RH.cpf, fields: spreadsheet },
          ],
        },
        fx.adminCookie,
      ),
    );

    assert.equal(preview.ready, 4);
    assert.equal(preview.withErrors, 1);

    for (const [index, company] of [
      JUAZEIRO_COMPANY,
      SERRINHA_COMPANY,
      PETROLINA_COMPANY,
      ALAGOINHAS_COMPANY,
    ].entries()) {
      assert.deepEqual(preview.rows[index].issues, [], `linha ${index + 1}`);
      assert.deepEqual(preview.rows[index].fields, company, `linha ${index + 1}`);
    }

    assert.deepEqual(preview.rows[4].issues, ['Revenda do RH sem dados da empresa']);
    assert.deepEqual(preview.rows[4].fields, {});
    // A unidade do RH não volta para o navegador.
    assert.ok(
      preview.rows.every((row) => !('hr' in row) && !('unidade' in row)),
      'a conferência devolveu a unidade',
    );

    // O exemplo do pior caso, como o assistente monta: o texto mais longo de cada campo entre as pessoas prontas.
    const longest = longestOf(preview.rows.filter((row) => row.issues.length === 0));

    assert.equal(longest.ENDERECOEMPRESA, ALAGOINHAS_COMPANY.ENDERECOEMPRESA);

    const fits = data(
      await page(
        'mutation',
        'previewWordDocument',
        { contractId, values: longest, representativeRect: repRect, collaboratorRect: colabRect },
        fx.adminCookie,
      ),
    );

    assert.deepEqual(fits.problems, []);

    // No envio, o navegador manda a empresa da planilha: o servidor tira de novo do RH e a linha sem revenda fica de fora.
    const res = await page(
      'mutation',
      'create',
      {
        contractId,
        title: companyTitle,
        documentDataId: word.documentDataId,
        wordModelId: word.wordModelId,
        representativeEmail: rep5Email,
        representativeRect: repRect,
        collaboratorRect: colabRect,
        rows: [
          { name: 'Maria', email: colabCompanyA, cpf: MARIA.cpf, fields: spreadsheet },
          { name: 'Fernando', email: colabCompanyB, cpf: FERNANDO.cpf, fields: {} },
          { name: 'Unidade', email: colabCompanyUnit, cpf: EMPRESA_UNIDADE.cpf, fields: { ...JUAZEIRO_COMPANY } },
          { name: 'Código AL', email: colabCompanyCode, cpf: EMPRESA_CODIGO.cpf, fields: {} },
          { name: 'Código', email: colabCompanyOut, cpf: CODIGO_RH.cpf, fields: { ...JUAZEIRO_COMPANY } },
        ],
      },
      fx.adminCookie,
    );

    assert.equal(res.status, 200, res.text);
    fx.companyContractId = contractId;
    assert.equal(db(`select "totalRows" from "RevalleBulkSendUpload" where "contractId" = '${contractId}'`), '4');

    // Os dados da empresa ficam gravados com a linha (cada nova tentativa de criar o documento usa os mesmos).
    const stored = db(`select rows::text from "RevalleBulkSendUpload" where "contractId" = '${contractId}'`);

    for (const company of [JUAZEIRO_COMPANY, SERRINHA_COMPANY, PETROLINA_COMPANY, ALAGOINHAS_COMPANY]) {
      assert.ok(stored.includes(company.CNPJEMPRESA), `a lista gravada não traz o CNPJ de ${company.CIDADEEMPRESA}`);
    }

    assert.ok(!stored.includes(SPREADSHEET_COMPANY), 'a empresa da planilha foi gravada');

    const repEnvelopeId = db(
      `select "representativeEnvelopeId" from "RevalleCollaboratorContract" where id = '${contractId}'`,
    );

    await waitNewMail(rep5Email, new Set(), {
      matches: (mail) => (mail.Subject ?? '').includes(companyTitle),
      what: 'convite do representante do contrato com a empresa',
    });

    const rep = recipientOf(repEnvelopeId);
    const cookie = { Cookie: await sessionFor(rep5Email) };
    const fieldId = Number(db(`select id from "Field" where "recipientId" = ${rep.id} and type = 'SIGNATURE'`));

    await passGateAsRepresentative(rep.token, cookie);

    const signed = await trpc(
      'envelope.field.sign',
      { token: rep.token, fieldId, fieldValue: { type: 'SIGNATURE', value: 'Representante' } },
      cookie,
    );

    assert.equal(signed.status, 200, signed.text);

    const done = await completeWithCode({
      token: rep.token,
      documentId: documentIdOf(repEnvelopeId),
      email: rep5Email,
      headers: cookie,
    });

    assert.ok(done.ok, done.text);
    await waitFor(() => envelopeStatus(repEnvelopeId) === 'COMPLETED', 'a selagem do documento do representante');
    assert.equal(await build(contractId), 'COMPLETED');
    await waitFor(() => queueCount(contractId) === 4, 'a criação dos documentos a partir do Word com a empresa');

    // Sem espaços: o endereço pode quebrar em qualquer ponto da linha.
    const squash = (text) => text.replace(/\s+/g, '');
    const people = [
      ['Maria', colabCompanyA, JUAZEIRO_COMPANY],
      ['Fernando', colabCompanyB, SERRINHA_COMPANY],
      ['a pessoa da unidade ligada', colabCompanyUnit, PETROLINA_COMPANY],
      ['a pessoa do código', colabCompanyCode, ALAGOINHAS_COMPANY],
    ];

    for (const [who, email, own] of people) {
      const text = squash(pdfTextOf(queueRowOf(contractId, email).envelopeId, `empresa-${email.split('@')[0]}.pdf`));

      for (const expected of Object.values(own)) {
        assert.ok(text.includes(squash(expected)), `o PDF de ${who} não traz "${expected}"`);
      }

      for (const [, , other] of people.filter((person) => person[2] !== own)) {
        assert.ok(!text.includes(other.CNPJEMPRESA), `o PDF de ${who} traz o CNPJ de outra revenda`);
      }

      assert.ok(!text.includes(squash(SPREADSHEET_COMPANY)), `o PDF de ${who} traz a empresa da planilha`);
      assert.ok(!text.includes('00.000.000/0000-00'), `o PDF de ${who} traz o CNPJ da planilha`);
      assert.ok(!text.includes('{{'), `o PDF de ${who} ainda tem campo do Word`);
    }
  },
);
