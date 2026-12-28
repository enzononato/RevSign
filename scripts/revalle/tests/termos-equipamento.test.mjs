// v.51: página "Termos de equipamento" (os termos do Patrimônio). Roda contra a stack local.
//   - quem não é admin nem está num time liberado: sem o item no menu, a lista, o PDF e a planilha dão 403 (a página
//     volta para o início); quem não é admin não escolhe os times (403);
//   - o admin libera o Departamento Pessoal: quem está nele (numa unidade qualquer) vê o item no menu e a lista dos termos
//     (de todas as revendas), filtra por tipo e situação e busca pelo nome; quem está em outro time continua sem acesso;
//   - "Ver assinado": termo não assinado = 404; assinado = o PDF, com um registro novo em "Acessos ao conteúdo";
//   - "Baixar situação": o cabeçalho certo e nenhum CPF;
//   - o admin tira o time: o acesso acaba na hora.
//
// Montagem: os envelopes pela API (sem distribuir) e a ligação com o Patrimônio e a situação por SQL (como em
// collaborator-contract-change-email). CPFs fictícios de revalle/colaboradores/dev-seed.sql.
//
// Sessão do admin: REVSIGN_ADMIN_* (rsadmin, ADMIN), de bootstrap-creds.mjs. Nunca imprime CPF, senha nem token.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import {
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  dbWithoutProofLock,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  textPdfBuffer,
  trpcAs,
} from './helpers.mjs';

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `Termos-${RUN}-Senha1`;
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const MARIA = '39053344705';
const JOAO = '52871936455';

const fx = { envelopeIds: [], accounts: [] };
const data = (res) => res.body?.result?.data?.json;
const termos = (kind, procedure, input, cookie) => trpcAs(cookie, kind, `revalle.patrimonioTermos.${procedure}`, input);
const sqlText = (value) => `'${String(value).replaceAll("'", "''")}'`;

const sessionTest = (name, fn) =>
  test(name, { timeout: 240_000 }, async (t) => {
    if (!fx.ready) {
      t.skip('credenciais não informadas (REVSIGN_ADMIN_* e REVSIGN_API_TOKEN)');

      return;
    }

    await fn(t);
  });

const get = (urlPath, cookie) =>
  fetchIdempotent(`${BASE_URL}${urlPath}`, { headers: { Cookie: cookie }, redirect: 'manual' }, async (res) => ({
    status: res.status,
    location: res.headers.get('location'),
    type: res.headers.get('content-type'),
    body: Buffer.from(await res.arrayBuffer()),
  }));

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

/** Um termo do Patrimônio: envelope pela API, ligação e situação por SQL. */
const addTermo = async ({ key, kind, name, cpf, state }) => {
  const file = path.join(fx.dir, `${key}.pdf`);

  writeFileSync(file, textPdfBuffer([`Termos de equipamento, teste ${RUN}`, `Termo ${key}`]));

  const email = `termo-${key}-${RUN}@gmail.com`;
  const title = `[TESTE] termo ${key} ${RUN}`;
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({ recipients: [{ email, name }], pdf: file, title }),
  );

  assert.equal(created.status, 200, created.text);
  fx.envelopeIds.push(created.id);

  const id = sqlText(created.id);
  const envelopeStatus = { pending: 'PENDING', signed: 'COMPLETED', cancelled: 'CANCELLED' }[state];
  const signing = state === 'signed' ? 'SIGNED' : 'NOT_SIGNED';

  db(
    `update "Envelope" set status = '${envelopeStatus}'${state === 'signed' ? ', "completedAt" = now()' : ''} where id = ${id}`,
  );
  db(
    `update "Recipient" set "signingStatus" = '${signing}', "sendStatus" = 'SENT', "sentAt" = now() - interval '1 hour'${state === 'signed' ? ', "signedAt" = now()' : ''} where "envelopeId" = ${id}`,
  );
  db(
    `insert into "RevallePatrimonioTermo" ("envelopeId", "externalId", "activeExternalId", kind, "signerCpf"${state === 'cancelled' ? ', "cancelledAt", "cancelReason"' : ''})
     values (${id}, ${sqlText(`PAT-${key}-${RUN}`)}, ${state === 'pending' ? sqlText(`PAT-${key}-${RUN}`) : 'null'}, '${kind}', '${cpf}'${state === 'cancelled' ? `, now(), 'Equipamento trocado'` : ''})`,
  );

  return { termoId: created.id, title, email };
};

before(async () => {
  if (!admin.email || !admin.password || !process.env.REVSIGN_API_TOKEN) {
    return;
  }

  fx.dir = mkdtempSync(path.join(tmpdir(), 'termos-equip-'));
  fx.adminCookie = await signIn(admin.email, admin.password);
  fx.dpId = standardTeamId('Departamento Pessoal');
  assert.ok(fx.dpId, 'times padrão criados (bootstrap-creds.mjs)');

  // O estado de antes (outra rodada pode ter liberado times): volta no fim.
  fx.previousViewerTeams = db(
    `select coalesce(string_agg("standardTeamId", ','), '') from "RevallePatrimonioViewerTeam"`,
  )
    .split(',')
    .filter(Boolean);
  db(`delete from "RevallePatrimonioViewerTeam"`);

  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );

  const dp = await createConfirmedAccount({ email: `termos-dp-${RUN}@revalle.com.br`, name: 'Pessoa do DP', password });
  const fin = await createConfirmedAccount({
    email: `termos-fin-${RUN}@revalle.com.br`,
    name: 'Pessoa do Fin',
    password,
  });

  await putInUnitTeam(dp.id, juazeiro, 'Departamento Pessoal');
  await putInUnitTeam(fin.id, juazeiro, 'Financeiro');
  fx.dpCookie = dp.cookie;
  fx.finCookie = fin.cookie;
  fx.dpId_user = dp.id;
  fx.accounts = [dp.id, fin.id];

  fx.pending = await addTermo({
    key: 'pend',
    kind: 'ENTREGA',
    name: `Ana Pendente ${RUN}`,
    cpf: MARIA,
    state: 'pending',
  });
  fx.signed = await addTermo({
    key: 'assin',
    kind: 'DEVOLUCAO',
    name: `Bruno Assinou ${RUN}`,
    cpf: JOAO,
    state: 'signed',
  });
  fx.cancelled = await addTermo({
    key: 'canc',
    kind: 'ENTREGA',
    name: `Conceição Cancelada ${RUN}`,
    cpf: MARIA,
    state: 'cancelled',
  });
  fx.ready = true;
});

after(() => {
  if (fx.envelopeIds.length) {
    dbWithoutProofLock(`delete from "Envelope" where id in (${fx.envelopeIds.map(sqlText).join(',')})`);
  }

  if (fx.accounts.length) {
    db(`delete from "OrganisationMember" where "userId" in (${fx.accounts.join(',')})`);
  }

  if (fx.previousViewerTeams) {
    db(`delete from "RevallePatrimonioViewerTeam"`);

    for (const id of fx.previousViewerTeams) {
      db(`insert into "RevallePatrimonioViewerTeam" ("standardTeamId") values (${sqlText(id)}) on conflict do nothing`);
    }
  }

  if (fx.dir) {
    rmSync(fx.dir, { recursive: true, force: true });
  }
});

const find = (cookie, input = {}) => termos('query', 'find', { query: RUN, ...input }, cookie);

sessionTest('antes de liberar: o DP não vê nada e quem não é admin não escolhe os times', async () => {
  assert.equal((await find(fx.dpCookie)).status, 403);
  assert.equal((await termos('query', 'viewerTeams', undefined, fx.dpCookie)).status, 403);
  assert.equal((await get(`/termos-equipamento/${fx.signed.termoId}/assinado`, fx.dpCookie)).status, 403);
  assert.equal((await get('/termos-equipamento/situacao.csv', fx.dpCookie)).status, 403);

  const home = await get('/termos-equipamento', fx.dpCookie);

  assert.equal(home.status, 302);

  const set = await termos('mutation', 'setViewerTeams', { standardTeamIds: [fx.dpId] }, fx.dpCookie);

  assert.equal(set.status, 403, set.text);
  assert.equal(db(`select count(*) from "RevallePatrimonioViewerTeam"`), '0');

  const docs = await get('/notas-fiscais', fx.dpCookie);

  assert.ok(!docs.body.toString().includes('href="/termos-equipamento"'), 'sem o item no menu');
});

sessionTest('o admin vê a lista e escolhe os times; time fora da lista é recusado', async () => {
  const teams = data(await termos('query', 'viewerTeams', undefined, fx.adminCookie));

  assert.equal(teams.canManage, true);
  assert.deepEqual(teams.teams, []);
  assert.ok(teams.standardTeams.some((team) => team.id === fx.dpId));

  const bad = await termos('mutation', 'setViewerTeams', { standardTeamIds: ['nao-existe'] }, fx.adminCookie);

  assert.equal(bad.status, 400, bad.text);

  const set = await termos('mutation', 'setViewerTeams', { standardTeamIds: [fx.dpId] }, fx.adminCookie);

  assert.equal(set.status, 200, set.text);
  assert.deepEqual(
    data(set).teams.map((team) => team.name),
    ['Departamento Pessoal'],
  );

  const list = data(await find(fx.adminCookie));

  assert.equal(list.total, 3);
});

sessionTest('o DP vê os termos, filtra e busca; o Financeiro continua sem acesso', async () => {
  const all = data(await find(fx.dpCookie));

  assert.equal(all.total, 3);

  const byId = Object.fromEntries(all.rows.map((row) => [row.termoId, row]));

  assert.equal(byId[fx.pending.termoId].status, 'PENDING');
  assert.equal(byId[fx.pending.termoId].kind, 'ENTREGA');
  assert.equal(byId[fx.signed.termoId].status, 'SIGNED');
  assert.ok(byId[fx.signed.termoId].signedAt);
  assert.equal(byId[fx.cancelled.termoId].status, 'CANCELLED');
  assert.equal(byId[fx.cancelled.termoId].reason, 'Equipamento trocado');
  assert.ok(!JSON.stringify(all).includes(MARIA) && !JSON.stringify(all).includes(JOAO), 'nunca CPF');

  const returns = data(await find(fx.dpCookie, { kind: 'DEVOLUCAO' }));

  assert.deepEqual(
    returns.rows.map((row) => row.termoId),
    [fx.signed.termoId],
  );

  const pending = data(await find(fx.dpCookie, { status: 'PENDING' }));

  assert.deepEqual(
    pending.rows.map((row) => row.termoId),
    [fx.pending.termoId],
  );

  // Sem acento e sem maiúscula: "conceicao" acha "Conceição".
  const byName = data(await termos('query', 'find', { query: `CONCEICAO cancelada ${RUN}` }, fx.dpCookie));

  assert.deepEqual(
    byName.rows.map((row) => row.termoId),
    [fx.cancelled.termoId],
  );

  // `_` e `%` valem como letras, não como coringa.
  const wildcard = data(await termos('query', 'find', { query: `${RUN.slice(0, -1)}_` }, fx.dpCookie));

  assert.equal(wildcard.total, 0);
  assert.equal(data(await termos('query', 'find', { query: '%' }, fx.dpCookie)).total, 0);

  const teams = data(await termos('query', 'viewerTeams', undefined, fx.dpCookie));

  assert.equal(teams.canManage, false);
  assert.deepEqual(teams.standardTeams, []);

  const pageRes = await get('/termos-equipamento', fx.dpCookie);

  assert.equal(pageRes.status, 200);
  assert.ok(pageRes.body.toString().includes('href="/termos-equipamento"'), 'item no menu');

  assert.equal((await find(fx.finCookie)).status, 403);
});

sessionTest('Ver assinado: pendente = 404; assinado = PDF registrado em Acessos ao conteúdo', async () => {
  const notSigned = await get(`/termos-equipamento/${fx.pending.termoId}/assinado`, fx.dpCookie);

  assert.equal(notSigned.status, 404);

  const countLogs = () =>
    Number(
      db(
        `select count(*) from "RevalleContentAccessLog" where "envelopeId" = ${sqlText(fx.signed.termoId)} and kind = 'VIEW' and "actorId" = ${fx.dpId_user}`,
      ),
    );
  const beforeLogs = countLogs();
  const pdf = await get(`/termos-equipamento/${fx.signed.termoId}/assinado`, fx.dpCookie);

  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.equal(countLogs(), beforeLogs + 1);
});

sessionTest('Baixar situação: cabeçalho certo, filtros e nenhum CPF', async () => {
  const csv = await get(`/termos-equipamento/situacao.csv?q=${RUN}&tipo=ENTREGA`, fx.dpCookie);

  assert.equal(csv.status, 200);
  assert.match(csv.type, /text\/csv/);

  const text = csv.body.toString('utf8').replace(/^\uFEFF/, '');
  const lines = text.trim().split('\r\n');

  assert.equal(lines[0], 'tipo;titulo;colaborador;email;enviado_em;situacao;assinado_em;motivo');
  assert.equal(lines.length, 3, 'só os dois empréstimos');
  assert.ok(
    lines.every((line) => !line.includes(MARIA) && !line.includes(JOAO)),
    'nunca CPF',
  );
  assert.ok(lines.some((line) => line.includes('Cancelado') && line.includes('Equipamento trocado')));
});

sessionTest('o admin tira o time: o acesso acaba na hora', async () => {
  const set = await termos('mutation', 'setViewerTeams', { standardTeamIds: [] }, fx.adminCookie);

  assert.equal(set.status, 200, set.text);
  assert.equal((await find(fx.dpCookie)).status, 403);
  assert.equal((await get(`/termos-equipamento/${fx.signed.termoId}/assinado`, fx.dpCookie)).status, 403);
});
