// v.70: alterar documento, mexer em pasta e sair da unidade.
//
// 1. Cada rota que altera um documento (tela, rotas antigas, lote, incorporação, API v1 e v2), por papel: só quem enviou e o
//    Gerente ou Administrador do time do documento alteram. Quem vê e não manda: 403 com o motivo; quem não vê: 404.
//    A recusa é conferida no banco: o retrato do documento antes e depois é o mesmo.
// 2. Pastas: renomear, mover, mudar quem vê, fixar e apagar, só quem criou ou o Gerente/Administrador do time.
// 3. Sair da unidade: ninguém sai sozinho; organização comum segue igual.
//
// Os testes juntam todas as rotas que falharam numa mensagem só (rota, papel, HTTP), em vez de parar na primeira.
// Tudo fictício. Sessões: REVSIGN_ADMIN_*. Ver revalle/docs/testes.md.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, beforeEach, test } from 'node:test';

import './account-autologin.mjs';
import {
  ANNOTATION_BOX_RECT,
  assertNoPaidGeminiCalls,
  BASE_URL,
  createConfirmedAccount,
  createEnvelope,
  db,
  distribute,
  ensureInvoiceAccounts,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpcAs,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = `Permissao-${RUN}-Senha1`;
const SIGNER = `perm-assinante-${RUN}@revalle.com.br`;

const FORBIDDEN = 'REVALLE_DOCUMENT_CHANGE_FORBIDDEN';
const FOLDER_FORBIDDEN = 'REVALLE_FOLDER_CHANGE_FORBIDDEN';
const UNIT_LEAVE = 'REVALLE_UNIT_LEAVE_FORBIDDEN';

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

const teamHeader = (person) => ({ 'x-team-id': String(person.teamId ?? teamId) });

const call = (person, kind, procedure, input) => trpcAs(person.cookie, kind, procedure, input, teamHeader(person));

const parse = async (res) => {
  const text = await res.text();

  try {
    return { status: res.status, body: JSON.parse(text), text };
  } catch {
    return { status: res.status, text };
  }
};

const PDF = readFileSync('assets/example.pdf');
const pdfFile = () => new File([PDF], 'novo.pdf', { type: 'application/pdf' });

const multipart = (payload, files) => {
  const form = new FormData();

  form.append('payload', JSON.stringify(payload));

  for (const [name, file] of files) {
    form.append(name, file);
  }

  return form;
};

const callForm = async (person, procedure, form) =>
  parse(
    await fetch(`${BASE_URL}/api/trpc/${procedure}`, {
      method: 'POST',
      headers: { Origin: new URL(BASE_URL).origin, Cookie: person.cookie, ...teamHeader(person) },
      body: form,
    }),
  );

const rest = async (person, method, path, body) =>
  parse(
    await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${person.token}`,
        ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  );

const v1 = (person, method, path, body) => rest(person, method, `/api/v1/documents${path}`, body);
const v2 = (person, path, body) => rest(person, 'POST', `/api/v2${path}`, body);

const sessionTest = (name, fn) =>
  test(name, { timeout: 900_000 }, async (t) => {
    if (!adminCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

/** Token de API da pessoa no time (só o admin cria: a pessoa é promovida por instantes, como nas outras suítes). */
const tokenFor = async (account) => {
  const tempId = `rsperm_${account.id}_${RUN}`;

  db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${account.id}`);
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId")
       select '${tempId}', g.id, m.id from "Team" t
       join "OrganisationGroup" g on g."organisationId" = t."organisationId" and g.type = 'INTERNAL_ORGANISATION' and g."organisationRole" = 'MANAGER'
       join "OrganisationMember" m on m."organisationId" = t."organisationId" and m."userId" = ${account.id}
       where t.id = ${teamId} on conflict do nothing`,
  );

  try {
    return (
      await ok(
        trpcAs(account.cookie, 'mutation', 'apiToken.create', {
          teamId,
          tokenName: `perm-${RUN}`,
          expirationDate: null,
        }),
      )
    ).token;
  } finally {
    db(`delete from "OrganisationGroupMember" where id = '${tempId}'`);
    db(`update "User" set roles = array['USER']::"Role"[] where id = ${account.id}`);
  }
};

const addToTeam = async (person, role) => {
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.units.addMember', {
      organisationId,
      userId: person.id,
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
           and gm."groupId" = tgm."organisationGroupId" and gm."organisationMemberId" = m.id and m."userId" = ${person.id}`,
    );
  }
};

const createPerson = (key) =>
  createConfirmedAccount({
    email: `perm-${key}-${RUN}@revalle.com.br`,
    name: `Permissao ${key}`,
    password: PASSWORD,
  });

const personalTeamOf = (person) =>
  Number(
    db(
      `select t.id from "Team" t join "Organisation" o on o.id = t."organisationId" where o."ownerUserId" = ${person.id} order by t.id limit 1`,
    ),
  );

let counter = 0;

/** Documento do `dono` no time, para a colega Membro, para quem é de fora do time e para o assinante fictício. */
const newDoc = async (status = 'DRAFT', { owner = people.dono, title } = {}) => {
  counter += 1;

  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: title ?? `[TESTE] perm ${counter} ${RUN}`,
      apiToken: owner.token,
      recipients: [{ email: people.membro.email }, { email: people.fora.email }, { email: SIGNER }],
    }),
  );

  assert.equal(created.status, 200, created.text);

  const { id, envelope } = created;
  const attachmentId = `perm_att_${counter}_${RUN}`;

  db(
    `insert into "EnvelopeAttachment" (id, type, label, data, "envelopeId", "updatedAt") values ('${attachmentId}', 'link', 'Antes', 'https://exemplo.invalid/antes', '${id}', now())`,
  );

  if (status !== 'DRAFT') {
    await distribute(id, { apiToken: owner.token });
  }

  const signer = envelope.recipients.find((recipient) => recipient.email === SIGNER);

  return {
    id,
    number: Number(envelope.secondaryId.split('_')[1]),
    itemId: envelope.envelopeItems[0].id,
    attachmentId,
    recipients: envelope.recipients,
    signer,
    field: envelope.fields.find((field) => field.recipientId === signer.id),
  };
};

/** O documento inteiro no banco (sem o histórico): qualquer mudança aparece. */
const snapshot = (id) =>
  db(`select md5(concat_ws('|',
    (select row(e.title, e.status, e."folderId", e."externalId", e.visibility, e."updatedAt", e."authOptions", e."deletedAt")::text from "Envelope" e where e.id = '${id}'),
    (select row(m.*)::text from "DocumentMeta" m join "Envelope" e on e."documentMetaId" = m.id where e.id = '${id}'),
    (select string_agg(row(r.*)::text, ',' order by r.id) from "Recipient" r where r."envelopeId" = '${id}'),
    (select string_agg(row(f.*)::text, ',' order by f.id) from "Field" f where f."envelopeId" = '${id}'),
    (select string_agg(row(i.*)::text, ',' order by i.id) from "EnvelopeItem" i where i."envelopeId" = '${id}'),
    (select string_agg(row(a.*)::text, ',' order by a.id) from "EnvelopeAttachment" a where a."envelopeId" = '${id}'),
    (select string_agg(row(t.*)::text, ',' order by t.id) from "RevalleTextBox" t join "EnvelopeItem" i on i.id = t."envelopeItemId" where i."envelopeId" = '${id}'),
    (select string_agg(row(b.*)::text, ',') from "RevalleInvoiceAnnotationBox" b join "EnvelopeItem" i on i.id = b."envelopeItemId" where i."envelopeId" = '${id}'),
    (select count(*)::text from "RevalleInvoiceClassification" c where c."envelopeId" = '${id}' and c."detectedBy" = 'SENDER'),
    (select count(*)::text from "DocumentAuditLog" l where l."envelopeId" = '${id}' and l.type in ('EMAIL_SENT', 'DOCUMENT_SENT'))
  ))`);

const RECT = { page: 1, positionX: 20, positionY: 20, width: 20, height: 5 };
const OLD_RECT = { pageNumber: 1, pageX: 20, pageY: 20, width: 20, height: 5 };
const NEW_PERSON = { email: `perm-novo-${RUN}@revalle.com.br`, name: 'Pessoa Nova', role: 'SIGNER' };
const LINK = { label: 'Depois', data: 'https://exemplo.invalid/depois' };

const setRecipients = (doc) =>
  doc.recipients.map(({ id, email, role }) => ({ id, email, role, name: 'Nome trocado', actionAuth: [] }));

/** [nome, situação do documento, chamada]. Toda rota que altera um documento por sessão. */
const SESSION_ROUTES = [
  [
    'envelope.update (renomear)',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'envelope.update', { envelopeId: d.id, data: { title: 'Nome trocado' } }),
  ],
  [
    'envelope.update (renomear, enviado)',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.update', { envelopeId: d.id, data: { externalId: 'trocado' } }),
  ],
  [
    'envelope.update (configurações)',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'envelope.update', { envelopeId: d.id, meta: { subject: 'Assunto trocado' } }),
  ],
  [
    'envelope.update (mover de pasta)',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.update', { envelopeId: d.id, data: { folderId: people.folderId } }),
  ],
  [
    'envelope.item.createMany',
    'DRAFT',
    (p, d) => callForm(p, 'envelope.item.createMany', multipart({ envelopeId: d.id }, [['files', pdfFile()]])),
  ],
  [
    'envelope.item.updateMany',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'envelope.item.updateMany', {
        envelopeId: d.id,
        data: [{ envelopeItemId: d.itemId, title: 'Arquivo trocado' }],
      }),
  ],
  [
    'envelope.item.replacePdf',
    'DRAFT',
    (p, d) =>
      callForm(
        p,
        'envelope.item.replacePdf',
        multipart({ envelopeId: d.id, envelopeItemId: d.itemId }, [['file', pdfFile()]]),
      ),
  ],
  [
    'envelope.item.delete',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'envelope.item.delete', { envelopeId: d.id, envelopeItemId: d.itemId }),
  ],
  [
    'envelope.recipient.createMany',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'envelope.recipient.createMany', { envelopeId: d.id, data: [NEW_PERSON] }),
  ],
  [
    'envelope.recipient.updateMany',
    'PENDING',
    (p, d) =>
      call(p, 'mutation', 'envelope.recipient.updateMany', {
        envelopeId: d.id,
        data: [{ id: d.signer.id, name: 'Nome trocado' }],
      }),
  ],
  [
    'envelope.recipient.delete',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.recipient.delete', { recipientId: d.signer.id }),
  ],
  [
    'envelope.recipient.set',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'envelope.recipient.set', {
        envelopeId: d.id,
        envelopeType: 'DOCUMENT',
        recipients: setRecipients(d),
      }),
  ],
  [
    'envelope.field.createMany',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'envelope.field.createMany', {
        envelopeId: d.id,
        data: [{ type: 'SIGNATURE', recipientId: d.signer.id, envelopeItemId: d.itemId, ...RECT }],
      }),
  ],
  [
    'envelope.field.updateMany',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'envelope.field.updateMany', {
        envelopeId: d.id,
        data: [{ id: d.field.id, type: 'SIGNATURE', positionX: 33 }],
      }),
  ],
  ['envelope.field.delete', 'DRAFT', (p, d) => call(p, 'mutation', 'envelope.field.delete', { fieldId: d.field.id })],
  [
    'envelope.field.set',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'envelope.field.set', {
        envelopeId: d.id,
        envelopeType: 'DOCUMENT',
        fields: [{ type: 'SIGNATURE', recipientId: d.signer.id, envelopeItemId: d.itemId, ...RECT }],
      }),
  ],
  [
    'envelope.attachment.create',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.attachment.create', { envelopeId: d.id, data: LINK }),
  ],
  [
    'envelope.attachment.update',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.attachment.update', { id: d.attachmentId, data: LINK }),
  ],
  [
    'envelope.attachment.delete',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.attachment.delete', { id: d.attachmentId }),
  ],
  ['envelope.distribute', 'DRAFT', (p, d) => call(p, 'mutation', 'envelope.distribute', { envelopeId: d.id })],
  [
    'envelope.redistribute',
    'PENDING',
    (p, d) => call(p, 'mutation', 'envelope.redistribute', { envelopeId: d.id, recipients: [d.signer.id] }),
  ],
  ['envelope.cancel', 'PENDING', (p, d) => call(p, 'mutation', 'envelope.cancel', { envelopeId: d.id })],
  // As rotas antigas.
  [
    'document.update',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'document.update', { documentId: d.number, data: { title: 'Nome trocado' } }),
  ],
  ['document.distribute', 'DRAFT', (p, d) => call(p, 'mutation', 'document.distribute', { documentId: d.number })],
  [
    'document.redistribute',
    'PENDING',
    (p, d) => call(p, 'mutation', 'document.redistribute', { documentId: d.number, recipients: [d.signer.id] }),
  ],
  [
    'document.attachment.create',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'document.attachment.create', { documentId: d.number, data: LINK }),
  ],
  [
    'document.attachment.update',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'document.attachment.update', { id: d.attachmentId, data: LINK }),
  ],
  [
    'document.attachment.delete',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'document.attachment.delete', { id: d.attachmentId }),
  ],
  [
    'field.createDocumentField',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'field.createDocumentField', {
        documentId: d.number,
        field: { type: 'SIGNATURE', recipientId: d.signer.id, ...OLD_RECT },
      }),
  ],
  [
    'field.createDocumentFields',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'field.createDocumentFields', {
        documentId: d.number,
        fields: [{ type: 'SIGNATURE', recipientId: d.signer.id, ...OLD_RECT }],
      }),
  ],
  [
    'field.updateDocumentField',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'field.updateDocumentField', {
        documentId: d.number,
        field: { id: d.field.id, type: 'SIGNATURE', pageX: 33 },
      }),
  ],
  [
    'field.updateDocumentFields',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'field.updateDocumentFields', {
        documentId: d.number,
        fields: [{ id: d.field.id, type: 'SIGNATURE', pageX: 33 }],
      }),
  ],
  [
    'field.deleteDocumentField',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'field.deleteDocumentField', { fieldId: d.field.id }),
  ],
  [
    'field.setFieldsForDocument',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'field.setFieldsForDocument', {
        documentId: d.number,
        fields: [
          {
            type: 'SIGNATURE',
            recipientId: d.signer.id,
            envelopeItemId: d.itemId,
            pageNumber: 1,
            pageX: 20,
            pageY: 20,
            pageWidth: 20,
            pageHeight: 5,
          },
        ],
      }),
  ],
  [
    'recipient.createDocumentRecipient',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'recipient.createDocumentRecipient', { documentId: d.number, recipient: NEW_PERSON }),
  ],
  [
    'recipient.createDocumentRecipients',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'recipient.createDocumentRecipients', { documentId: d.number, recipients: [NEW_PERSON] }),
  ],
  [
    'recipient.updateDocumentRecipient',
    'PENDING',
    (p, d) =>
      call(p, 'mutation', 'recipient.updateDocumentRecipient', {
        documentId: d.number,
        recipient: { id: d.signer.id, name: 'Nome trocado' },
      }),
  ],
  [
    'recipient.updateDocumentRecipients',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'recipient.updateDocumentRecipients', {
        documentId: d.number,
        recipients: [{ id: d.signer.id, name: 'Nome trocado' }],
      }),
  ],
  [
    'recipient.deleteDocumentRecipient',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'recipient.deleteDocumentRecipient', { recipientId: d.signer.id }),
  ],
  [
    'recipient.setDocumentRecipients',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'recipient.setDocumentRecipients', { documentId: d.number, recipients: setRecipients(d) }),
  ],
  // As telas do RevSign no editor.
  [
    'revalle.textBox.create',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'revalle.textBox.create', {
        envelopeId: d.id,
        envelopeItemId: d.itemId,
        id: `tb${counter}${p.id}${RUN}`,
        rect: RECT,
        text: 'texto',
      }),
  ],
  [
    'revalle.invoice.annotationBox.set',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'revalle.invoice.annotationBox.set', {
        envelopeId: d.id,
        envelopeItemId: d.itemId,
        rect: ANNOTATION_BOX_RECT,
      }),
  ],
  [
    'revalle.invoice.setInvoiceFlag',
    'DRAFT',
    (p, d) => call(p, 'mutation', 'revalle.invoice.setInvoiceFlag', { envelopeId: d.id, isInvoice: true }),
  ],
  [
    'revalle.invoice.setFileKind',
    'DRAFT',
    (p, d) =>
      call(p, 'mutation', 'revalle.invoice.setFileKind', { envelopeId: d.id, envelopeItemId: d.itemId, kind: 'NF' }),
  ],
];

/** Incorporação: o token de sessão curta nasce do token de API, e age como a pessoa dele. */
const presign = async (person, scope) =>
  (await v2(person, '/embedding/create-presign-token', { scope })).body?.token ?? '';

const withPresign = async (person, scope, procedure, body) => {
  const isForm = body instanceof FormData;

  return parse(
    await fetch(`${BASE_URL}/api/trpc/${procedure}`, {
      method: 'POST',
      headers: {
        Origin: new URL(BASE_URL).origin,
        Authorization: `Bearer ${await presign(person, scope)}`,
        ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      },
      body: isForm ? body : JSON.stringify({ json: body }),
    }),
  );
};

/** As mesmas alterações pela API, com o token de cada pessoa. */
const API_ROUTES = [
  [
    'v2 envelope/update',
    'DRAFT',
    (p, d) => v2(p, '/envelope/update', { envelopeId: d.id, data: { title: 'Trocado' } }),
  ],
  [
    'v2 envelope/item/create-many',
    'DRAFT',
    (p, d) => v2(p, '/envelope/item/create-many', multipart({ envelopeId: d.id }, [['files', pdfFile()]])),
  ],
  [
    'v2 envelope/item/update-many',
    'DRAFT',
    (p, d) =>
      v2(p, '/envelope/item/update-many', {
        envelopeId: d.id,
        data: [{ envelopeItemId: d.itemId, title: 'Trocado' }],
      }),
  ],
  [
    'v2 envelope/item/delete',
    'DRAFT',
    (p, d) => v2(p, '/envelope/item/delete', { envelopeId: d.id, envelopeItemId: d.itemId }),
  ],
  [
    'v2 envelope/recipient/create-many',
    'DRAFT',
    (p, d) => v2(p, '/envelope/recipient/create-many', { envelopeId: d.id, data: [NEW_PERSON] }),
  ],
  [
    'v2 envelope/recipient/update-many',
    'DRAFT',
    (p, d) =>
      v2(p, '/envelope/recipient/update-many', { envelopeId: d.id, data: [{ id: d.signer.id, name: 'Trocado' }] }),
  ],
  [
    'v2 envelope/recipient/delete',
    'DRAFT',
    (p, d) => v2(p, '/envelope/recipient/delete', { recipientId: d.signer.id }),
  ],
  [
    'v2 envelope/recipient/{id}/reject',
    'PENDING',
    (p, d) => v2(p, `/envelope/recipient/${d.signer.id}/reject`, { envelopeId: d.id, reason: 'teste' }),
  ],
  [
    'v2 envelope/field/create-many',
    'DRAFT',
    (p, d) =>
      v2(p, '/envelope/field/create-many', {
        envelopeId: d.id,
        data: [{ type: 'SIGNATURE', recipientId: d.signer.id, envelopeItemId: d.itemId, ...RECT }],
      }),
  ],
  [
    'v2 envelope/field/update-many',
    'DRAFT',
    (p, d) =>
      v2(p, '/envelope/field/update-many', {
        envelopeId: d.id,
        data: [{ id: d.field.id, type: 'SIGNATURE', positionX: 33 }],
      }),
  ],
  ['v2 envelope/field/delete', 'DRAFT', (p, d) => v2(p, '/envelope/field/delete', { fieldId: d.field.id })],
  [
    'v2 envelope/attachment/create',
    'PENDING',
    (p, d) => v2(p, '/envelope/attachment/create', { envelopeId: d.id, data: LINK }),
  ],
  ['v2 envelope/attachment/delete', 'PENDING', (p, d) => v2(p, '/envelope/attachment/delete', { id: d.attachmentId })],
  ['v2 envelope/distribute', 'DRAFT', (p, d) => v2(p, '/envelope/distribute', { envelopeId: d.id })],
  [
    'v2 envelope/redistribute',
    'PENDING',
    (p, d) => v2(p, '/envelope/redistribute', { envelopeId: d.id, recipients: [d.signer.id] }),
  ],
  ['v2 envelope/cancel', 'PENDING', (p, d) => v2(p, '/envelope/cancel', { envelopeId: d.id })],
  [
    'v2 document/update',
    'DRAFT',
    (p, d) => v2(p, '/document/update', { documentId: d.number, data: { title: 'Trocado' } }),
  ],
  ['v1 send', 'DRAFT', (p, d) => v1(p, 'POST', `/${d.number}/send`, { sendEmail: false })],
  ['v1 resend', 'PENDING', (p, d) => v1(p, 'POST', `/${d.number}/resend`, { recipients: [d.signer.id] })],
  ['v1 criar destinatário', 'DRAFT', (p, d) => v1(p, 'POST', `/${d.number}/recipients`, NEW_PERSON)],
  [
    'v1 mudar destinatário',
    'DRAFT',
    (p, d) => v1(p, 'PATCH', `/${d.number}/recipients/${d.signer.id}`, { name: 'Trocado' }),
  ],
  ['v1 tirar destinatário', 'DRAFT', (p, d) => v1(p, 'DELETE', `/${d.number}/recipients/${d.signer.id}`)],
  [
    'v1 criar campo',
    'DRAFT',
    (p, d) =>
      v1(p, 'POST', `/${d.number}/fields`, {
        recipientId: d.signer.id,
        type: 'SIGNATURE',
        pageNumber: 1,
        pageX: 20,
        pageY: 20,
        pageWidth: 20,
        pageHeight: 5,
      }),
  ],
  [
    'v1 mudar campo',
    'DRAFT',
    (p, d) =>
      v1(p, 'PATCH', `/${d.number}/fields/${d.field.id}`, { recipientId: d.signer.id, type: 'SIGNATURE', pageX: 33 }),
  ],
  ['v1 apagar campo', 'DRAFT', (p, d) => v1(p, 'DELETE', `/${d.number}/fields/${d.field.id}`)],
  [
    'incorporação: updateEmbeddingDocument',
    'DRAFT',
    (p, d) =>
      withPresign(p, `documentId:${d.number}`, 'embeddingPresign.updateEmbeddingDocument', {
        documentId: d.number,
        title: 'Trocado',
        recipients: d.recipients.map(({ id, email, role }) => ({ id, email, name: 'Trocado', role, fields: [] })),
      }),
  ],
  [
    'incorporação: updateEmbeddingEnvelope',
    'DRAFT',
    (p, d) =>
      withPresign(
        p,
        `envelopeId:${d.id}`,
        'embeddingPresign.updateEmbeddingEnvelope',
        multipart(
          {
            envelopeId: d.id,
            data: {
              title: 'Trocado',
              envelopeItems: [{ id: d.itemId, title: 'Arquivo trocado', order: 1 }],
              recipients: d.recipients.map(({ id, email, role }) => ({ id, email, name: 'Trocado', role, fields: [] })),
              attachments: [],
            },
          },
          [],
        ),
      ),
  ],
];

beforeEach(() => {
  db('delete from "RateLimit"');
});

before(async () => {
  if (!admin.email || !admin.password) {
    return;
  }

  assertNoPaidGeminiCalls();
  db('delete from "RateLimit"');
  adminCookie = await signIn(admin.email, admin.password);

  const name = `Unidade Permissao ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));
  organisationId = db(`select id from "Organisation" where name = '${name}'`);
  db(`insert into "RevalleUnit" ("organisationId", "hrUnitName") values ('${organisationId}', 'TESTE PERM ${RUN}')`);
  await ok(
    trpcAs(adminCookie, 'mutation', 'team.create', {
      organisationId,
      teamName: 'Time Permissao',
      teamUrl: `perm-${RUN}`,
      inheritMembers: false,
    }),
  );
  teamId = Number(db(`select id from "Team" where url = 'perm-${RUN}'`));

  for (const [key, role] of [
    ['dono', 'MEMBER'],
    ['membro', 'MEMBER'],
    ['colega', 'MEMBER'],
    ['gerente', 'MANAGER'],
    ['admintime', 'ADMIN'],
    ['financeiro', null],
    ['fora', null],
  ]) {
    people[key] = await createPerson(key);

    if (role) {
      await addToTeam(people[key], role);
      people[key].token = await tokenFor(people[key]);
    } else {
      people[key].teamId = personalTeamOf(people[key]);
    }
  }

  // O Financeiro cobre esta unidade: nem assim altera documento comum.
  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.finance.adminSetMember', { userId: people.financeiro.id, member: true }),
  );
  db(
    `insert into "RevalleUnitScope" ("userId", "organisationId") values (${people.financeiro.id}, '${organisationId}') on conflict do nothing`,
  );
  await ensureInvoiceAccounts(adminCookie);

  people.folderId = (
    await ok(
      call(people.gerente, 'mutation', 'folder.createFolder', { name: `Pasta destino ${RUN}`, type: 'DOCUMENT' }),
    )
  ).id;
});

// ─── 1. Alterar documento, rota por rota ─────────────────────────────

/** Quem não manda: o status esperado e o documento intacto. Devolve as falhas, uma linha cada. */
const refusals = async (route, status, run, expected) => {
  const failures = [];
  let doc = await newDoc(status);
  let shot = snapshot(doc.id);

  for (const [who, want] of Object.entries(expected)) {
    const res = await run(people[who], doc);
    const changed = snapshot(doc.id) !== shot;
    const { code, userMessage } = errorOf(res);

    if (res.status !== want || changed) {
      failures.push(`${route} | ${who} | HTTP ${res.status} (esperado ${want}) | ${changed ? 'ALTEROU' : 'intacto'}`);
    } else if (want === 403 && code && (code !== FORBIDDEN || !/quem enviou/.test(userMessage ?? ''))) {
      failures.push(`${route} | ${who} | recusa sem o motivo: ${code} ${userMessage}`);
    }

    if (changed) {
      doc = await newDoc(status);
      shot = snapshot(doc.id);
    }
  }

  return failures;
};

const allowances = async (route, status, run, who) => {
  const failures = [];

  for (const key of who) {
    const doc = await newDoc(status);
    const shot = snapshot(doc.id);
    const res = await run(people[key], doc);

    if (res.status !== 200 || snapshot(doc.id) === shot) {
      failures.push(`${route} | ${key} não conseguiu | HTTP ${res.status} ${res.text.slice(0, 300)}`);
    }
  }

  return failures;
};

const NO_SNAPSHOT_CHANGE = /setInvoiceFlag|setFileKind/;

sessionTest('telas e rotas antigas: quem só recebeu (403), quem não tem nada com o documento (404)', async (t) => {
  const failures = [];

  for (const [route, status, run] of SESSION_ROUTES) {
    db('delete from "RateLimit"');
    failures.push(
      ...(await refusals(route, status, run, {
        membro: 403,
        // Rascunho ainda não chegou a quem é de fora do time: para essa pessoa ele não existe.
        fora: status === 'DRAFT' ? 404 : 403,
        colega: 404,
        financeiro: 404,
        // Quem não é de unidade nenhuma tem o envio travado pelo espaço pessoal (v.27), antes da regra.
        ...(/distribute/.test(route) && !/redistribute/.test(route) ? { fora: 400, financeiro: 400 } : {}),
      })),
    );
  }

  t.diagnostic(`${SESSION_ROUTES.length} rotas, ${failures.length} falhas`);
  assert.equal(failures.length, 0, `\n${failures.join('\n')}`);
});

sessionTest('telas e rotas antigas: quem enviou, Gerente e Administrador do time alteram', async () => {
  const failures = [];

  for (const [route, status, run] of SESSION_ROUTES) {
    db('delete from "RateLimit"');

    if (NO_SNAPSHOT_CHANGE.test(route)) {
      for (const who of ['dono', 'gerente', 'admintime']) {
        const res = await run(people[who], await newDoc(status));

        if (res.status !== 200) {
          failures.push(`${route} | ${who} não conseguiu | HTTP ${res.status} ${res.text.slice(0, 300)}`);
        }
      }
    } else {
      failures.push(...(await allowances(route, status, run, ['dono', 'gerente', 'admintime'])));
    }
  }

  assert.equal(failures.length, 0, `\n${failures.join('\n')}`);
});

sessionTest('API v1 e v2 e incorporação: a mesma regra, com o token de cada pessoa', async (t) => {
  const failures = [];

  for (const [route, status, run] of API_ROUTES) {
    db('delete from "RateLimit"');
    failures.push(...(await refusals(route, status, run, { membro: 403, colega: 404 })));
    failures.push(...(await allowances(route, status, run, ['dono', 'gerente'])));
  }

  t.diagnostic(`${API_ROUTES.length} rotas, ${failures.length} falhas`);
  assert.equal(failures.length, 0, `\n${failures.join('\n')}`);
});

// ─── Lote ────────────────────────────────────────────────────────────

sessionTest('lote, mover: vai o que é da pessoa, o resto fica e a resposta diz quantos', async () => {
  const own = await newDoc('PENDING');
  const received = await newDoc('PENDING', { owner: people.gerente });
  const move = (person, ids) =>
    call(person, 'mutation', 'envelope.bulk.move', {
      envelopeIds: ids,
      envelopeType: 'DOCUMENT',
      folderId: people.folderId,
    });
  const folderOf = (doc) => db(`select coalesce("folderId", '-') from "Envelope" where id = '${doc.id}'`);

  const only = await move(people.membro, [own.id, received.id]);

  assert.deepEqual([folderOf(own), folderOf(received)], ['-', '-'], `quem só recebeu moveu: ${only.text}`);
  assert.equal(data(only)?.movedCount, 0, only.text);
  assert.equal(data(only)?.failures?.length, 2, only.text);

  const mine = await ok(move(people.dono, [own.id, received.id]));

  assert.equal(mine.movedCount, 1);
  assert.deepEqual(mine.failures, [{ envelopeId: received.id, reason: 'FORBIDDEN' }]);
  assert.deepEqual([folderOf(own), folderOf(received)], [people.folderId, '-']);

  const all = await ok(move(people.gerente, [own.id, received.id]));

  assert.equal(all.movedCount, 2);
  assert.deepEqual(all.failures, []);
});

sessionTest('lote, cancelar: quem só recebeu não cancela', async () => {
  const doc = await newDoc('PENDING');
  const res = await ok(call(people.membro, 'mutation', 'envelope.bulk.cancel', { envelopeIds: [doc.id] }));

  assert.equal(res.cancelledCount, 0);
  assert.equal(db(`select status from "Envelope" where id = '${doc.id}'`), 'PENDING');
});

// ─── O que continua valendo ──────────────────────────────────────────

sessionTest(
  'quem só recebeu continua vendo e baixando; o assinante sem conta continua assinando pelo link',
  async () => {
    const doc = await newDoc('PENDING');

    assert.equal((await call(people.membro, 'query', 'envelope.get', { envelopeId: doc.id })).status, 200);
    assert.equal((await call(people.membro, 'query', 'envelope.attachment.find', { envelopeId: doc.id })).status, 200);

    const token = db(`select token from "Recipient" where id = ${doc.signer.id}`);
    const page = await fetch(`${BASE_URL}/sign/${token}`);

    assert.equal(page.status, 200);
  },
);

sessionTest('modelos seguem como estão: o Membro do time ainda edita o modelo de um colega', async () => {
  const created = await retryCreateOnStaleSocket(() =>
    createEnvelope({
      title: `[TESTE] modelo ${RUN}`,
      type: 'TEMPLATE',
      apiToken: people.dono.token,
      recipients: [{ email: SIGNER }],
    }),
  );

  assert.equal(created.status, 200, created.text);

  const res = await call(people.colega, 'mutation', 'envelope.update', {
    envelopeId: created.id,
    data: { title: 'Modelo trocado' },
  });

  assert.equal(res.status, 200, res.text);

  const moved = await call(people.colega, 'mutation', 'envelope.bulk.move', {
    envelopeIds: [created.id],
    envelopeType: 'TEMPLATE',
    folderId: null,
  });

  assert.equal(data(moved)?.movedCount, 1, moved.text);
});

sessionTest('papel tirado no meio: o Gerente que virou Membro deixa de alterar na hora', async () => {
  const doc = await newDoc('PENDING');
  const person = await createPerson('exgerente');

  await addToTeam(person, 'MANAGER');

  const rename = () =>
    call(person, 'mutation', 'envelope.update', { envelopeId: doc.id, data: { externalId: `x${Date.now()}` } });

  assert.equal((await rename()).status, 200);

  db(
    `update "OrganisationGroupMember" gm set "groupId" = tgb."organisationGroupId"
       from "TeamGroup" tgm, "TeamGroup" tgb, "OrganisationMember" m, "OrganisationGroup" g
       where tgm."teamId" = ${teamId} and tgm."teamRole" = 'MANAGER' and tgb."teamId" = ${teamId} and tgb."teamRole" = 'MEMBER'
         and g.id = tgb."organisationGroupId" and g.type = 'INTERNAL_TEAM'
         and gm."groupId" = tgm."organisationGroupId" and gm."organisationMemberId" = m.id and m."userId" = ${person.id}`,
  );

  // Como Membro ele nem vê mais o documento dos outros.
  assert.equal((await rename()).status, 404);
});

sessionTest('Financeiro na nota da unidade dele: aprova e corrige, mas não altera o documento', async () => {
  const doc = await newDoc('PENDING');

  await ok(trpcAs(adminCookie, 'mutation', 'revalle.invoice.markAsInvoice', { envelopeId: doc.id }));

  const shot = db(`select row(title, "externalId", "folderId")::text from "Envelope" where id = '${doc.id}'`);

  for (const [route, input] of [
    ['envelope.update', { envelopeId: doc.id, data: { externalId: 'trocado' } }],
    ['envelope.recipient.updateMany', { envelopeId: doc.id, data: [{ id: doc.signer.id, name: 'Trocado' }] }],
    ['envelope.redistribute', { envelopeId: doc.id, recipients: [doc.signer.id] }],
  ]) {
    const res = await call(people.financeiro, 'mutation', route, input);

    assert.ok([403, 404].includes(res.status), `${route}: HTTP ${res.status} ${res.text}`);
  }

  assert.equal(db(`select row(title, "externalId", "folderId")::text from "Envelope" where id = '${doc.id}'`), shot);

  // Quem só recebeu a nota também não mexe na conta nem no centro dela.
  for (const [route, input] of [
    ['revalle.invoice.setChoice', { envelopeId: doc.id, choice: { code: '2.1.03' } }],
    ['revalle.invoice.setCostCenter', { envelopeId: doc.id, code: '101' }],
  ]) {
    const res = await call(people.membro, 'mutation', route, input);

    assert.equal(res.status, 403, `${route}: ${res.text}`);
  }

  await ok(
    trpcAs(people.financeiro.cookie, 'mutation', 'revalle.finance.approve', {
      envelopeId: doc.id,
      code: '2.1.03',
      costCenterCode: '101',
    }),
  );
});

sessionTest('time que acompanha o contrato: reenvia pela tela dele, e não altera o documento', async () => {
  const juazeiro = db(
    `select u."organisationId" from "RevalleUnit" u join "Organisation" o on o.id = u."organisationId" where o.name = 'Juazeiro'`,
  );
  const dpTeam = Number(
    db(`select id from "Team" where "organisationId" = '${juazeiro}' and name = 'Departamento Pessoal'`),
  );
  const dp = await createPerson('acompanha');

  await ok(
    trpcAs(adminCookie, 'mutation', 'revalle.people.save', {
      userId: dp.id,
      primaryOrganisationId: juazeiro,
      units: [{ organisationId: juazeiro, teams: [{ teamId: dpTeam }] }],
      isFinanceMember: false,
      isAccountingMember: false,
      scopeOrganisationIds: [],
    }),
  );
  dp.teamId = dpTeam;

  const doc = await newDoc('PENDING');
  const contractId = `cc-perm-${RUN}`;
  const queueId = `ccq-perm-${RUN}`;

  db(
    `insert into "RevalleCollaboratorContract" (id, title, status, "createdById", "updatedAt") values ('${contractId}', '[TESTE] perm ${RUN}', 'SENDING', ${people.dono.id}, now())`,
  );
  db(
    `insert into "RevalleCollaboratorContractTeam" ("contractId", "standardTeamId", "grantedById") select '${contractId}', id, ${people.dono.id} from "RevalleStandardTeam" where name = 'Departamento Pessoal'`,
  );
  db(
    `insert into "RevalleBulkSendQueue" (id, "envelopeId", "recipientId", email, "contractId", status, name, "sentAt", "updatedAt") values ('${queueId}', '${doc.id}', ${doc.signer.id}, '${SIGNER}', '${contractId}', 'SENT', 'Pessoa', now(), now())`,
  );

  try {
    for (const [route, input] of [
      ['envelope.update', { envelopeId: doc.id, data: { externalId: 'trocado' } }],
      ['envelope.redistribute', { envelopeId: doc.id, recipients: [doc.signer.id] }],
      ['envelope.recipient.delete', { recipientId: doc.signer.id }],
    ]) {
      const res = await call(dp, 'mutation', route, input);

      assert.equal(res.status, 404, `${route}: ${res.text}`);
    }

    await ok(call(dp, 'mutation', 'revalle.collaboratorContract.page.resend', { contractId, queueId }));

    // Sem o time marcado no contrato, nem o reenvio.
    db(`delete from "RevalleCollaboratorContractTeam" where "contractId" = '${contractId}'`);
    db(`update "RevalleBulkSendQueue" set "resentAt" = null where id = '${queueId}'`);
    assert.equal(
      (await call(dp, 'mutation', 'revalle.collaboratorContract.page.resend', { contractId, queueId })).status,
      403,
    );
  } finally {
    db(`delete from "RevalleCollaboratorContract" where id = '${contractId}'`);
  }
});

sessionTest(
  'e-mail de time: o Gerente do time dono do e-mail que enviou altera; o Membro que recebeu, não',
  async () => {
    const doc = await newDoc('PENDING');

    db(
      `insert into "TeamEmail" ("teamId", "createdAt", name, email) values (${teamId}, now(), 'Conta do time', '${people.dono.email}')`,
    );

    try {
      const rename = (person) =>
        call(person, 'mutation', 'envelope.update', { envelopeId: doc.id, data: { externalId: `e${Date.now()}` } });

      assert.equal((await rename(people.gerente)).status, 200);
      assert.equal((await rename(people.membro)).status, 403);
    } finally {
      db(`delete from "TeamEmail" where "teamId" = ${teamId}`);
    }
  },
);

sessionTest('editor aberto pelo endereço: só quem pode alterar; o editor antigo manda para o aviso', async () => {
  const doc = await newDoc('PENDING');
  const open = (person) => call(person, 'query', 'envelope.editor.get', { envelopeId: doc.id });

  for (const who of ['dono', 'gerente', 'admintime']) {
    assert.equal((await open(people[who])).status, 200, who);
  }

  const refused = await open(people.membro);

  assert.equal(refused.status, 403, refused.text);
  assert.equal(errorOf(refused).code, FORBIDDEN);
  assert.equal((await open(people.colega)).status, 404);

  // O documento de API v1 (editor antigo): a página responde o redirecionamento.
  db(`update "Envelope" set "internalVersion" = 1 where id = '${doc.id}'`);

  const legacy = (person) =>
    fetch(`${BASE_URL}/t/perm-${RUN}/documents/${doc.id}/legacy_editor`, {
      headers: { Cookie: person.cookie },
      redirect: 'manual',
    });

  assert.equal((await legacy(people.dono)).status, 200);

  const bounced = await legacy(people.membro);

  assert.equal(bounced.status, 302);
  assert.match(bounced.headers.get('location') ?? '', new RegExp(`/documents/${doc.id}/edit$`));
});

// ─── 2. Pastas ───────────────────────────────────────────────────────

const newFolder = async (person, extra = {}) =>
  await ok(
    call(person, 'mutation', 'folder.createFolder', { name: `Pasta ${++counter} ${RUN}`, type: 'DOCUMENT', ...extra }),
  );

const folderRow = (id) =>
  db(
    `select row(name, "parentId", visibility, pinned, "userId", "teamId", type)::text from "Folder" where id = '${id}'`,
  );

sessionTest('pasta: renomear, mover, mudar quem vê, fixar e apagar, só quem criou ou o Gerente do time', async () => {
  const failures = [];
  const other = await newFolder(people.gerente);
  const actions = {
    renomear: (p, f) => call(p, 'mutation', 'folder.updateFolder', { folderId: f.id, data: { name: 'Nome trocado' } }),
    mover: (p, f) => call(p, 'mutation', 'folder.updateFolder', { folderId: f.id, data: { parentId: other.id } }),
    'quem vê': (p, f) =>
      call(p, 'mutation', 'folder.updateFolder', { folderId: f.id, data: { visibility: 'MANAGER_AND_ABOVE' } }),
    fixar: (p, f) => call(p, 'mutation', 'folder.updateFolder', { folderId: f.id, data: { pinned: true } }),
    apagar: (p, f) => call(p, 'mutation', 'folder.deleteFolder', { folderId: f.id }),
    'v2 renomear': (p, f) => v2(p, '/folder/update', { folderId: f.id, data: { name: 'Nome trocado' } }),
    'v2 apagar': (p, f) => v2(p, '/folder/delete', { folderId: f.id }),
  };

  for (const type of ['DOCUMENT', 'TEMPLATE']) {
    for (const [action, run] of Object.entries(actions)) {
      if (type === 'TEMPLATE' && action === 'mover') {
        continue;
      }

      db('delete from "RateLimit"');

      const folder = await newFolder(people.dono, { type });
      const before = folderRow(folder.id);
      const refused = await run(people.colega, folder);

      if (folderRow(folder.id) !== before || refused.status !== 403) {
        failures.push(
          `${type} ${action} | colega | HTTP ${refused.status} | ${folderRow(folder.id) === before ? 'intacta' : 'ALTEROU'}`,
        );
      } else if (!action.startsWith('v2')) {
        assert.equal(errorOf(refused).code, FOLDER_FORBIDDEN);
        assert.match(errorOf(refused).userMessage, /quem criou/);
      }

      for (const who of ['dono', 'gerente', 'admintime']) {
        const target = await newFolder(people.dono, { type });
        const was = folderRow(target.id);
        const res = await run(people[who], target);

        if (res.status !== 200 || folderRow(target.id) === was) {
          failures.push(`${type} ${action} | ${who} não conseguiu | HTTP ${res.status} ${res.text.slice(0, 200)}`);
        }
      }
    }
  }

  const folder = await newFolder(people.dono);

  assert.equal(
    (await call(people.fora, 'mutation', 'folder.deleteFolder', { folderId: folder.id })).status,
    404,
    'quem é de fora do time alcançou a pasta',
  );
  assert.equal(failures.length, 0, `\n${failures.join('\n')}`);
});

sessionTest('pasta: quem vê guarda nela o próprio documento e cria subpasta', async () => {
  const folder = await newFolder(people.dono);
  const doc = await newDoc('PENDING', { owner: people.colega });

  await ok(call(people.colega, 'mutation', 'envelope.update', { envelopeId: doc.id, data: { folderId: folder.id } }));
  assert.equal(db(`select "folderId" from "Envelope" where id = '${doc.id}'`), folder.id);

  const sub = await newFolder(people.colega, { parentId: folder.id });

  assert.equal(db(`select "parentId" from "Folder" where id = '${sub.id}'`), folder.id);
});

sessionTest(
  'pasta apagada: as subpastas saem e nenhum documento some, nem o assinado; todos voltam para o Início',
  async () => {
    const folder = await newFolder(people.dono);
    const sub = await newFolder(people.colega, { parentId: folder.id });
    const deep = await newFolder(people.dono, { parentId: sub.id });
    const docs = [await newDoc(), await newDoc('PENDING'), await newDoc('PENDING', { owner: people.colega })];
    const [draft, signed, colleague] = docs;

    db(`update "Envelope" set status = 'COMPLETED', "completedAt" = now() where id = '${signed.id}'`);
    db(`update "Envelope" set "folderId" = '${folder.id}' where id = '${draft.id}'`);
    db(`update "Envelope" set "folderId" = '${deep.id}' where id = '${signed.id}'`);
    db(`update "Envelope" set "folderId" = '${sub.id}' where id = '${colleague.id}'`);

    await ok(call(people.dono, 'mutation', 'folder.deleteFolder', { folderId: folder.id }));

    assert.equal(db(`select count(*) from "Folder" where id in ('${folder.id}', '${sub.id}', '${deep.id}')`), '0');

    for (const doc of docs) {
      assert.equal(
        db(
          `select concat_ws(',', coalesce("folderId", 'inicio'), ("deletedAt" is null)::text) from "Envelope" where id = '${doc.id}'`,
        ),
        'inicio,true',
      );
    }

    const listed = await ok(call(people.dono, 'query', 'document.findDocumentsInternal', { perPage: 100, query: RUN }));

    assert.ok(
      listed.data.some((row) => row.envelopeId === signed.id),
      'o assinado sumiu da lista de quem enviou',
    );
  },
);

// ─── 3. Sair da unidade ──────────────────────────────────────────────

const isMember = (person, orgId = organisationId) =>
  db(`select count(*) from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${orgId}'`) ===
  '1';
const ownerOf = (doc) => Number(db(`select "userId" from "Envelope" where id = '${doc.id}'`));

sessionTest(
  'sair da unidade: recusado para Membro, Gerente e admin do sistema; os documentos não mudam de dono',
  async () => {
    const doc = await newDoc('PENDING');
    const failures = [];

    for (const who of ['dono', 'gerente']) {
      const res = await call(people[who], 'mutation', 'organisation.leave', { organisationId });

      if (res.status !== 409 || !isMember(people[who])) {
        failures.push(`${who} | HTTP ${res.status} | ${isMember(people[who]) ? 'ficou' : 'SAIU'}`);
      } else {
        assert.equal(errorOf(res).code, UNIT_LEAVE);
        assert.match(errorOf(res).userMessage, /TI/);
      }
    }

    assert.equal(ownerOf(doc), people.dono.id, `os documentos de quem saiu mudaram de dono\n${failures.join('\n')}`);
    assert.equal(failures.length, 0, failures.join('\n'));

    const adminPerson = await createPerson('adminsist');

    await addToTeam(adminPerson, 'MEMBER');
    db(`update "User" set roles = array['USER','ADMIN']::"Role"[] where id = ${adminPerson.id}`);

    try {
      const res = await call(adminPerson, 'mutation', 'organisation.leave', { organisationId });

      assert.equal(res.status, 409, res.text);
      assert.ok(isMember(adminPerson));
    } finally {
      db(`update "User" set roles = array['USER']::"Role"[] where id = ${adminPerson.id}`);
    }
  },
);

sessionTest('sair da unidade por outro caminho: a pessoa não se tira do time nem da organização', async () => {
  const memberId = db(
    `select id from "OrganisationMember" where "userId" = ${people.gerente.id} and "organisationId" = '${organisationId}'`,
  );
  const teamGroupId = db(
    `select tg.id from "TeamGroup" tg join "OrganisationGroup" g on g.id = tg."organisationGroupId" where tg."teamId" = ${teamId} and tg."teamRole" = 'MANAGER' and g.type = 'INTERNAL_TEAM'`,
  );
  const groupsBefore = db(
    `select count(*) from "OrganisationGroupMember" where "organisationMemberId" = '${memberId}'`,
  );

  for (const [route, input] of [
    ['organisation.member.delete', { organisationId, organisationMemberId: memberId }],
    ['organisation.member.deleteMany', { organisationId, organisationMemberIds: [memberId] }],
    ['team.member.delete', { teamId, memberId }],
    ['team.member.update', { teamId, memberId, data: { role: 'MEMBER' } }],
    ['team.group.delete', { teamId, teamGroupId }],
  ]) {
    const res = await call(people.gerente, 'mutation', route, input);

    assert.ok([403, 404].includes(res.status), `${route}: HTTP ${res.status} ${res.text}`);
  }

  assert.ok(isMember(people.gerente));
  assert.equal(
    db(`select count(*) from "OrganisationGroupMember" where "organisationMemberId" = '${memberId}'`),
    groupsBefore,
  );
});

sessionTest('excluir a própria conta estando numa unidade: recusado; o admin continua excluindo', async () => {
  const person = await createPerson('contapropria');

  await addToTeam(person, 'MEMBER');

  const res = await call(person, 'mutation', 'profile.deleteAccount', undefined);

  assert.equal(res.status, 409, res.text);
  assert.equal(errorOf(res).code, UNIT_LEAVE);
  assert.match(errorOf(res).userMessage, /TI/);
  assert.ok(isMember(person));

  await ok(trpcAs(adminCookie, 'mutation', 'admin.user.delete', { id: person.id }));
  assert.equal(db(`select count(*) from "User" where id = ${person.id}`), '0');

  // Quem não está em unidade nenhuma ainda exclui a própria conta.
  const loose = await createPerson('contasolta');

  loose.teamId = personalTeamOf(loose);
  await ok(call(loose, 'mutation', 'profile.deleteAccount', undefined));
  assert.equal(db(`select count(*) from "User" where id = ${loose.id}`), '0');
});

sessionTest('organização que não é unidade: sair continua igual, e os documentos passam para o dono dela', async () => {
  const name = `Organizacao comum ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const orgId = db(`select id from "Organisation" where name = '${name}'`);
  const person = await createPerson('comum');

  db(
    `insert into "OrganisationMember" (id, "userId", "organisationId", "updatedAt") values ('member_perm_${RUN}', ${person.id}, '${orgId}', now())`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'gm_perm_${RUN}', id, 'member_perm_${RUN}' from "OrganisationGroup" where "organisationId" = '${orgId}' and type = 'INTERNAL_ORGANISATION' and "organisationRole" = 'MEMBER'`,
  );
  assert.ok(isMember(person, orgId));
  await ok(call(person, 'mutation', 'organisation.leave', { organisationId: orgId }));
  assert.ok(!isMember(person, orgId));
});

sessionTest('Admin tira um membro: continua transferindo os documentos para o dono da organização', async () => {
  const person = await createPerson('retirado');

  await addToTeam(person, 'MEMBER');
  person.token = await tokenFor(person);

  const doc = await newDoc('PENDING', { owner: person });
  const memberId = db(
    `select id from "OrganisationMember" where "userId" = ${person.id} and "organisationId" = '${organisationId}'`,
  );

  await ok(
    trpcAs(adminCookie, 'mutation', 'admin.organisationMember.delete', {
      organisationId,
      organisationMemberId: memberId,
    }),
  );

  assert.ok(!isMember(person));
  assert.equal(ownerOf(doc), Number(db(`select "ownerUserId" from "Organisation" where id = '${organisationId}'`)));

  // Em "Pessoas" (`revalle.units`), os documentos continuam no nome de quem saiu, como o texto da tela diz.
  const other = await createPerson('retiradopessoas');

  await addToTeam(other, 'MEMBER');
  other.token = await tokenFor(other);

  const kept = await newDoc('PENDING', { owner: other });

  await ok(trpcAs(adminCookie, 'mutation', 'revalle.units.removeMember', { organisationId, userId: other.id }));
  assert.ok(!isMember(other));
  assert.equal(ownerOf(kept), other.id);
});

// ─── 4. Telas ────────────────────────────────────────────────────────

sessionTest('telas: menus, editor alheio, pastas, sair da unidade e aviso no Admin (1280 e 390)', async (t) => {
  const name = `Organizacao tela ${RUN}`;

  await ok(trpcAs(adminCookie, 'mutation', 'organisation.create', { name }));

  const sent = await newDoc('PENDING', { title: `[TESTE] tela enviado ${RUN}` });
  const second = await newDoc('PENDING', { title: `[TESTE] tela segundo ${RUN}` });
  const folder = await newFolder(people.dono, { name: `Pasta tela ${RUN}` });

  // Uma organização comum para a colega: nela o "Sair" continua.
  const orgId = db(`select id from "Organisation" where name = '${name}'`);

  db(
    `insert into "OrganisationMember" (id, "userId", "organisationId", "updatedAt") values ('member_tela_${RUN}', ${people.membro.id}, '${orgId}', now())`,
  );
  db(
    `insert into "OrganisationGroupMember" (id, "groupId", "organisationMemberId") select 'gm_tela_${RUN}', id, 'member_tela_${RUN}' from "OrganisationGroup" where "organisationId" = '${orgId}' and type = 'INTERNAL_ORGANISATION' and "organisationRole" = 'MEMBER'`,
  );

  const browser = await runBrowserScript({
    script: 'document-permissions.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      teamUrl: `perm-${RUN}`,
      teamId,
      organisationId,
      run: RUN,
      cookies: {
        owner: people.dono.cookie,
        member: people.membro.cookie,
        manager: people.gerente.cookie,
        admin: adminCookie,
      },
      titles: { sent: `[TESTE] tela enviado ${RUN}`, second: `[TESTE] tela segundo ${RUN}` },
      ids: { sent: sent.id, second: second.id },
      folderName: folder.name,
      unitName: `Unidade Permissao ${RUN}`,
      commonName: name,
      memberEmail: people.membro.email,
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
    timeout: 480_000,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
