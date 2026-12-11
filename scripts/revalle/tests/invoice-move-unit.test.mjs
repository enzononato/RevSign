// v.30: "Mudar de unidade" na página da nota (`revalle.invoice.{moveUnitOptions,moveUnit}`) e "Levar também as notas"
// no Editar da página Pessoas (`revalle.people.sentInvoices` e `revalle.people.save` com `moveSentInvoices`).
//   - quem não é admin: 403; sem sessão: 401 (as três rotas);
//   - destino time pessoal (400 PERSONAL_SPACE_LOCKED) ou time de organização que não é unidade (400
//     REVALLE_MOVE_TARGET_NOT_UNIT) e modelo (400 REVALLE_MOVE_TEMPLATE): recusados, nada sai do lugar;
//   - o admin muda a nota de A para B: a nota e a versão anterior (escondida) vão juntas, sem pasta, com um evento
//     REVALLE_MOVED_TO_UNIT cada (unidade de origem, destino, motivo e quem moveu); o Financeiro de B passa a ver a nota
//     (lista e página) e o de A recebe 404 na página e não a vê na lista; mudar de novo para o mesmo time não faz nada;
//   - Pessoas: `sentInvoices` conta as notas que a pessoa enviou por outras unidades (a do admin do sistema, nunca);
//     salvar com a principal trocada e `moveSentInvoices` false deixa a nota onde está; com true, ela vai para o time
//     da unidade principal, com o evento.
//   - causa do erro da produção (v.27): com um documento do representante gravado (`RevalleCollaboratorContract`), levar
//     o espaço pessoal de UMA pessoa levava o de todo mundo para o time dela. Agora o documento pessoal de outra conta
//     fica onde está;
//   - destino estrito: com a unidade principal sem time da pessoa (e um time em outra unidade), o documento do espaço
//     pessoal não sai e a prévia de "Organizar pelo RH" conta a pessoa como NO_TEAM_IN_PRIMARY (só lê);
//   - Pessoas: a nota enviada parada em outra unidade põe a pessoa em "Diferenças com o RH".
//
// O contrato de teste (só a linha, com um id de representante que não existe) é apagado no fim.
//
// Montagem (como `units-finance-scope`): o admin cria as organizações e os times pelas rotas do upstream; só a marca de
// unidade (`RevalleUnit`), o escopo, o time e o dono do envelope e a ligação das versões são gravados por SQL. As notas
// saem pela API (REVSIGN_API_TOKEN), vão ao time da unidade A e o admin as marca como nota fiscal.
//
// Sessões: REVSIGN_USER_* (usuário comum) e REVSIGN_ADMIN_* (admin). As contas desta suíte nascem pelo cadastro.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import './account-autologin.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  disableLegacyUnitScope,
  distribute,
  ensureInvoiceAccounts,
  fetchIdempotent,
  retryCreateOnStaleSocket,
  signIn,
  trpcAs,
} from './helpers.mjs';

disableLegacyUnitScope();

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };
const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Mover-${RUN}-Senha1`;
const REASON = 'Nota da unidade B enviada pelo time de A.';

const data = (res) => res.body?.result?.data?.json;

let userCookie;
let adminCookie;
let adminId;
let finA;
let finB;
let sender;
let outsideTeamId;
let contractRowId;
const units = {};
const docs = {};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());

const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const errorCode = (res) => res.body?.error?.json?.data?.code ?? res.body?.error?.json?.message;

const TEAM_NAME = 'Vendas';

const createOrganisation = async (label, { unit }) => {
  const name = `Mover ${label} ${RUN}`;
  const created = await trpcAs(adminCookie, 'mutation', 'organisation.create', { name });

  assert.equal(created.status, 200, created.text);

  const organisationId = db(`select id from "Organisation" where name = '${name}' order by "createdAt" desc limit 1`);
  const teamUrl = `mover-${label.toLowerCase()}-${RUN}`;
  const team = await trpcAs(adminCookie, 'mutation', 'team.create', {
    organisationId,
    // v.32: um time padrão, com o mesmo nome em cada unidade (o servidor recusa o resto).
    teamName: TEAM_NAME,
    teamUrl,
    inheritMembers: true,
  });

  assert.equal(team.status, 200, team.text);

  if (unit) {
    db(
      `insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE MOVER ${label} ${RUN}')`,
    );
  }

  return {
    organisationId,
    name,
    teamName: TEAM_NAME,
    teamId: Number(db(`select id from "Team" where url = '${teamUrl}'`)),
  };
};

const personalTeamOf = (userId) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o.type = 'PERSONAL' and o."ownerUserId" = ${userId} order by t.id limit 1`,
    ),
  );

// Nota enviada pela API, levada ao time da unidade A e marcada pelo admin. `ownerId`: quem enviou (SQL).
const sendInvoice = async (label, { ownerId } = {}) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `mover-${label}-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE NF] mover ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);
  await distribute(created.id);

  db(`update "Envelope" set "teamId" = ${units.A.teamId} where id = '${created.id}'`);

  const marked = await trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: created.id });

  assert.equal(marked.status, 200, marked.text);

  if (ownerId) {
    db(`update "Envelope" set "userId" = ${ownerId} where id = '${created.id}'`);
  }

  return created.id;
};

const envelopeRow = (id) => {
  const [teamId, folderId] = db(`select "teamId" || '|' || coalesce("folderId", '') from "Envelope" where id = '${id}'`)
    .split('|')
    .map((value) => value.trim());

  return { teamId: Number(teamId), folderId: folderId || null };
};

const movedEvents = (id) =>
  JSON.parse(
    db(
      `select coalesce(json_agg(json_build_object('data', data, 'userId', "userId") order by "createdAt"), '[]') from "DocumentAuditLog" where "envelopeId" = '${id}' and type = 'REVALLE_MOVED_TO_UNIT'`,
    ),
  );

const listIds = async (cookie) => {
  const res = await trpcAs(cookie, 'query', 'revalle.invoice.find', { from: today(), perPage: 100 });

  assert.equal(res.status, 200, res.text);

  return new Set(data(res).data.map((row) => row.id));
};

const pageStatus = (cookie, envelopeId) =>
  fetchIdempotent(`${BASE_URL}/notas-fiscais/${envelopeId}`, { headers: { Cookie: cookie } }, (res) => res.status);

const moveUnit = (cookie, input) => trpcAs(cookie, 'mutation', 'revalle.invoice.moveUnit', input);

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie || !adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn();
  });

before(async () => {
  if (!user.email || !user.password || !admin.email || !admin.password) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
  adminCookie = await signIn(admin.email, admin.password);
  adminId = Number(db(`select id from "User" where email = '${admin.email}'`));
  await ensureInvoiceAccounts(adminCookie);

  units.A = await createOrganisation('A', { unit: true });
  units.B = await createOrganisation('B', { unit: true });
  outsideTeamId = (await createOrganisation('Fora', { unit: false })).teamId;

  finA = await createConfirmedAccount({
    email: `mover-fin-a-${RUN}@revalle.com.br`,
    name: 'Mover Fin A',
    password: PASSWORD,
  });
  finB = await createConfirmedAccount({
    email: `mover-fin-b-${RUN}@revalle.com.br`,
    name: 'Mover Fin B',
    password: PASSWORD,
  });
  sender = await createConfirmedAccount({
    email: `mover-envia-${RUN}@revalle.com.br`,
    name: 'Mover Envia',
    password: PASSWORD,
  });

  for (const account of [finA, finB]) {
    const finance = await trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', {
      userId: account.id,
      member: true,
    });

    assert.equal(finance.status, 200, finance.text);
  }

  db(
    `insert into "RevalleUnitScope" ("userId", "organisationId") values (${finA.id}, '${units.A.organisationId}'), (${finB.id}, '${units.B.organisationId}')`,
  );

  // A pessoa que envia fica na unidade A (principal), pelo Editar.
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
      userId: sender.id,
      primaryOrganisationId: units.A.organisationId,
      units: [{ organisationId: units.A.organisationId, teams: [{ teamId: units.A.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

  // Uma nota com duas versões: a v1 substituída e escondida, a v2 a atual, as duas em A (a v1 numa pasta).
  docs.v1 = await sendInvoice('v1');
  docs.v2 = await sendInvoice('v2');
  db(
    `update "RevalleInvoiceClassification" set "supersededByEnvelopeId" = '${docs.v2}', "financeStatus" = 'SUPERSEDED', "supersededAt" = now() where "envelopeId" = '${docs.v1}'`,
  );
  db(
    `update "RevalleInvoiceClassification" set "previousEnvelopeId" = '${docs.v1}', version = 2 where "envelopeId" = '${docs.v2}'`,
  );

  const folderId = `rsmovf_${RUN}`;

  db(
    `insert into "Folder" (id, name, "userId", "teamId", type) values ('${folderId}', 'Pasta mover', ${adminId}, ${units.A.teamId}, 'DOCUMENT')`,
  );
  db(`update "Envelope" set "deletedAt" = now(), "folderId" = '${folderId}' where id = '${docs.v1}'`);

  // A nota que a pessoa enviou pelo time de A.
  docs.sent = await sendInvoice('enviada', { ownerId: sender.id });

  const template = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `mover-modelo-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE] mover modelo ${RUN}`,
      type: 'TEMPLATE',
    }),
  );

  assert.equal(template.status, 200, template.text);
  docs.template = template.id;
});

sessionTest('quem não é admin: 403; sem sessão: 401', async () => {
  const move = { envelopeId: docs.v2, teamId: units.B.teamId };
  const sent = { userId: sender.id, organisationId: units.B.organisationId };

  assert.equal(
    (await trpcAs(userCookie, 'query', 'revalle.invoice.moveUnitOptions', { envelopeId: docs.v2 })).status,
    403,
  );
  assert.equal((await moveUnit(userCookie, move)).status, 403);
  assert.equal((await moveUnit(finB.cookie, move)).status, 403);
  assert.equal((await trpcAs(userCookie, 'query', 'revalle.people.sentInvoices', sent)).status, 403);

  assert.equal((await trpcAs('', 'query', 'revalle.invoice.moveUnitOptions', { envelopeId: docs.v2 })).status, 401);
  assert.equal((await moveUnit('', move)).status, 401);
  assert.equal((await trpcAs('', 'query', 'revalle.people.sentInvoices', sent)).status, 401);

  assert.equal(envelopeRow(docs.v2).teamId, units.A.teamId, 'a nota saiu de A sem o admin');
});

sessionTest('destino pessoal ou fora das unidades e modelo: recusados', async () => {
  const personal = await moveUnit(adminCookie, { envelopeId: docs.v2, teamId: personalTeamOf(adminId) });

  assert.equal(personal.status, 400, personal.text);
  assert.equal(errorCode(personal), 'PERSONAL_SPACE_LOCKED', personal.text);

  const outside = await moveUnit(adminCookie, { envelopeId: docs.v2, teamId: outsideTeamId });

  assert.equal(outside.status, 400, outside.text);
  assert.equal(errorCode(outside), 'REVALLE_MOVE_TARGET_NOT_UNIT', outside.text);

  const template = await moveUnit(adminCookie, { envelopeId: docs.template, teamId: units.B.teamId });

  assert.equal(template.status, 400, template.text);
  assert.equal(errorCode(template), 'REVALLE_MOVE_TEMPLATE', template.text);

  for (const id of [docs.v1, docs.v2]) {
    assert.equal(envelopeRow(id).teamId, units.A.teamId);
    assert.equal(movedEvents(id).length, 0);
  }
});

sessionTest('o admin muda a nota (com a versão anterior) de A para B; o Financeiro de B vê, o de A não', async () => {
  assert.ok((await listIds(finA.cookie)).has(docs.v2), 'o Financeiro de A não via a nota antes');
  assert.ok(!(await listIds(finB.cookie)).has(docs.v2), 'o Financeiro de B já via a nota');

  const options = await ok(trpcAs(adminCookie, 'query', 'revalle.invoice.moveUnitOptions', { envelopeId: docs.v2 }));

  assert.equal(options.current.unitName, units.A.name);
  assert.equal(options.current.teamName, units.A.teamName);
  assert.equal(options.versionCount, 2);
  assert.equal(options.isSystem, false);
  assert.ok(options.units.some((unit) => unit.organisationId === units.B.organisationId));

  const result = await ok(moveUnit(adminCookie, { envelopeId: docs.v2, teamId: units.B.teamId, reason: REASON }));

  assert.deepEqual(result, { moved: 2, unitName: units.B.name, teamName: units.B.teamName });

  for (const id of [docs.v1, docs.v2]) {
    assert.deepEqual(envelopeRow(id), { teamId: units.B.teamId, folderId: null });

    const events = movedEvents(id);

    assert.equal(events.length, 1, `eventos de ${id}: ${JSON.stringify(events)}`);
    assert.equal(events[0].userId, adminId);
    assert.equal(events[0].data.fromTeamId, units.A.teamId);
    assert.equal(events[0].data.fromUnitName, units.A.name);
    assert.equal(events[0].data.toTeamId, units.B.teamId);
    assert.equal(events[0].data.toUnitName, units.B.name);
    assert.equal(events[0].data.reason, REASON);
    assert.equal(events[0].data.movedByUserId, adminId);
  }

  assert.ok((await listIds(finB.cookie)).has(docs.v2), 'o Financeiro de B não vê a nota levada');
  assert.ok(!(await listIds(finA.cookie)).has(docs.v2), 'o Financeiro de A ainda vê a nota');
  assert.equal(await pageStatus(finB.cookie, docs.v2), 200);
  assert.equal(await pageStatus(finA.cookie, docs.v2), 404);

  // De novo para o mesmo time: nada sai do lugar, nenhum evento a mais.
  const again = await ok(moveUnit(adminCookie, { envelopeId: docs.v1, teamId: units.B.teamId }));

  assert.equal(again.moved, 0);
  assert.equal(movedEvents(docs.v1).length, 1);
});

// Documento enviado pela API e levado por SQL ao espaço pessoal da conta (dono e time), como antes da v.27.
const personalDoc = async (account, label) => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `mover-${label}-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE] mover pessoal ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);
  await distribute(created.id);
  db(
    `update "Envelope" set "teamId" = ${personalTeamOf(account.id)}, "userId" = ${account.id}, "folderId" = null where id = '${created.id}'`,
  );

  return created.id;
};

after(() => {
  if (contractRowId) {
    db(`delete from "RevalleCollaboratorContract" where id = '${contractRowId}'`);
  }
});

sessionTest(
  'levar o espaço pessoal de uma pessoa não leva o de outra (documento do representante gravado)',
  async () => {
    // Um documento do representante gravado: o filtro do espaço pessoal passa a ter `id` (era a causa).
    contractRowId = `rsmovcc_${RUN}`;
    db(
      `insert into "RevalleCollaboratorContract" (id, "createdById", "representativeEnvelopeId", "updatedAt") values ('${contractRowId}', ${adminId}, 'rsmovrep_${RUN}', now())`,
    );

    const bystander = await createConfirmedAccount({
      email: `mover-outra-${RUN}@revalle.com.br`,
      name: 'Mover Outra',
      password: PASSWORD,
    });
    const ownDoc = await personalDoc(sender, 'propria');
    const otherDoc = await personalDoc(bystander, 'outra');

    const saved = await ok(
      trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
        userId: sender.id,
        primaryOrganisationId: units.A.organisationId,
        units: [{ organisationId: units.A.organisationId, teams: [{ teamId: units.A.teamId }] }],
        isFinanceMember: false,
        isAccountingMember: false,
        scopeOrganisationIds: [],
      }),
    );

    assert.equal(saved.moved, 1, JSON.stringify(saved));
    assert.equal(envelopeRow(ownDoc).teamId, units.A.teamId);
    assert.equal(envelopeRow(otherDoc).teamId, personalTeamOf(bystander.id), 'o documento de outra conta foi levado');
    assert.equal(movedEvents(otherDoc).length, 0);
  },
);

sessionTest('destino estrito: sem time na unidade principal, o espaço pessoal não vai para outra unidade', async () => {
  const strict = await createConfirmedAccount({
    email: `mover-estrito-${RUN}@revalle.com.br`,
    name: 'Mover Estrito',
    password: PASSWORD,
  });

  // No time de A (principal A); depois, a principal vira B (como uma escolha do RH) sem time em B.
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
      userId: strict.id,
      primaryOrganisationId: units.A.organisationId,
      units: [{ organisationId: units.A.organisationId, teams: [{ teamId: units.A.teamId }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );

  const doc = await personalDoc(strict, 'estrito');
  const preview = async () => await ok(trpcAs(adminCookie, 'query', 'revalle.people.organizeByHr.preview', undefined));
  const baseline = await preview();

  db(
    `update "RevalleUnitChoice" set "primaryOrganisationId" = '${units.B.organisationId}', setor = 'Estágio', source = 'HR_SYNC' where "userId" = ${strict.id}`,
  );

  const afterChange = await preview();

  assert.equal(
    afterChange.leftByReason.NO_TEAM_IN_PRIMARY - baseline.leftByReason.NO_TEAM_IN_PRIMARY,
    1,
    JSON.stringify(afterChange.leftByReason),
  );

  if (afterChange.leftPeopleCount <= afterChange.leftPeople.length) {
    const person = afterChange.leftPeople.find((item) => item.userId === strict.id);

    assert.equal(person?.reason, 'NO_TEAM_IN_PRIMARY');
  }

  assert.equal(envelopeRow(doc).teamId, personalTeamOf(strict.id), 'a prévia mexeu no documento');

  const detail = await ok(trpcAs(adminCookie, 'query', 'revalle.people.get', { userId: strict.id }));

  assert.equal(detail.person.flags.noTeamInPrimary, true);
});

sessionTest('Pessoas: trocar a principal sem levar deixa a nota; com levar, ela vai para a unidade nova', async () => {
  const sentFor = (organisationId) =>
    ok(trpcAs(adminCookie, 'query', 'revalle.people.sentInvoices', { userId: sender.id, organisationId }));

  const outsideB = await sentFor(units.B.organisationId);

  assert.equal(outsideB.total, 1, JSON.stringify(outsideB));
  assert.equal(outsideB.invoices[0].envelopeId, docs.sent);
  assert.equal(outsideB.invoices[0].unitName, units.A.name);
  assert.equal(outsideB.invoices[0].teamName, units.A.teamName);
  assert.equal((await sentFor(units.A.organisationId)).total, 0);

  // O admin do sistema nunca tem as notas levadas.
  const adminSent = await ok(
    trpcAs(adminCookie, 'query', 'revalle.people.sentInvoices', {
      userId: adminId,
      organisationId: units.B.organisationId,
    }),
  );

  assert.equal(adminSent.total, 0);

  const save = (moveSentInvoices) =>
    ok(
      trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
        userId: sender.id,
        primaryOrganisationId: units.B.organisationId,
        units: [
          { organisationId: units.A.organisationId, teams: [{ teamId: units.A.teamId }] },
          { organisationId: units.B.organisationId, teams: [{ teamId: units.B.teamId }] },
        ],
        isFinanceMember: false,
        isAccountingMember: false,
        scopeOrganisationIds: [],
        moveSentInvoices,
      }),
    );

  const kept = await save(false);

  assert.equal(kept.invoicesMoved, 0);
  assert.equal(envelopeRow(docs.sent).teamId, units.A.teamId, 'a nota foi sem o Sim');
  assert.equal(movedEvents(docs.sent).length, 0);

  // A nota ficou em A com a principal em B: a pessoa aparece em "Diferenças com o RH".
  const flagged = await ok(trpcAs(adminCookie, 'query', 'revalle.people.get', { userId: sender.id }));

  assert.equal(flagged.person.sentInvoicesOutsidePrimary, 1);
  assert.equal(flagged.person.flags.invoicesOutsidePrimary, true);
  assert.equal(flagged.person.flags.hrDiff, true);

  const moved = await save(true);

  assert.equal(moved.invoicesMoved, 1, JSON.stringify(moved));
  assert.equal(moved.invoicesFailed, 0);
  assert.equal(envelopeRow(docs.sent).teamId, units.B.teamId);

  const events = movedEvents(docs.sent);

  assert.equal(events.length, 1);
  assert.equal(events[0].data.fromUnitName, units.A.name);
  assert.equal(events[0].data.toTeamId, units.B.teamId);
  assert.equal(events[0].data.movedByUserId, adminId);
  assert.ok((await listIds(finB.cookie)).has(docs.sent), 'o Financeiro de B não vê a nota levada');
  assert.equal((await sentFor(units.B.organisationId)).total, 0);

  const cleared = await ok(trpcAs(adminCookie, 'query', 'revalle.people.get', { userId: sender.id }));

  assert.equal(cleared.person.flags.invoicesOutsidePrimary, false);
});

// v.38: no envio, quem está em mais de uma unidade escolhe de que unidade é a nota e o rascunho vai junto. Roda depois do
// caso de cima: a pessoa está em A e em B (principal B).
sessionTest('v.38: no envio, a pessoa leva o próprio rascunho para o time dela em outra unidade', async () => {
  const draft = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      recipients: [{ email: `mover-rascunho-dest-${RUN}@revalle.com.br` }],
      title: `[TESTE NF] mover rascunho ${RUN}`,
    }),
  );

  assert.equal(draft.status, 200, draft.text);
  db(`update "Envelope" set "teamId" = ${units.B.teamId}, "userId" = ${sender.id} where id = '${draft.id}'`);

  const moveDraft = (cookie, input) => trpcAs(cookie, 'mutation', 'revalle.invoice.moveDraftUnit', input);

  // Para um time fora das unidades dela: recusado.
  const outside = await moveDraft(sender.cookie, { envelopeId: draft.id, teamId: outsideTeamId });

  assert.equal(outside.status, 400, outside.text);
  assert.ok(outside.text.includes('Escolha um time de uma das suas unidades.'), outside.text);

  // O rascunho de outra pessoa e um documento já enviado: não encontrados.
  const notOwner = await moveDraft(userCookie, { envelopeId: draft.id, teamId: units.A.teamId });

  assert.equal(notOwner.status, 404, notOwner.text);

  const sent = await moveDraft(sender.cookie, { envelopeId: docs.sent, teamId: units.A.teamId });

  assert.equal(sent.status, 404, sent.text);
  assert.equal(envelopeRow(draft.id).teamId, units.B.teamId, 'o rascunho saiu do lugar numa recusa');

  const moved = await ok(moveDraft(sender.cookie, { envelopeId: draft.id, teamId: units.A.teamId }));

  assert.equal(moved.unitName, units.A.name);
  assert.equal(moved.teamName, units.A.teamName);
  assert.equal(envelopeRow(draft.id).teamId, units.A.teamId);

  const events = movedEvents(draft.id);

  assert.equal(events.length, 1);
  assert.equal(events[0].data.fromUnitName, units.B.name);
  assert.equal(events[0].data.toUnitName, units.A.name);
  assert.equal(events[0].data.movedByUserId, sender.id);
  assert.equal(events[0].data.origin, 'MANUAL');

  // De novo para o mesmo time: nada muda, nenhum evento a mais.
  await ok(moveDraft(sender.cookie, { envelopeId: draft.id, teamId: units.A.teamId }));
  assert.equal(movedEvents(draft.id).length, 1);
});
