// Caixa de texto de quem envia (v.50): várias por arquivo, em qualquer documento (aqui um documento comum, sem nota). No
// rascunho, quem edita os campos cria, move, escreve e tira; o texto é um parágrafo só (quebras viram espaço), até 96
// letras (mais que isso é recusado); outro usuário e o arquivo de outro envelope dão 404; até 20 caixas por arquivo;
// depois do envio nada muda (400). Quem assina recebe as caixas com o envelope; duplicar leva as caixas; o PDF selado
// tem o texto dentro da caixa, só nas páginas do arquivo (nunca no certificado), e a caixa vazia não imprime nada.
// Sessão: REVSIGN_USER_* (dono do REVSIGN_API_TOKEN), mais uma conta de teste nova para o "outro usuário".

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, beforeEach, test } from 'node:test';
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

import './account-autologin.mjs'; // conta obrigatória: entra na conta de quem assina pelo e-mail da empresa
import { sessionFor } from './account-helpers.mjs';
import {
  assertNoPaidGeminiCalls,
  BASE_URL,
  completeWithCode,
  createEnvelope,
  db,
  distribute,
  downloadItem,
  fetchIdempotent,
  poppler,
  retryCreateOnStaleSocket,
  signIn,
  trpc,
  trpcAs,
} from './helpers.mjs';

assertNoPaidGeminiCalls();

const user = { email: process.env.REVSIGN_USER_EMAIL, password: process.env.REVSIGN_USER_PASSWORD };

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };
const PAGE = { width: 595, height: 842 };
const FIELD = { width: 30, height: 8 };
// Uma palavra só, para achar no HTML da assinatura e no pdftotext.
const MARK = `CAIXATEXTO${RUN.toUpperCase()}`;
const TEXT = `Centro 201 Armazém ${MARK} pagar até dia 10`;
const RECT = { page: 1, positionX: 10, positionY: 30, width: 50, height: 6 };
const EMPTY_RECT = { page: 1, positionX: 10, positionY: 50, width: 30, height: 5 };

const tmp = mkdtempSync(path.join(tmpdir(), 'revsign-caixa-texto-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let userCookie;

const data = (res) => res.body?.result?.data?.json;
const status = (envelopeId) => db(`select status from "Envelope" where id = '${envelopeId}'`);
const teamHeader = (envelopeId) => ({ 'x-team-id': db(`select "teamId" from "Envelope" where id = '${envelopeId}'`) });
const boxId = (label) => `rtb_teste_${label}_${RUN}`;
const boxText = (id) => db(`select text from "RevalleTextBox" where id = '${id}'`);
const route = (cookie, kind, name, input) =>
  trpcAs(cookie, kind, `revalle.textBox.${name}`, input, teamHeader(input.envelopeId));

const waitStatus = async (envelopeId, wanted, attempts = 45) => {
  for (let i = 0; i < attempts && status(envelopeId) !== wanted; i += 1) {
    await sleep(2000);
  }

  return status(envelopeId);
};

const html = (route) =>
  fetchIdempotent(`${BASE_URL}${route}`, {}, async (res) => ({ status: res.status, text: await res.text() }));

// PDF A4 de duas páginas (um contrato qualquer, sem nota fiscal).
const contractPdf = async (label) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let index = 0; index < 2; index += 1) {
    const page = doc.addPage([PAGE.width, PAGE.height]);

    page.drawText(`Contrato de teste ${label} ${RUN}, página ${index + 1}`, {
      x: 40,
      y: 800,
      size: 10,
      font,
      color: rgb(0, 0, 0),
    });
  }

  const file = path.join(tmp, `contrato-${label}.pdf`);

  writeFileSync(file, Buffer.from(await doc.save()));

  return file;
};

const newDraft = async (label) => {
  const created = await retryCreateOnStaleSocket(async () =>
    createEnvelope({
      recipients: [
        {
          email: `caixa-texto-${label}-${RUN}@revalle.com.br`,
          fields: [{ type: 'SIGNATURE', page: 1, positionX: 10, positionY: 80, ...FIELD }],
        },
      ],
      pdf: await contractPdf(label),
      title: `[TESTE] caixa de texto ${label} ${RUN}`,
    }),
  );

  assert.equal(created.status, 200, created.text);

  return {
    id: created.id,
    item: db(`select id from "EnvelopeItem" where "envelopeId" = '${created.id}' order by "order" limit 1`),
  };
};

const gate = async (token) => {
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);
  db('delete from "RateLimit"');
  await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });
  await trpc('revalle.gate.verifyIdentity', { token, ...MARIA });
  await trpc('revalle.gate.confirmIdentity', { token, isMe: true });
};

// O arquivo selado: o texto por página e as palavras com posição (pdftotext -bbox).
const inspect = async (itemId) => {
  const dir = mkdtempSync(path.join(tmp, 'selado-'));

  writeFileSync(path.join(dir, 'signed.pdf'), await downloadItem(itemId, 'signed'));

  const bbox = poppler(dir, 'pdftotext -bbox /pdf/signed.pdf -');
  const pages = bbox
    .split('<page ')
    .slice(1)
    .map((chunk) =>
      [...chunk.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)<\/word>/g)].map(
        ([, x, y, x2, y2, word]) => ({ x: Number(x), y: Number(y), x2: Number(x2), y2: Number(y2), text: word.trim() }),
      ),
    );

  return pages;
};

const sessionTest = (name, fn) =>
  test(name, async (t) => {
    if (!userCookie) {
      t.skip('credenciais de sessão não informadas');

      return;
    }

    await fn(t);
  });

before(async () => {
  if (!user.email || !user.password) {
    return;
  }

  userCookie = await signIn(user.email, user.password);
});

beforeEach(() => {
  db('delete from "RateLimit"');
});

sessionTest('rascunho: cria, escreve (até 96 letras), move, tira; outro usuário e outro envelope dão 404', async () => {
  const draft = await newDraft('regras');
  const other = await newDraft('outro');
  const base = { envelopeId: draft.id, envelopeItemId: draft.item };

  // Cria com texto de duas linhas: vira um parágrafo só, aparado.
  const created = await route(userCookie, 'mutation', 'create', {
    ...base,
    id: boxId('a'),
    rect: RECT,
    text: '  Linha um\nlinha dois\t ',
  });

  assert.equal(created.status, 200, created.text);
  assert.equal(data(created).text, 'Linha um linha dois');
  assert.equal(boxText(boxId('a')), 'Linha um linha dois');

  // Mais de 96 letras: recusado, e o texto fica como estava.
  const tooLong = await route(userCookie, 'mutation', 'update', { ...base, id: boxId('a'), text: 'x'.repeat(97) });

  assert.equal(tooLong.status, 400, tooLong.text);
  assert.match(tooLong.text, /96 letras/);
  assert.equal(boxText(boxId('a')), 'Linha um linha dois');

  // Exatamente 96: aceito. Criar já com mais de 96: recusado, nada gravado.
  assert.equal(
    (await route(userCookie, 'mutation', 'update', { ...base, id: boxId('a'), text: 'y'.repeat(96) })).status,
    200,
  );
  assert.equal(boxText(boxId('a')).length, 96);

  const createTooLong = await route(userCookie, 'mutation', 'create', {
    ...base,
    id: boxId('longa'),
    rect: RECT,
    text: 'z'.repeat(120),
  });

  assert.equal(createTooLong.status, 400, createTooLong.text);
  assert.equal(boxText(boxId('longa')), '');

  // Mover para fora da página: volta para dentro.
  const moved = await route(userCookie, 'mutation', 'update', {
    ...base,
    id: boxId('a'),
    rect: { page: 1, positionX: 90, positionY: 99, width: 40, height: 6 },
  });

  assert.equal(moved.status, 200, moved.text);
  assert.deepEqual(
    { x: data(moved).positionX, y: data(moved).positionY, w: data(moved).width, h: data(moved).height },
    { x: 60, y: 94, w: 40, h: 6 },
  );

  // O arquivo de outro envelope: 404, nada gravado.
  const foreign = await route(userCookie, 'mutation', 'create', {
    envelopeId: draft.id,
    envelopeItemId: other.item,
    id: boxId('alheia'),
    rect: RECT,
  });

  assert.equal(foreign.status, 404, foreign.text);
  assert.equal(boxText(boxId('alheia')), '');

  // A caixa de um envelope não muda pelo outro envelope.
  const crossed = await route(userCookie, 'mutation', 'update', {
    envelopeId: other.id,
    envelopeItemId: other.item,
    id: boxId('a'),
    text: 'invasão',
  });

  assert.equal(crossed.status, 404, crossed.text);

  // Outro usuário (fora do time do envelope): 404 em tudo.
  const stranger = await sessionFor(`caixa-texto-estranho-${RUN}@revalle.com.br`);

  for (const [kind, name, input] of [
    ['mutation', 'create', { ...base, id: boxId('estranho'), rect: RECT }],
    ['mutation', 'update', { ...base, id: boxId('a'), text: 'mudou' }],
    ['mutation', 'delete', { ...base, id: boxId('a') }],
    ['query', 'find', { envelopeId: draft.id }],
  ]) {
    const res = await trpcAs(stranger, kind, `revalle.textBox.${name}`, input, teamHeader(draft.id));

    assert.equal(res.status, 404, `${name}: ${res.text}`);
  }

  assert.equal(boxText(boxId('a')).length, 96);

  // Até 20 caixas por arquivo.
  for (let index = 1; index < 20; index += 1) {
    const res = await route(userCookie, 'mutation', 'create', { ...base, id: boxId(`n${index}`), rect: RECT });

    assert.equal(res.status, 200, res.text);
  }

  const over = await route(userCookie, 'mutation', 'create', { ...base, id: boxId('n20'), rect: RECT });

  assert.equal(over.status, 400, over.text);
  assert.equal(db(`select count(*) from "RevalleTextBox" where "envelopeItemId" = '${draft.item}'`), '20');

  // Tirar.
  const removed = await route(userCookie, 'mutation', 'delete', { ...base, id: boxId('n1') });

  assert.equal(removed.status, 200, removed.text);
  assert.equal(data(await route(userCookie, 'query', 'find', { envelopeId: draft.id })).boxes.length, 19);
});

sessionTest('enviado: não muda; quem assina recebe as caixas; duplicar leva; o PDF selado tem o texto', async () => {
  const draft = await newDraft('selagem');
  const base = { envelopeId: draft.id, envelopeItemId: draft.item };

  assert.equal(
    (await route(userCookie, 'mutation', 'create', { ...base, id: boxId('s'), rect: RECT, text: TEXT })).status,
    200,
  );
  assert.equal(
    (await route(userCookie, 'mutation', 'create', { ...base, id: boxId('v'), rect: EMPTY_RECT })).status,
    200,
  );

  // Duplicar (ainda no rascunho) leva as caixas, com o texto e o lugar.
  const duplicated = await trpcAs(
    userCookie,
    'mutation',
    'envelope.duplicate',
    { envelopeId: draft.id },
    teamHeader(draft.id),
  );

  assert.equal(duplicated.status, 200, duplicated.text);
  assert.equal(
    db(
      `select string_agg(text || '|' || page || '|' || "positionX" || '|' || "positionY", ',' order by text) from "RevalleTextBox" where "envelopeId" = '${data(duplicated).id}'`,
    ),
    `|1|10|50,${TEXT}|1|10|30`,
  );

  const [recipient] = await distribute(draft.id);

  assert.ok(recipient?.token);

  // Depois do envio: 400 em tudo, e nada muda.
  for (const [name, input] of [
    ['create', { ...base, id: boxId('tarde'), rect: RECT }],
    ['update', { ...base, id: boxId('s'), text: 'mudou depois' }],
    ['delete', { ...base, id: boxId('s') }],
  ]) {
    const res = await route(userCookie, 'mutation', name, input);

    assert.equal(res.status, 400, `${name}: ${res.text}`);
  }

  assert.equal(boxText(boxId('s')), TEXT);

  // Quem assina recebe as caixas com o envelope (a página de assinatura traz o texto).
  await gate(recipient.token);

  const page = await html(`/sign/${recipient.token}`);

  assert.equal(page.status, 200);
  assert.ok(page.text.includes(MARK), 'a página de assinatura não traz o texto da caixa');

  // Assina e conclui: documento comum, a selagem vem sem esperar o Financeiro.
  const fieldId = Number(
    db(`select id from "Field" where "envelopeId" = '${draft.id}' and type = 'SIGNATURE' order by id limit 1`),
  );
  const signed = await trpc('envelope.field.sign', {
    token: recipient.token,
    fieldId,
    fieldValue: { type: 'SIGNATURE', value: 'Teste Digitado' },
  });

  assert.equal(signed.status, 200, signed.text);

  const documentId = Number.parseInt(
    db(`select "secondaryId" from "Envelope" where id = '${draft.id}'`).split('_')[1],
    10,
  );
  const completion = await completeWithCode({ token: recipient.token, documentId, email: recipient.email });

  assert.ok(completion.ok, completion.text);
  db(`delete from "RevalleEmailLink" where cpf = '${MARIA.cpf}'`);
  assert.equal(await waitStatus(draft.id, 'COMPLETED'), 'COMPLETED');

  // O texto está na página 1, dentro da caixa (pode subir só se passasse do pé da página, o que não é o caso), uma vez
  // só; não está na página 2 nem no certificado.
  const pages = await inspect(draft.item);
  const hits = pages.flatMap((words, index) =>
    words.filter((word) => word.text.includes(MARK)).map((word) => ({ ...word, page: index + 1 })),
  );

  assert.equal(hits.length, 1, `texto da caixa encontrado ${hits.length} vezes`);
  assert.equal(hits[0].page, 1);

  const box = {
    x: (RECT.positionX / 100) * PAGE.width,
    y: (RECT.positionY / 100) * PAGE.height,
    x2: ((RECT.positionX + RECT.width) / 100) * PAGE.width,
    y2: ((RECT.positionY + RECT.height) / 100) * PAGE.height,
  };

  assert.ok(
    hits[0].x >= box.x - 1 && hits[0].x2 <= box.x2 + 1 && hits[0].y >= box.y - 1 && hits[0].y2 <= box.y2 + 1,
    `texto (${hits[0].x}, ${hits[0].y}, ${hits[0].x2}, ${hits[0].y2}) fora da caixa (${box.x}, ${box.y}, ${box.x2}, ${box.y2})`,
  );

  const pageOneText = pages[0].map((word) => word.text).join(' ');

  for (const word of ['Centro', '201', 'Armazém', 'pagar', 'dia', '10']) {
    assert.ok(pageOneText.includes(word), `"${word}" não saiu no PDF`);
  }

  // A caixa vazia não imprime nada (nem o "Escreva aqui" do editor).
  assert.ok(!pages.flat().some((word) => word.text === 'Escreva'), 'a caixa vazia imprimiu algo');
});
