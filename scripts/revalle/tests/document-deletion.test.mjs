// v.69: documento assinado nunca é excluído; quem só recebeu não exclui para os outros e arquiva para si.
//
// Cobre a tabela inteira (papel x situação) na exclusão pela tela, e depois: rota antiga, API v1 e v2, lote, painel Admin,
// assinatura ao mesmo tempo que a exclusão, exclusão de conta, de time e de organização, o gatilho do banco (também em
// cascata), arquivar e desarquivar (por pessoa, contagens, caixa de entrada, lote) e o filtro dos assinados já excluídos.
//
// O último teste confere as telas no navegador (sem a imagem do Playwright, é pulado); prints em REVSIGN_F9_SHOTS (pasta já
// criada), quando definido.
//
// "Assinado" na tabela é gravado por SQL (só o estado do destinatário); as assinaturas de verdade (portão, código por e-mail)
// estão no teste da corrida. Tudo fictício. Sessões: REVSIGN_ADMIN_*. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import './account-autologin.mjs';
import {
  api,
  BASE_URL,
  completeWithSentCode,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  fetchIdempotent,
  hasPlaywrightImage,
  requestEmailCode,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpc,
  trpcAs,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Exclusao-${RUN}-Senha1`;
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };
const SIGNER = `excl-assinante-${RUN}@revalle.com.br`;

const SIGNED = 'REVALLE_DOCUMENT_SIGNED';
const FORBIDDEN = 'REVALLE_DOCUMENT_DELETE_FORBIDDEN';

let adminCookie;
let organisationId;
let teamId;
const people = {};

const data = (res) => res.body?.result?.data?.json;
const errorOf = (res) => res.body?.error?.json?.data?.appError ?? {};
const ok = async (promise) => {
  const res = await promise;

  assert.equal(res.status, 200, res.text);

  return data(res);
};

const call = (person, kind, procedure, input, team = person.teamId ?? teamId) =>
  trpcAs(person.cookie, kind, procedure, input, { 'x-team-id': String(team) });

const exists = (id) => db(`select count(*) from "Envelope" where id = '${id}'`) === '1';
const isVisible = (id) => db(`select count(*) from "Envelope" where id = '${id}' and "deletedAt" is null`) === '1';

const sessionTest = (name, fn) =>
  test(name, { timeout: 600_000 }, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

const tokenFor = async (account, forTeamId) => {
  const tempId = `rsexc_${account.id}_${forTeamId}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${forTeamId} on conflict do nothing`,
  );

  try {
    return (
      await ok(
        trpcAs(account.cookie, 'mutation', 'apiToken.create', {
          teamId: forTeamId,
          tokenName: `excl-${RUN}`,
          expirationDate: null,
        }),
      )
    ).token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

const SITUATIONS = {
  rascunho: { status: 'DRAFT' },
  'pendente sem assinatura': { status: 'PENDING' },
  'recusado sem assinatura': { status: 'REJECTED' },
  'cancelado sem assinatura': { status: 'CANCELLED' },
  'pendente com assinatura': { status: 'PENDING', signed: true },
  'recusado com assinatura': { status: 'REJECTED', signed: true },
  'cancelado com assinatura': { status: 'CANCELLED', signed: true },
  concluído: { status: 'COMPLETED', signed: true },
};

let counter = 0;

/** Documento da pessoa `dono` no time, para a colega Membro, para quem é de fora do time e para o assinante fictício. */
const newDoc = async (situation, { owner = people.dono, recipients, title } = {}) => {
  const { status, signed } = SITUATIONS[situation];

  counter += 1;

  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: title ?? `[TESTE] excl ${counter} ${RUN}`,
      apiToken: owner.token,
      recipients: recipients ?? [{ email: people.membro.email }, { email: people.fora.email }, { email: SIGNER }],
    }),
  );

  assert.equal(created.status, 200, created.text);

  if (status !== 'DRAFT') {
    await distribute(created.id, { apiToken: owner.token });
  }

  if (signed) {
    db(
      `update "Recipient" set "signingStatus" = 'SIGNED', "signedAt" = now() where "envelopeId" = '${created.id}' and email = '${SIGNER}'`,
    );
  }

  if (!['DRAFT', 'PENDING'].includes(status)) {
    db(`update "Envelope" set status = '${status}', "completedAt" = now() where id = '${created.id}'`);
  }

  return { id: created.id, number: Number(created.envelope.secondaryId.split('_')[1]), envelope: created.envelope };
};

const listed = async (person, input = {}) => {
  const page = await ok(
    call(person, 'query', 'document.findDocumentsInternal', { perPage: 100, query: RUN, ...input }),
  );

  return { ids: new Set(page.data.map((row) => row.envelopeId)), stats: page.stats };
};

const inbox = async (person, input = {}) =>
  new Set(
    (await ok(call(person, 'query', 'document.inbox.find', { perPage: 100, query: RUN, ...input }))).data.map(
      (row) => row.envelopeId,
    ),
  );

beforeEach(() => {
  db('delete from "RateLimit"');
});

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  db('delete from "RateLimit"');
  adminCookie = await signIn(admin.email, admin.password);

  const name = `Unidade Exclusao ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));
  organisationId = db(`select id from "Organisation" where name = '${name}'`);
  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE EXCL ${RUN}')`);
  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      teamName: 'Time Exclusao',
      teamUrl: `excl-${RUN}`,
      inheritMembers: false,
    }),
  );
  teamId = Number(db(`select id from "Team" where url = 'excl-${RUN}'`));

  for (const [key, role] of [
    ['dono', 'MEMBER'],
    ['membro', 'MEMBER'],
    ['colega', 'MEMBER'],
    ['gerente', 'MANAGER'],
    ['admintime', 'ADMIN'],
    ['fora', null],
    ['estranho', null],
  ]) {
    people[key] = await createConfirmedAccount({
      email: `excl-${key}-${RUN}@revalle.com.br`,
      name: `Exclusao ${key}`,
      password: PASSWORD,
    });

    if (role) {
      await ok(
        trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
          organisationId,
          userId: people[key].id,
          teams: [{ teamId, role: role === 'ADMIN' ? 'MANAGER' : role }],
        }),
      );

      // O painel só dá Membro e Gerente numa unidade: o Administrador do time entra no grupo certo por SQL.
      if (role === 'ADMIN') {
        db(
          `update "OrganisationGroupMember" gm set "groupId" = tga."organisationGroupId"
             from "TeamGroup" tgm, "TeamGroup" tga, "OrganisationMember" m, "OrganisationGroup" g
             where tgm."teamId" = ${teamId} and tgm."teamRole" = 'MANAGER' and tga."teamId" = ${teamId} and tga."teamRole" = 'ADMIN'
               and g.id = tga."organisationGroupId" and g.type = 'INTERNAL_TEAM'
               and gm."groupId" = tgm."organisationGroupId" and gm."organisationMemberId" = m.id and m."userId" = ${people[key].id}`,
        );
      }
    } else {
      people[key].teamId = Number(
        db(
          `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o."ownerUserId" = ${people[key].id} order by t.id limit 1`,
        ),
      );
    }
  }

  people.dono.token = await tokenFor(people.dono, teamId);
  people.membro.token = await tokenFor(people.membro, teamId);
  people.gerente.token = await tokenFor(people.gerente, teamId);
});

// ─── O defeito que motivou a versão ──────────────────────────────────

sessionTest('quem só recebeu, mesmo sendo Membro do time, não exclui o documento dos outros', async () => {
  const doc = await newDoc('pendente sem assinatura');
  const res = await call(people.membro, 'mutation', 'envelope.delete', { envelopeId: doc.id });

  assert.ok(exists(doc.id), `o documento de outra pessoa foi apagado por quem só recebeu (HTTP ${res.status})`);
  assert.equal(res.status, 403, res.text);
  assert.equal(errorOf(res).code, FORBIDDEN);
  assert.match(errorOf(res).userMessage, /Só quem enviou/);
});

// ─── A tabela: papel x situação ──────────────────────────────────────

const CAN_DELETE = ['dono', 'gerente', 'admintime'];

for (const [situation, { status, signed }] of Object.entries(SITUATIONS)) {
  sessionTest(`tabela, ${situation}: quem pode e quem não pode excluir`, async () => {
    const doc = await newDoc(situation);

    for (const [who, expected] of [
      // O Membro do time que está no rascunho já o enxerga (regra do time); quem é de fora ainda não.
      ['membro', 403],
      ['fora', status === 'DRAFT' ? 404 : 403],
      ['colega', 404],
      ['estranho', 404],
    ]) {
      const res = await call(people[who], 'mutation', 'envelope.delete', { envelopeId: doc.id });

      assert.equal(res.status, expected, `${who}: ${res.text}`);
      assert.ok(isVisible(doc.id), `${who} excluiu`);
    }

    for (const who of CAN_DELETE) {
      const target = signed ? doc : await newDoc(situation);
      const res = await call(people[who], 'mutation', 'envelope.delete', { envelopeId: target.id });

      if (signed) {
        assert.equal(res.status, 409, `${who}: ${res.text}`);
        assert.equal(errorOf(res).code, SIGNED);
        assert.match(errorOf(res).userMessage, /não pode ser excluído, nem pelo administrador/);
        assert.ok(isVisible(target.id), `${who} excluiu um assinado`);
      } else {
        assert.equal(res.status, 200, `${who}: ${res.text}`);
        assert.ok(!isVisible(target.id), `${who} não excluiu`);
      }
    }

    // O admin do sistema, pelo painel.
    const adminRes = await trpcAs(adminCookie, 'mutation', 'admin.document.delete', { id: doc.id, reason: 'teste' });

    if (signed) {
      assert.equal(adminRes.status, 409, adminRes.text);
      assert.equal(errorOf(adminRes).code, SIGNED);
      assert.ok(isVisible(doc.id));
    } else {
      assert.equal(adminRes.status, 200, adminRes.text);
      assert.ok(!exists(doc.id));
    }
  });
}

sessionTest('aprovou ou marcou como visto conta como assinatura; quem só recebe cópia não conta', async () => {
  for (const [role, expected] of [
    ['APPROVER', 409],
    ['VIEWER', 409],
    ['CC', 200],
  ]) {
    const doc = await newDoc('pendente sem assinatura', {
      recipients: [{ email: SIGNER }, { email: `excl-papel-${RUN}@revalle.com.br`, role, fields: [] }],
    });

    if (role !== 'CC') {
      db(`update "Recipient" set "signingStatus" = 'SIGNED' where "envelopeId" = '${doc.id}' and role = '${role}'`);
    }

    const res = await call(people.dono, 'mutation', 'envelope.delete', { envelopeId: doc.id });

    assert.equal(res.status, expected, `${role}: ${res.text}`);
  }
});

// ─── Os outros caminhos ──────────────────────────────────────────────

const v1Delete = async (token, number) => {
  const res = await fetch(`${BASE_URL}/api/v1/documents/${number}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });

  return { status: res.status, text: await res.text() };
};

sessionTest('rota antiga, API v2 (duas rotas) e API v1: a mesma regra', async () => {
  const routes = {
    'document.delete': (who, doc) => call(people[who], 'mutation', 'document.delete', { documentId: doc.number }),
    'v2 envelope/delete': (who, doc) =>
      api('POST', '/envelope/delete', { envelopeId: doc.id }, { apiToken: people[who].token }),
    'v2 document/delete': (who, doc) =>
      api('POST', '/document/delete', { documentId: doc.number }, { apiToken: people[who].token }),
    v1: (who, doc) => v1Delete(people[who].token, doc.number),
  };
  const signed = await newDoc('pendente com assinatura');
  const completed = await newDoc('concluído');

  for (const [route, run] of Object.entries(routes)) {
    for (const doc of [signed, completed]) {
      for (const who of ['dono', 'gerente']) {
        const res = await run(who, doc);

        assert.equal(res.status, 409, `${route} ${who}: ${res.text}`);
        assert.ok(isVisible(doc.id), `${route} excluiu um assinado`);
      }
    }

    const doc = await newDoc('pendente sem assinatura');
    const refused = await run('membro', doc);

    // Na API o 403 pode sair como 404 (o documento que a pessoa não alcança pelo token); nunca exclui.
    assert.ok([403, 404].includes(refused.status), `${route} membro: ${refused.status} ${refused.text}`);
    assert.ok(isVisible(doc.id), `${route}: o Membro excluiu`);

    const allowed = await run('dono', doc);

    assert.equal(allowed.status, 200, `${route} dono: ${allowed.text}`);
    assert.ok(!exists(doc.id));
  }
});

sessionTest('lote: exclui os que dá e diz quantos ficaram e por quê', async () => {
  const own = await newDoc('pendente sem assinatura');
  const signed = await newDoc('pendente com assinatura');
  const completed = await newDoc('concluído');
  const others = await newDoc('pendente sem assinatura', { owner: people.gerente });
  const result = await ok(
    call(people.dono, 'mutation', 'envelope.bulk.delete', {
      envelopeIds: [own.id, signed.id, completed.id, others.id],
    }),
  );

  assert.equal(result.deletedCount, 1);
  assert.deepEqual(
    new Map(result.failures.map(({ envelopeId, reason }) => [envelopeId, reason])),
    new Map([
      [signed.id, 'SIGNED'],
      [completed.id, 'SIGNED'],
      [others.id, 'FORBIDDEN'],
    ]),
  );
  assert.ok(!exists(own.id));
  assert.ok([signed, completed, others].every((doc) => isVisible(doc.id)));
});

sessionTest('quem já assinou não sai do documento pela edição dos destinatários', async () => {
  const doc = await newDoc('pendente com assinatura');
  const keep = db(`select id from "Recipient" where "envelopeId" = '${doc.id}' and email = '${people.membro.email}'`);
  const res = await call(people.dono, 'mutation', 'envelope.recipient.set', {
    envelopeId: doc.id,
    envelopeType: 'DOCUMENT',
    recipients: [
      { id: Number(keep), email: people.membro.email, name: 'Teste', role: 'SIGNER', signingOrder: 1, actionAuth: [] },
    ],
  });

  assert.ok(res.status >= 400 && res.status < 500, res.text);
  assert.equal(db(`select count(*) from "Recipient" where "envelopeId" = '${doc.id}' and email = '${SIGNER}'`), '1');
});

// ─── Assinatura e exclusão ao mesmo tempo ────────────────────────────

sessionTest('assinatura ao mesmo tempo que a exclusão: ou assina e fica, ou exclui e não assina', async () => {
  const outcomes = { signed: 0, deleted: 0 };

  for (let round = 0; round < 8; round += 1) {
    db('delete from "RateLimit"');
    db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);

    const email = `excl-corrida${round}-${RUN}@revalle.com.br`;
    const doc = await newDoc('pendente sem assinatura', { recipients: [{ email }, { email: SIGNER }] });
    const token = db(`select token from "Recipient" where "envelopeId" = '${doc.id}' and email = '${email}'`);
    const fieldId = Number(
      db(
        `select f.id from "Field" f join "Recipient" r on r.id = f."recipientId" where r."envelopeId" = '${doc.id}' and r.email = '${email}'`,
      ),
    );

    await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });
    await trpc('revalle.gate.verifyIdentity', { token, ...MARIA });
    await trpc('revalle.gate.confirmIdentity', { token, isMe: true });

    const field = await trpc('envelope.field.sign', {
      token,
      fieldId,
      fieldValue: { type: 'SIGNATURE', value: 'Teste' },
    });

    assert.equal(field.status, 200, field.text);

    const { code, requested } = await requestEmailCode({ token, email });

    assert.ok(code, requested.text);

    // A exclusão sai um pouco depois a cada rodada, para cair em pontos diferentes da assinatura.
    const [signature, deletion] = await Promise.all([
      completeWithSentCode({ token, documentId: doc.number, code }),
      new Promise((resolve) => setTimeout(resolve, round * 25)).then(() =>
        call(people.dono, 'mutation', 'envelope.delete', { envelopeId: doc.id }),
      ),
    ]);
    const context = `rodada ${round}: assinatura ${signature.status}, exclusão ${deletion.status}`;

    if (signature.status === 200) {
      assert.equal(deletion.status, 409, `${context} ${deletion.text}`);
      assert.ok(isVisible(doc.id), `${context}: assinado e excluído`);
      assert.equal(
        db(`select "signingStatus" from "Recipient" where "envelopeId" = '${doc.id}' and email = '${email}'`),
        'SIGNED',
      );
      outcomes.signed += 1;
    } else {
      assert.equal(deletion.status, 200, `${context} ${signature.text} ${deletion.text}`);
      assert.ok(!exists(doc.id), context);
      outcomes.deleted += 1;
    }
  }

  assert.equal(outcomes.signed + outcomes.deleted, 8);
  console.log(`# corrida: ${outcomes.signed} assinadas, ${outcomes.deleted} excluídas`);
});

// ─── Conta, time e organização ───────────────────────────────────────

const account = async (label) =>
  await createConfirmedAccount({ email: `excl-${label}-${RUN}@revalle.com.br`, name: label, password: PASSWORD });

const personalTeamOf = (person) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o."ownerUserId" = ${person.id} order by t.id limit 1`,
    ),
  );

sessionTest(
  'conta com documento assinado no espaço próprio: a exclusão é recusada, pela pessoa e pelo admin',
  async () => {
    const person = await account('contapropria');

    person.teamId = personalTeamOf(person);

    // O espaço pessoal não recebe documento novo (v.27): este é o de quem já tinha antes.
    const doc = await newDoc('concluído');

    db(`update "Envelope" set "userId" = ${person.id}, "teamId" = ${person.teamId} where id = '${doc.id}'`);

    for (const res of [
      await call(person, 'mutation', 'profile.deleteAccount', undefined),
      await trpcAs(adminCookie, 'mutation', 'admin.user.delete', { id: person.id }),
    ]) {
      assert.equal(res.status, 409, res.text);
      assert.match(errorOf(res).userMessage, /1 documento assinado/);
    }

    assert.ok(isVisible(doc.id));
    assert.equal(db(`select count(*) from "User" where id = ${person.id}`), '1');
  },
);

sessionTest(
  'conta excluída: o assinado nos times continua, visível e no mesmo time, também no time de que já saiu',
  async () => {
    const person = await account('contatime');

    await ok(
      trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
        organisationId,
        userId: person.id,
        teams: [{ teamId, role: 'MEMBER' }],
      }),
    );
    person.token = await tokenFor(person, teamId);

    const doc = await newDoc('concluído', { owner: person });

    db(`delete from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${organisationId}'`);
    person.teamId = personalTeamOf(person);

    const res = await call(person, 'mutation', 'profile.deleteAccount', undefined);

    assert.equal(res.status, 200, res.text);
    assert.equal(db(`select count(*) from "User" where id = ${person.id}`), '0');
    assert.ok(isVisible(doc.id), 'o documento assinado saiu com a conta');
    assert.equal(
      db(
        `select e."teamId" || '|' || (e."userId" = o."ownerUserId") from "Envelope" e join "Team" t on t.id = e."teamId" join "Organisation" o on o.id = t."organisationId" where e.id = '${doc.id}'`,
      ),
      `${teamId}|true`,
    );
    assert.ok((await listed(people.gerente)).ids.has(doc.id), 'o Gerente do time não vê mais o documento');
  },
);

const newOrganisation = async (label) => {
  const name = `Org ${label} ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const id = db(`select id from "Organisation" where name = '${name}'`);
  const teams = [];

  for (const suffix of ['a', 'b']) {
    const url = `excl-${label}-${suffix}-${RUN}`;

    await ok(
      trpcAs(adminCookie, 'mutation', 'team.create', {
        organisationId: id,
        teamName: `Time ${suffix}`,
        teamUrl: url,
        inheritMembers: true,
      }),
    );
    teams.push(Number(db(`select id from "Team" where url = '${url}'`)));
  }

  return { id, teams };
};

const adminDoc = async (situation, forTeamId) => {
  const token = (
    await ok(
      trpcAs(adminCookie, 'mutation', 'apiToken.create', {
        teamId: forTeamId,
        tokenName: `excl-adm-${RUN}-${counter}`,
        expirationDate: null,
      }),
    )
  ).token;

  return await newDoc(situation, { owner: { token }, recipients: [{ email: SIGNER }] });
};

sessionTest(
  'time com documento assinado: excluir é recusado; transferindo para outro time, o documento continua',
  async () => {
    const { teams } = await newOrganisation('time');
    const signed = await adminDoc('cancelado com assinatura', teams[0]);
    const unsigned = await adminDoc('pendente sem assinatura', teams[0]);
    const refused = await trpcAs(adminCookie, 'mutation', 'team.delete', { teamId: teams[0] });

    assert.equal(refused.status, 409, refused.text);
    assert.match(errorOf(refused).userMessage, /Transfira os documentos para outro time/);
    assert.ok(isVisible(signed.id) && isVisible(unsigned.id), 'a recusa mexeu nos documentos');
    assert.equal(db(`select count(*) from "Team" where id = ${teams[0]}`), '1');

    await ok(trpcAs(adminCookie, 'mutation', 'team.delete', { teamId: teams[0], transferTeamId: teams[1] }));

    assert.equal(db(`select count(*) from "Team" where id = ${teams[0]}`), '0');
    assert.ok(isVisible(signed.id));
    assert.equal(db(`select "teamId" from "Envelope" where id = '${signed.id}'`), String(teams[1]));
  },
);

sessionTest('organização com documento assinado: recusada pela tela e pelo Admin; sem assinado, sai', async () => {
  const { id, teams } = await newOrganisation('org');
  const signed = await adminDoc('pendente com assinatura', teams[1]);
  const name = db(`select name from "Organisation" where id = '${id}'`);

  for (const res of [
    await trpcAs(adminCookie, 'mutation', 'organisation.delete', { organisationId: id }),
    await trpcAs(adminCookie, 'mutation', 'admin.organisation.delete', {
      organisationId: id,
      organisationName: name,
      sendEmailToOwner: false,
    }),
  ]) {
    assert.equal(res.status, 409, res.text);
    assert.match(errorOf(res).userMessage, /organização não pode ser excluída/);
  }

  assert.ok(isVisible(signed.id));

  const clean = await newOrganisation('orglimpa');
  const draft = await adminDoc('rascunho', clean.teams[0]);

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.delete', { organisationId: clean.id }));
  assert.equal(db(`select count(*) from "Organisation" where id = '${clean.id}'`), '0');
  assert.ok(!isVisible(draft.id));
});

// ─── O gatilho do banco ──────────────────────────────────────────────

sessionTest('gatilho: o banco recusa apagar o assinado, direto e em cascata, e as provas dele', async () => {
  const doc = await newDoc('pendente com assinatura');
  const refuses = (sql) => assert.throws(() => db(sql), /REVALLE_SIGNED_DOCUMENT/, sql);
  const [signerId] = db(
    `select id from "Recipient" where "envelopeId" = '${doc.id}' and "signingStatus" = 'SIGNED'`,
  ).split('\n');

  refuses(`delete from "Envelope" where id = '${doc.id}'`);
  refuses(`delete from "User" where id = ${people.dono.id}`);
  refuses(`delete from "Team" where id = ${teamId}`);
  refuses(`delete from "Organisation" where id = '${organisationId}'`);
  refuses(`delete from "Recipient" where id = ${signerId}`);
  refuses(`delete from "EnvelopeItem" where "envelopeId" = '${doc.id}'`);
  refuses(`delete from "DocumentAuditLog" where "envelopeId" = '${doc.id}'`);
  assert.ok(isVisible(doc.id));

  // Quem não assinou ainda pode sair do documento pendente.
  db(`delete from "Recipient" where "envelopeId" = '${doc.id}' and email = '${people.fora.email}'`);

  // O recusado e o cancelado com assinatura também.
  for (const situation of ['recusado com assinatura', 'cancelado com assinatura', 'concluído']) {
    refuses(`delete from "Envelope" where id = '${(await newDoc(situation)).id}'`);
  }
});

sessionTest(
  'gatilho: a assinatura e a prova de quem concluiu ficam; rascunho, pendente sem assinatura e modelo saem',
  async () => {
    const signature = db(
      `select s.id from "Signature" s join "Recipient" r on r.id = s."recipientId" join "Envelope" e on e.id = r."envelopeId" where r."signingStatus" = 'SIGNED' and r.role <> 'CC' and e.type = 'DOCUMENT' limit 1`,
    );
    const proof = db(
      `select p.id from "RevalleSignatureProof" p join "Recipient" r on r.id = p."recipientId" where r."signingStatus" = 'SIGNED' and r.role <> 'CC' limit 1`,
    );

    assert.ok(signature && proof, 'a corrida acima deixa ao menos uma assinatura de verdade');
    assert.throws(() => db(`delete from "Signature" where id = ${signature}`), /REVALLE_SIGNED_DOCUMENT/);
    assert.throws(() => db(`delete from "RevalleSignatureProof" where id = '${proof}'`), /REVALLE_SIGNED_DOCUMENT/);

    for (const situation of ['rascunho', 'pendente sem assinatura', 'cancelado sem assinatura']) {
      const { id } = await newDoc(situation);

      db(`delete from "Envelope" where id = '${id}'`);
      assert.ok(!exists(id), situation);
    }

    const template = await createEnvelope({
      title: `[TESTE] excl modelo ${RUN}`,
      type: 'TEMPLATE',
      apiToken: people.dono.token,
      recipients: [{ email: SIGNER }],
    });

    db(`update "Recipient" set "signingStatus" = 'SIGNED' where "envelopeId" = '${template.id}'`);
    db(`delete from "Envelope" where id = '${template.id}'`);
    assert.ok(!exists(template.id), 'o modelo não saiu');
  },
);

// ─── Arquivar ────────────────────────────────────────────────────────

const archive = (person, envelopeId) => call(person, 'mutation', 'revalle.archive.archive', { envelopeId });
const unarchive = (person, envelopeId) => call(person, 'mutation', 'revalle.archive.unarchive', { envelopeId });

sessionTest(
  'arquivar: some da lista e das contagens da pessoa, aparece em Arquivados e volta; nos outros nada muda',
  async () => {
    const doc = await newDoc('concluído');
    const before = (await listed(people.dono)).stats;
    const managerBefore = (await listed(people.gerente)).stats;
    const row = db(
      `select status || coalesce("deletedAt"::text, '') || "updatedAt" from "Envelope" where id = '${doc.id}'`,
    );

    await ok(archive(people.dono, doc.id));
    await ok(archive(people.dono, doc.id)); // repetir não muda nada

    const after = await listed(people.dono);

    assert.ok(!after.ids.has(doc.id), 'continuou na lista');
    assert.equal(after.stats.COMPLETED, before.COMPLETED - 1);
    assert.equal(after.stats.ARCHIVED, before.ARCHIVED + 1);
    assert.ok(!(await listed(people.dono, { status: 'COMPLETED' })).ids.has(doc.id));
    assert.ok((await listed(people.dono, { status: 'ARCHIVED' })).ids.has(doc.id), 'faltou em Arquivados');
    assert.equal(
      (await ok(call(people.dono, 'query', 'revalle.archive.status', { envelopeId: doc.id }))).isArchived,
      true,
    );

    // Isolamento: a lista, as contagens e a caixa de entrada dos outros, o documento, a API e o Admin seguem iguais.
    const manager = await listed(people.gerente);

    assert.ok(manager.ids.has(doc.id), 'sumiu para o Gerente');
    assert.deepEqual(manager.stats, managerBefore);
    assert.ok(!(await listed(people.gerente, { status: 'ARCHIVED' })).ids.has(doc.id));
    assert.ok((await inbox(people.fora)).has(doc.id), 'sumiu da caixa de entrada de quem recebeu');
    assert.equal(
      db(`select status || coalesce("deletedAt"::text, '') || "updatedAt" from "Envelope" where id = '${doc.id}'`),
      row,
    );

    const apiList = await api('GET', '/envelope?perPage=100', undefined, { apiToken: people.dono.token });

    assert.ok(
      apiList.body.data.some((item) => item.id === doc.id),
      'sumiu da API da própria pessoa',
    );

    const adminRows = await ok(
      trpcAs(adminCookie, 'query', 'revalle.adminDocuments.find', { query: doc.id, perPage: 10 }),
    );

    assert.equal(adminRows.count, 1);

    await ok(unarchive(people.dono, doc.id));

    const back = await listed(people.dono);

    assert.ok(back.ids.has(doc.id), 'não voltou para a lista');
    assert.deepEqual(back.stats, before);
  },
);

sessionTest(
  'quem só recebeu arquiva na Caixa de entrada; o que espera a assinatura da pessoa não é arquivado',
  async () => {
    const waiting = await newDoc('pendente sem assinatura');
    const done = await newDoc('concluído');

    for (const who of ['fora', 'membro']) {
      const refused = await archive(people[who], waiting.id);

      assert.equal(refused.status, 409, refused.text);
      assert.match(errorOf(refused).userMessage, /espera a sua assinatura/);
      assert.ok((await inbox(people[who])).has(waiting.id));

      await ok(archive(people[who], done.id));
      assert.ok(!(await inbox(people[who])).has(done.id), `${who}: continuou na caixa de entrada`);
      assert.ok((await inbox(people[who], { isArchived: true })).has(done.id), `${who}: faltou em Arquivados`);
    }

    assert.ok((await listed(people.dono)).ids.has(done.id));
    await ok(unarchive(people.fora, done.id));
    assert.ok((await inbox(people.fora)).has(done.id), 'não voltou para a caixa de entrada');
  },
);

sessionTest('arquivado que volta a esperar a pessoa aparece de novo', async () => {
  const doc = await newDoc('concluído');

  await ok(archive(people.fora, doc.id));
  db(`update "Envelope" set status = 'PENDING', "completedAt" = null where id = '${doc.id}'`);
  assert.ok((await inbox(people.fora)).has(doc.id), 'o que espera a assinatura ficou escondido');
  assert.ok(!(await inbox(people.fora, { isArchived: true })).has(doc.id));
});

sessionTest('arquivar: rascunho e documento de outra pessoa são recusados; o lote diz por quê', async () => {
  const draft = await newDoc('rascunho');
  const waiting = await newDoc('pendente sem assinatura');
  const done = await newDoc('concluído');

  assert.equal((await archive(people.dono, draft.id)).status, 409);
  assert.equal((await archive(people.estranho, done.id)).status, 404);
  assert.equal((await archive(people.colega, done.id)).status, 404, 'o Membro alcançou o documento do colega');

  const many = await ok(
    call(people.membro, 'mutation', 'revalle.archive.setMany', {
      envelopeIds: [waiting.id, done.id],
      isArchived: true,
    }),
  );

  assert.equal(many.changedCount, 1);
  assert.deepEqual(many.failures, [{ envelopeId: waiting.id, reason: 'WAITING_FOR_YOU' }]);

  const back = await ok(
    call(people.membro, 'mutation', 'revalle.archive.setMany', { envelopeIds: [done.id], isArchived: false }),
  );

  assert.equal(back.changedCount, 1);
  assert.ok((await inbox(people.membro)).has(done.id));
});

sessionTest('sem sessão, arquivar responde 401', async () => {
  const doc = await newDoc('concluído');
  const res = await trpc('revalle.archive.archive', { envelopeId: doc.id });

  assert.equal(res.status, 401, res.text);
});

sessionTest('pasta: a contagem sai sem o que a pessoa arquivou; Arquivados mostra os de todas as pastas', async () => {
  const folder = await ok(
    call(people.dono, 'mutation', 'folder.createFolder', { name: `Pasta ${RUN}`, type: 'DOCUMENT' }),
  );
  const doc = await newDoc('concluído');
  const count = async () =>
    (await ok(call(people.dono, 'query', 'folder.getFolders', { type: 'DOCUMENT' }))).folders.find(
      (item) => item.id === folder.id,
    )._count.documents;

  db(`update "Envelope" set "folderId" = '${folder.id}' where id = '${doc.id}'`);
  assert.equal(await count(), 1);
  await ok(archive(people.dono, doc.id));
  assert.equal(await count(), 0);
  assert.ok((await listed(people.dono, { status: 'ARCHIVED' })).ids.has(doc.id));
});

// ─── Admin ───────────────────────────────────────────────────────────

sessionTest('Admin: o filtro mostra os assinados excluídos antes da trava, sem os outros excluídos', async () => {
  const signed = await newDoc('concluído');
  const unsigned = await newDoc('cancelado sem assinatura');
  const superseded = await newDoc('pendente com assinatura');

  db(`update "Envelope" set "deletedAt" = now() where id in ('${signed.id}', '${unsigned.id}', '${superseded.id}')`);
  db(
    `insert into "RevalleInvoiceClassification" ("envelopeId", "isInvoice", "detectedBy", "financeStatus", "updatedAt") values ('${superseded.id}', 'YES', 'SENDER', 'SUPERSEDED', now()) on conflict ("envelopeId") do update set "financeStatus" = 'SUPERSEDED'`,
  );

  const find = async (situation) =>
    new Set(
      (
        await ok(trpcAs(adminCookie, 'query', 'revalle.adminDocuments.find', { query: RUN, perPage: 100, situation }))
      ).rows.map((row) => row.id),
    );
  const deletedSigned = await find('DELETED_SIGNED');

  assert.ok(deletedSigned.has(signed.id));
  assert.ok(!deletedSigned.has(unsigned.id) && !deletedSigned.has(superseded.id));
  assert.ok((await find('DELETED')).has(unsigned.id));
  assert.ok(!isVisible(signed.id), 'o filtro restaurou alguma coisa');
});

sessionTest(
  'Admin: a página do assinado não tem o botão de excluir e explica por quê; a do não assinado tem',
  async () => {
    const page = async (id) =>
      await fetchIdempotent(`${BASE_URL}/admin/documents/${id}`, { headers: { Cookie: adminCookie } }, (res) =>
        res.text(),
      );
    const signed = await page((await newDoc('pendente com assinatura')).id);
    const unsigned = await page((await newDoc('pendente sem assinatura')).id);

    assert.ok(signed.includes('admin-document-signed-notice'));
    assert.ok(signed.includes('Documento assinado não é excluído'));
    assert.ok(!unsigned.includes('admin-document-signed-notice'));
  },
);

sessionTest('telas: Excluir só para quem pode, Arquivar, Arquivados, lote e Admin, em 1280 e 390 px', async (t) => {
  if (!hasPlaywrightImage()) {
    t.skip('imagem do Playwright ausente');

    return;
  }

  const sizes = {};

  for (const size of ['1280', '390']) {
    const run = `tela${size}x${RUN}`;
    const titles = {
      signed: `Contrato assinado ${run}`,
      unsigned: `Proposta sem assinatura ${run}`,
      completed: `Aditivo concluído ${run}`,
    };

    sizes[size] = {
      run,
      titles,
      ids: {
        signed: (await newDoc('pendente com assinatura', { title: titles.signed })).id,
        unsigned: (await newDoc('pendente sem assinatura', { title: titles.unsigned })).id,
        completed: (await newDoc('concluído', { title: titles.completed })).id,
      },
    };
  }

  const browser = await runBrowserScript({
    script: 'document-deletion.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl: `excl-${RUN}`,
      cookies: {
        owner: people.dono.cookie,
        member: people.membro.cookie,
        outsider: people.fora.cookie,
        admin: adminCookie,
      },
      sizes,
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
    timeout: 480_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
