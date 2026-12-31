// v.74: as telas sem desenho de assinatura, num navegador de verdade (`tests/browser/stamp-ui.browser.mjs`): assinar (V1 e
// V2), concluído, cadastro e perfil. A página de assinar também é conferida sem navegador: um erro no
// aviso do selo derruba a página inteira (500). Tudo fictício; quem assina usa e-mail de fora, que não exige conta.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';

import {
  BASE_URL,
  completeWithCode,
  createEnvelope,
  db,
  distribute,
  hasPlaywrightImage,
  retryCreateOnStaleSocket,
  runBrowserScript,
  signIn,
  trpc,
} from './helpers.mjs';

const admin = { email: process.env.REVSIGN_ADMIN_EMAIL, password: process.env.REVSIGN_ADMIN_PASSWORD };
const MARIA = { cpf: '39053344705', birthDate: '07/03/1990' };
const unique = (label) => `selo-${label}-${Date.now()}@example.com`;
const fx = {};

const gate = async (token) => {
  db('delete from "RateLimit"');
  await trpc('revalle.gate.acceptTerm', { token, termVersion: '1' });
  await trpc('revalle.gate.verifyIdentity', { token, ...MARIA });

  const confirmed = await trpc('revalle.gate.confirmIdentity', { token, isMe: true });

  assert.equal(confirmed.status, 200, confirmed.text);
};

const createV2 = async (label) => {
  const email = unique(label);
  const created = await retryCreateOnStaleSocket(() => createEnvelope({ recipients: [{ email }] }));

  assert.equal(created.status, 200, created.text);

  const [recipient] = await distribute(created.id);

  await gate(recipient.token);

  return { id: created.id, email, token: recipient.token, secondaryId: created.envelope.secondaryId };
};

const createV1 = async () => {
  const form = new FormData();
  const field = { type: 'SIGNATURE', pageNumber: 1, pageX: 10, pageY: 80, width: 30, height: 8 };

  form.append(
    'payload',
    JSON.stringify({
      title: `[TESTE] selo v1 ${Date.now()}`,
      meta: { distributionMethod: 'NONE' },
      recipients: [{ email: unique('v1'), name: 'Teste', role: 'SIGNER', fields: [field] }],
    }),
  );
  form.append('file', new File([readFileSync('assets/example.pdf')], 'example.pdf', { type: 'application/pdf' }));

  const res = await retryCreateOnStaleSocket(() =>
    fetch(`${BASE_URL}/api/v2-beta/document/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.REVSIGN_API_TOKEN}` },
      body: form,
    }),
  );
  const body = await res.json();

  assert.equal(res.status, 200, JSON.stringify(body));

  const [recipient] = await distribute(body.envelopeId);

  await gate(recipient.token);

  return { token: recipient.token };
};

before(async () => {
  fx.v2 = await createV2('v2');
  fx.v1 = await createV1();
  fx.done = await createV2('concluido');

  const completion = await completeWithCode({
    token: fx.done.token,
    documentId: Number.parseInt(fx.done.secondaryId.split('_')[1], 10),
    email: fx.done.email,
  });

  assert.equal(completion.status, 200, completion.text);
});

test('a página de assinar abre (V1 e V2) e a de concluído também', async () => {
  for (const url of [`/sign/${fx.v2.token}`, `/sign/${fx.v1.token}`, `/sign/${fx.done.token}/complete`]) {
    assert.equal((await fetch(`${BASE_URL}${url}`)).status, 200);
  }
});

test('nenhuma tela pede desenho, digitação ou imagem da assinatura', async (t) => {
  if (!hasPlaywrightImage() || !admin.email || !admin.password) {
    t.skip('sem a imagem do Playwright ou sem credenciais de admin');

    return;
  }

  const browser = await runBrowserScript({
    script: 'stamp-ui.browser.mjs',
    payload: {
      baseUrl: BASE_URL,
      cookie: await signIn(admin.email, admin.password),
      signTokens: { v2: fx.v2.token, v1: fx.v1.token },
      completedToken: fx.done.token,
    },
    shotDir: process.env.REVSIGN_F9_SHOTS,
  });

  t.diagnostic(browser.stdout);
  assert.equal(browser.status, 0, `${browser.stdout}\n${browser.stderr}`);
});
