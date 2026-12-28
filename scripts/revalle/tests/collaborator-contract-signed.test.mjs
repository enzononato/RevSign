// v.45: contratos para colaboradores assinados: "Ver assinado" (o PDF selado de uma pessoa, na aba) e "Baixar assinados
// (.zip)" por unidade, na página do contrato. Roda contra a stack local.
//   - o admin e quem está num time que acompanha o contrato (Departamento Pessoal) abrem o PDF de quem assinou (200,
//     application/pdf, %PDF, inline, sem cache); quem não acompanha (Financeiro) recebe 403; o DP recebe 403 no contrato
//     que o time dele não acompanha; sem sessão, a página de login;
//   - quem ainda não assinou, quem recusou e a pessoa de outro contrato: 404;
//   - a tabela marca quem tem "Ver assinado";
//   - `signedUnits` conta os assinados por unidade do RH (Juazeiro 3, Petrolina 1, Alagoinhas 1 pelo código "RV-AL",
//     Serrinha 1 e "Sem unidade" para o CPF fora da base) e o .zip de cada unidade traz exatamente essas pessoas, em
//     `<Unidade>/<Nome>.pdf`, com nome limpo para o Windows e repetido com " (2)"; o .zip de todas tem uma pasta por
//     unidade; unidade sem assinado, 404;
//   - cada abertura e cada .zip ficam em "Acessos ao conteúdo" (quem, contrato, filtro e quantos arquivos), sem CPF; os
//     pedidos recusados não ficam.
//
// Montagem: os contratos por SQL (como em collaborator-contract-tracking-teams); os documentos das pessoas pela API
// (REVSIGN_API_TOKEN), marcados como concluídos por SQL e ligados ao contrato pela fila. Pessoas fictícias de
// revalle/colaboradores/dev-seed.sql (1, 2, 5, 6 e 4; e a 20 do bloco contrato-empresa, que o teste aplica).
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { unzipSync } from 'fflate';

import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  dbWithoutProofLock,
  ensureStandardTeams,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `Assinados-${RUN}-Senha1`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

// dev-seed.sql: Maria (Juazeiro), João (Petrolina), Fernando (Serrinha), Beatriz (Ribeira do Pombal), Carlos (Paulo
// Afonso) e a pessoa 20 ("RV-AL", o código de Alagoinhas, sem unidade ligada).
const MARIA = '39053344705';
const JOAO = '52871936455';
const FERNANDO = '93457210888';
const BEATRIZ = '68340192787';
const CARLOS = '21598467085';
const EMPRESA_CODIGO = '44000000284';
// CPF válido fora da base do RH: "Sem unidade".
const FORA_DO_RH = '52998224725';
const ALL_CPFS = [MARIA, JOAO, FERNANDO, BEATRIZ, CARLOS, EMPRESA_CODIGO, FORA_DO_RH];

const fx = { rows: {} };
const data = (res) => res.body?.result?.data?.json;
const page = (kind, procedure, input, cookie) =>
  trpcAs(cookie, kind, `revalle.collaboratorContract.page.${procedure}`, input);
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

const sessionTest = (name, fn) =>
  test(name, { timeout: 300_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_* e REVSIGN_API_TOKEN)');

      return;
    }

    await fn(t);
  });

/** GET com o cookie: status, cabeçalhos e o corpo em bytes (sem seguir redirecionamento). */
const get = (pathname, cookie) =>
  fetchIdempotent(
    `${BASE_URL}${pathname}`,
    { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' },
    async (res) => ({ status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) }),
  );

const viewPath = (contractId, queueId) => `/contratos-colaboradores/${contractId}/assinados/${queueId}`;
const zipPath = (contractId, unit) =>
  `/contratos-colaboradores/${contractId}/assinados-zip${unit ? `?unidade=${encodeURIComponent(unit)}` : ''}`;

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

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

const insertContract = (id, title, status) =>
  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, "createdById", "updatedAt") values (${sqlText(id)}, ${sqlText(title)}, '${status}', ${fx.adminId}, now())`,
  );

/**
 * Um documento de uma pessoa do contrato: criado pela API (um PDF com uma linha própria), com o resultado marcado por
 * SQL (`signed`: concluído; `rejected`: recusado; senão, enviado e ainda não assinado) e ligado ao contrato pela fila.
 */
const addPerson = async ({ key, contractId, cpf, name, outcome }) => {
  const file = path.join(fx.dir, `${key}.pdf`);

  writeFileSync(file, textPdfBuffer([`Contrato de teste ${RUN}`, `Documento ${key}`]));

  const email = `assinados-${key}-${RUN}@revalle.com.br`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email, name }], pdf: file, title: `[TESTE] assinado ${key} ${RUN}` }),
  );

  assert.equal(created.status, 200, created.text);

  const envelopeId = created.id;
  const recipientId = Number(db(`select id from "Recipient" where "envelopeId" = ${sqlText(envelopeId)} limit 1`));
  const envelopeStatus = outcome === 'signed' ? 'COMPLETED' : outcome === 'rejected' ? 'REJECTED' : 'PENDING';
  const signingStatus = outcome === 'signed' ? 'SIGNED' : outcome === 'rejected' ? 'REJECTED' : 'NOT_SIGNED';

  db(
    `update "Envelope" set status = '${envelopeStatus}'${outcome === 'signed' ? ', "completedAt" = now()' : ''} where id = ${sqlText(envelopeId)}`,
  );
  db(
    `update "Recipient" set "signingStatus" = '${signingStatus}', "sendStatus" = 'SENT'${outcome === 'pending' ? '' : ', "signedAt" = now()'} where id = ${recipientId}`,
  );

  const queueId = `cc-assin-${key}-${RUN}`;

  db(
    `insert into "RevalleBulkSendQueue" (id, "envelopeId", "recipientId", email, "contractId", status, cpf, name, "sentAt", "updatedAt")
     values (${sqlText(queueId)}, ${sqlText(envelopeId)}, ${recipientId}, ${sqlText(email)}, ${sqlText(contractId)}, 'SENT', '${cpf}', ${sqlText(name)}, now(), now())`,
  );

  fx.envelopeIds.push(envelopeId);
  fx.rows[key] = { queueId, envelopeId };
};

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

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.adminId = Number(db(`select id from "User" where lower(email) = lower('${admin.email}')`));
  fx.dir = mkdtempSync(path.join(tmpdir(), 'revsign-assinados-'));
  fx.envelopeIds = [];

  // As 7 unidades (o nome é a chave do RH) e a pessoa 20, com a unidade "RV-AL" como na base real.
  await ensureStandardTeams(fx.adminCookie);
  runHrSeedBlock('contrato-empresa');

  fx.contractA = `cc-assin-a-${RUN}`;
  fx.contractB = `cc-assin-b-${RUN}`;
  fx.titleA = `[TESTE] Assinados ${RUN}`;
  insertContract(fx.contractA, fx.titleA, 'SENDING');
  insertContract(fx.contractB, `[TESTE] Assinados outro ${RUN}`, 'SENDING');

  const A = fx.contractA;

  await addPerson({ key: 'maria', contractId: A, cpf: MARIA, name: 'Maria Teste da Silva', outcome: 'signed' });
  await addPerson({ key: 'rep1', contractId: A, cpf: MARIA, name: 'Pessoa Repetida', outcome: 'signed' });
  await addPerson({ key: 'rep2', contractId: A, cpf: MARIA, name: 'Pessoa Repetida', outcome: 'signed' });
  await addPerson({
    key: 'fernando',
    contractId: A,
    cpf: FERNANDO,
    name: 'Fernando: Ensaio/Barbosa',
    outcome: 'signed',
  });
  await addPerson({ key: 'joao', contractId: A, cpf: JOAO, name: 'João Exemplo Pereira', outcome: 'signed' });
  await addPerson({
    key: 'codigo',
    contractId: A,
    cpf: EMPRESA_CODIGO,
    name: 'Teste Empresa Codigo',
    outcome: 'signed',
  });
  await addPerson({ key: 'fora', contractId: A, cpf: FORA_DO_RH, name: 'Pessoa Fora do RH', outcome: 'signed' });
  await addPerson({ key: 'pendente', contractId: A, cpf: BEATRIZ, name: 'Beatriz Modelo Andrade', outcome: 'pending' });
  await addPerson({ key: 'recusou', contractId: A, cpf: CARLOS, name: 'Carlos Simulado Lima', outcome: 'rejected' });
  await addPerson({ key: 'outro', contractId: fx.contractB, cpf: MARIA, name: 'Maria do Outro', outcome: 'signed' });

  // O Departamento Pessoal acompanha só o contrato A; o Financeiro não acompanha nada.
  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );
  const dp = await createConfirmedAccount({ email: `assin-dp-${RUN}@revalle.com.br`, name: 'Pessoa do DP', password });
  const fin = await createConfirmedAccount({
    email: `assin-fin-${RUN}@revalle.com.br`,
    name: 'Pessoa do Fin',
    password,
  });

  await putInUnitTeam(dp.id, juazeiro, 'Departamento Pessoal');
  await putInUnitTeam(fin.id, juazeiro, 'Financeiro');

  const saved = await page(
    'mutation',
    'setTrackingTeams',
    { contractId: A, standardTeamIds: [standardTeamId('Departamento Pessoal')] },
    fx.adminCookie,
  );

  assert.equal(saved.status, 200, saved.text);

  fx.dpCookie = dp.cookie;
  fx.dpId = dp.id;
  fx.finCookie = fin.cookie;
  fx.finId = fin.id;
  fx.accounts = [dp.id, fin.id];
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

  if (fx.envelopeIds?.length) {
    cleanupSigned(`delete from "Envelope" where id in (${fx.envelopeIds.map(sqlText).join(',')})`);
  }

  // As contas de teste saem dos times e das organizações (o resto da stack não as vê mais).
  if (fx.accounts?.length) {
    cleanup(`delete from "OrganisationMember" where "userId" in (${fx.accounts.join(',')})`);
  }

  if (fx.dir) {
    rmSync(fx.dir, { recursive: true, force: true });
  }
});

/** Registros de quem não devia abrir nada (DP e Financeiro) ou do contrato B. */
const deniedLogCount = () =>
  Number(
    db(
      `select count(*) from "RevalleContentAccessLog" where "actorId" in (${fx.dpId}, ${fx.finId}) or detail like '%${fx.contractB}%'`,
    ),
  );

sessionTest('o admin abre o PDF assinado de uma pessoa (inline, sem cache) e o registro fica sem CPF', async () => {
  const { queueId, envelopeId } = fx.rows.maria;
  const res = await get(viewPath(fx.contractA, queueId), fx.adminCookie);

  assert.equal(res.status, 200, res.bytes.toString('utf8'));
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(res.headers.get('content-disposition') ?? '', /^inline; filename="Maria Teste da Silva\.pdf"/);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');

  fx.mariaSha = sha(res.bytes);

  const logged = db(
    `select kind || '|' || coalesce("envelopeId", '') || '|' || coalesce(detail, '') from "RevalleContentAccessLog"
     where "actorId" = ${fx.adminId} and "envelopeId" = ${sqlText(envelopeId)} order by "createdAt" desc limit 1`,
  );

  assert.match(logged, new RegExp(`^VIEW\\|${envelopeId}\\|.*${fx.contractA}.*Ver assinado`));
});

sessionTest('o Departamento Pessoal (time que acompanha) também abre', async () => {
  const res = await get(viewPath(fx.contractA, fx.rows.fernando.queueId), fx.dpCookie);

  assert.equal(res.status, 200, res.bytes.toString('utf8'));
  assert.equal(res.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  // Nome limpo para o Windows.
  assert.match(res.headers.get('content-disposition') ?? '', /filename="Fernando Ensaio Barbosa\.pdf"/);
  assert.equal(
    db(
      `select count(*) from "RevalleContentAccessLog" where "actorId" = ${fx.dpId} and kind = 'VIEW' and "envelopeId" = ${sqlText(fx.rows.fernando.envelopeId)}`,
    ),
    '1',
  );
});

sessionTest('quem não acompanha recebe 403; o DP recebe 403 no contrato que o time dele não acompanha', async () => {
  const before = deniedLogCount();

  // Financeiro: nada deste contrato.
  assert.equal((await get(viewPath(fx.contractA, fx.rows.maria.queueId), fx.finCookie)).status, 403);
  assert.equal((await get(zipPath(fx.contractA), fx.finCookie)).status, 403);
  assert.equal((await get(zipPath(fx.contractA, 'Juazeiro'), fx.finCookie)).status, 403);
  assert.equal((await page('query', 'signedUnits', { contractId: fx.contractA }, fx.finCookie)).status, 403);

  // DP: o contrato B não é do time dele.
  assert.equal((await get(viewPath(fx.contractB, fx.rows.outro.queueId), fx.dpCookie)).status, 403);
  assert.equal((await get(zipPath(fx.contractB), fx.dpCookie)).status, 403);
  assert.equal((await page('query', 'signedUnits', { contractId: fx.contractB }, fx.dpCookie)).status, 403);
  // Nem a pessoa do B pelo endereço do A (a pessoa não é do contrato).
  assert.equal((await get(viewPath(fx.contractA, fx.rows.outro.queueId), fx.dpCookie)).status, 404);

  // Sem sessão: a página de login.
  const anonymous = await get(viewPath(fx.contractA, fx.rows.maria.queueId), '');

  assert.equal(anonymous.status, 302);
  assert.match(anonymous.headers.get('location') ?? '', /\/signin/);

  // Nada recusado fica registrado.
  assert.equal(deniedLogCount(), before);
});

sessionTest('quem ainda não assinou, quem recusou e a pessoa de outro contrato: 404', async () => {
  assert.equal((await get(viewPath(fx.contractA, fx.rows.pendente.queueId), fx.adminCookie)).status, 404);
  assert.equal((await get(viewPath(fx.contractA, fx.rows.recusou.queueId), fx.adminCookie)).status, 404);
  assert.equal((await get(viewPath(fx.contractA, fx.rows.outro.queueId), fx.adminCookie)).status, 404);
  assert.equal((await get(viewPath(fx.contractA, 'nao-existe'), fx.adminCookie)).status, 404);
  assert.equal((await get(viewPath(`nao-existe-${RUN}`, fx.rows.maria.queueId), fx.adminCookie)).status, 404);
});

sessionTest('a tabela marca quem tem "Ver assinado"', async () => {
  const rows = await page(
    'query',
    'rows',
    { contractId: fx.contractA, filter: 'ALL', page: 1, perPage: 50 },
    fx.dpCookie,
  );

  assert.equal(rows.status, 200, rows.text);

  const byQueue = new Map(data(rows).rows.map((row) => [row.queueId, row.canViewSigned]));

  for (const key of ['maria', 'rep1', 'rep2', 'fernando', 'joao', 'codigo', 'fora']) {
    assert.equal(byQueue.get(fx.rows[key].queueId), true, key);
  }

  assert.equal(byQueue.get(fx.rows.pendente.queueId), false);
  assert.equal(byQueue.get(fx.rows.recusou.queueId), false);
  // A tabela continua com o CPF mascarado.
  assert.ok(!rows.text.includes(MARIA));
});

sessionTest('as unidades com assinados, pela unidade do RH de cada pessoa', async () => {
  const res = await page('query', 'signedUnits', { contractId: fx.contractA }, fx.dpCookie);

  assert.equal(res.status, 200, res.text);
  assert.deepEqual(data(res), {
    total: 7,
    units: [
      { unit: 'Juazeiro', count: 3 },
      { unit: 'Petrolina', count: 1 },
      { unit: 'Alagoinhas', count: 1 },
      { unit: 'Serrinha', count: 1 },
      { unit: 'Sem unidade', count: 1 },
    ],
  });

  fx.units = data(res).units;
});

const readZip = (res) => {
  assert.equal(res.status, 200, res.bytes.toString('utf8'));
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');

  return unzipSync(new Uint8Array(res.bytes));
};

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date())
    .slice(0, 10);

sessionTest('o .zip de uma unidade traz só as pessoas dela, com nomes únicos', async () => {
  const res = await get(zipPath(fx.contractA, 'Juazeiro'), fx.dpCookie);
  const files = readZip(res);

  assert.deepEqual(Object.keys(files).sort(), [
    'Juazeiro/Maria Teste da Silva.pdf',
    'Juazeiro/Pessoa Repetida (2).pdf',
    'Juazeiro/Pessoa Repetida.pdf',
  ]);

  for (const bytes of Object.values(files)) {
    assert.equal(Buffer.from(bytes.subarray(0, 5)).toString('latin1'), '%PDF-');
  }

  // O mesmo arquivo do "Ver assinado".
  assert.equal(sha(files['Juazeiro/Maria Teste da Silva.pdf']), fx.mariaSha);

  const slug = `teste-assinados-${RUN}`.toLowerCase();

  assert.equal(
    res.headers.get('content-disposition'),
    `attachment; filename="assinados-${slug}-juazeiro-${today()}.zip"`,
  );

  // Sem diferença de maiúsculas e acento no filtro.
  assert.equal(Object.keys(readZip(await get(zipPath(fx.contractA, 'JUAZEIRO'), fx.adminCookie))).length, 3);

  const logged = db(
    `select detail from "RevalleContentAccessLog" where "actorId" = ${fx.dpId} and kind = 'DOWNLOAD' order by "createdAt" desc limit 1`,
  );

  assert.match(logged, new RegExp(`${fx.contractA}.*Juazeiro, 3 arquivos`));
});

sessionTest('o .zip de todas tem uma pasta por unidade e bate com as contagens', async () => {
  const res = await get(zipPath(fx.contractA), fx.adminCookie);
  const files = readZip(res);
  const names = Object.keys(files);

  assert.equal(names.length, 7);
  assert.ok(names.includes('Serrinha/Fernando Ensaio Barbosa.pdf'), names.join(', '));
  assert.ok(names.includes('Petrolina/João Exemplo Pereira.pdf'), names.join(', '));
  assert.ok(names.includes('Alagoinhas/Teste Empresa Codigo.pdf'), names.join(', '));
  assert.ok(names.includes('Sem unidade/Pessoa Fora do RH.pdf'), names.join(', '));
  assert.match(res.headers.get('content-disposition') ?? '', /-todas-\d{4}-\d{2}-\d{2}\.zip"$/);

  const perFolder = new Map();

  for (const name of names) {
    const folder = name.split('/')[0];

    perFolder.set(folder, (perFolder.get(folder) ?? 0) + 1);
  }

  assert.deepEqual(
    [...perFolder.entries()].map(([unit, count]) => ({ unit, count })),
    fx.units,
  );

  // Cada unidade sozinha tem o mesmo número da contagem.
  for (const { unit, count } of fx.units) {
    assert.equal(Object.keys(readZip(await get(zipPath(fx.contractA, unit), fx.adminCookie))).length, count, unit);
  }

  // Nenhum nome de arquivo leva CPF ou e-mail.
  for (const name of names) {
    assert.ok(!/\d{11}|@/.test(name), name);
  }

  const logged = db(
    `select detail from "RevalleContentAccessLog" where "actorId" = ${fx.adminId} and kind = 'DOWNLOAD' and detail like '%${fx.contractA}%todas as unidades%' order by "createdAt" desc limit 1`,
  );

  assert.match(logged, /todas as unidades, 7 arquivos/);
});

sessionTest('unidade sem assinado: 404', async () => {
  assert.equal((await get(zipPath(fx.contractA, 'Bonfim'), fx.adminCookie)).status, 404);
  assert.equal((await get(zipPath(`nao-existe-${RUN}`), fx.adminCookie)).status, 404);
});

sessionTest('os registros do contrato não trazem CPF', async () => {
  const envelopes = Object.values(fx.rows)
    .map((row) => sqlText(row.envelopeId))
    .join(',');
  const logs = db(
    `select concat_ws('|', "actorName", "actorEmail", "envelopeTitle", "itemTitle", "targetName", "targetEmail", detail)
     from "RevalleContentAccessLog" where "envelopeId" in (${envelopes}) or detail like '%${fx.contractA}%'`,
  );

  assert.ok(logs.length > 0, 'nenhum registro');

  for (const cpf of ALL_CPFS) {
    const formatted = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;

    assert.ok(!logs.includes(cpf) && !logs.includes(formatted), 'CPF no registro de acesso');
  }
});
