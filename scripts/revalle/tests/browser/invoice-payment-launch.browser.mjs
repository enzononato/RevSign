// REVALLE (v.61): chamado por `invoice-payment-launch.test.mjs` (ver `shared.mjs`). Confere, no navegador:
//   - o diálogo de envio de uma nota: Enviar desabilitado sem a forma; a chave PIX diz o tipo e a inválida diz o que falta;
//     com Boleto e sem arquivo de boleto, a caixa "O boleto está no mesmo PDF da nota" aparece e, marcada, traz o
//     vencimento lido da linha digitável; o celular de 390 px sem rolagem lateral. Não envia;
//   - a página da nota enviada pela API: "Não informada", o Financeiro preenche pelo botão; o dono não vê o botão e vê a
//     chave mascarada;
//   - a lista do Financeiro: "A lançar" → marcar pelo lote com o texto da prova → "Lançadas"; "Boletos por vencimento";
//   - v.62: a forma de pagamento no cartão "Pagamento", fora do "O que foi assinado" (o dono vê a chave mascarada ali);
//     num rascunho com 2 notas e um boleto que não casa, cada nota diz "Anexe o boleto desta nota…" e oferece "Boleto
//     desta nota"; escolhido o boleto para a primeira, só a segunda continua pedindo.
//
// Entrada: a URL, o time, o código da execução (`run`, busca), as sessões do dono e do Financeiro, o rascunho e o
// vencimento esperado, a nota da API, a nota aprovada a lançar e o título da nota com boleto no PDF.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const {
  baseUrl,
  teamUrl,
  run,
  ownerCookie,
  financeCookie,
  draftId,
  draftDueDate,
  apiNoteId,
  toLaunchId,
  toLaunchTitle,
  boletoNoteTitle,
  multiDraftId,
} = payload;

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const TEST_PIX_KEY = '11222333000181';

const normalized = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();

const openSendDialog = async (page, id = draftId) => {
  await page.goto(`${baseUrl}/t/${teamUrl}/documents/${id}/edit`, { waitUntil: 'networkidle' });
  await page
    .getByRole('button', { name: /enviar documento/i })
    .filter({ visible: true })
    .first()
    .click();

  const dialog = page.getByRole('dialog');

  await dialog.getByTestId('invoice-account-panel').waitFor();
  await dialog.getByText('Buscando sugestão…').first().waitFor({ state: 'detached', timeout: 40_000 });
  await dialog.getByTestId('invoice-payment-field').first().waitFor();

  return dialog;
};

const waitSubmit = async (page, enabled, timeout = 20_000) => {
  try {
    await page.waitForFunction(
      (wanted) => {
        const button = document.querySelector('[role="dialog"] button[type="submit"]');

        return Boolean(button) && !button.disabled === wanted;
      },
      enabled,
      { timeout },
    );

    return true;
  } catch {
    return false;
  }
};

const typePixKey = async (dialog, key) => {
  const input = dialog.getByTestId('invoice-pix-key');

  await input.fill(key);
  await input.blur();
};

await section('diálogo de envio: chave PIX, chave inválida e boleto no mesmo PDF', async () => {
  const { context, page } = await openAs(ownerCookie, DESKTOP);
  const dialog = await openSendDialog(page);

  report(await waitSubmit(page, false, 3_000), 'sem a forma de pagamento, Enviar desabilitado');
  report(
    (await dialog.getByTestId('invoice-payment-problem').count()) === 1,
    'a nota diz que falta a forma de pagamento',
  );
  await shot(page, 'v61-envio-sem-forma');

  await dialog.getByTestId('invoice-payment-method-pix').click();
  await typePixKey(dialog, 'financeiro.ficticio@exemplo.com.br');
  await dialog.getByTestId('invoice-pix-key-hint').getByText('Chave do tipo E-mail').waitFor();
  report(true, 'o e-mail digitado vira "Chave do tipo E-mail"');

  await typePixKey(dialog, '123');
  await dialog.getByTestId('invoice-payment-problem').waitFor();
  report(await waitSubmit(page, false, 3_000), 'chave inválida: Enviar desabilitado e o aviso do que falta');
  await shot(page, 'v61-envio-pix-invalida');

  await typePixKey(dialog, TEST_PIX_KEY);
  await dialog.getByTestId('invoice-pix-key-hint').getByText('Chave do tipo CNPJ').waitFor();
  await dialog.getByTestId('invoice-payment-problem').waitFor({ state: 'detached', timeout: 20_000 });
  report(await waitSubmit(page, true), 'CNPJ fictício válido: "Chave do tipo CNPJ" e Enviar libera');
  await shot(page, 'v61-envio-pix');

  await dialog.getByTestId('invoice-payment-method-boleto').click();

  const inPdf = dialog.getByTestId('invoice-boleto-in-pdf');

  await inPdf.waitFor();
  report(
    (await normalized(dialog.getByTestId('invoice-payment-problem'))).includes('boleto desta nota'),
    'Boleto sem arquivo: pede o arquivo ou a caixa do boleto no PDF',
  );
  report(await waitSubmit(page, false, 3_000), 'Boleto sem arquivo: Enviar desabilitado');
  await shot(page, 'v61-envio-boleto-sem-arquivo');

  await inPdf.click();
  await dialog.getByTestId('invoice-payment-problem').waitFor({ state: 'detached', timeout: 20_000 });

  const due = dialog.getByTestId('invoice-due-date');

  await page.waitForFunction(
    (wanted) => document.querySelector('[data-testid="invoice-due-date"]')?.value === wanted,
    draftDueDate,
    { timeout: 20_000 },
  );
  report((await due.inputValue()) === draftDueDate, `o vencimento vem da linha digitável da nota (${draftDueDate})`);
  report((await dialog.getByText(/^Lido do boleto:/).count()) === 1, 'a dica "Lido do boleto" aparece');
  report(await waitSubmit(page, true), 'com a caixa marcada, Enviar libera');
  await shot(page, 'v61-envio-boleto-no-pdf');
  await context.close();
});

await section('celular de 390 px: a forma de pagamento cabe', async () => {
  const { context, page } = await openAs(ownerCookie, PHONE);
  const dialog = await openSendDialog(page);
  const field = dialog.getByTestId('invoice-payment-field');

  await field.scrollIntoViewIfNeeded();

  const box = await field.boundingBox();

  report(Boolean(box) && box.x >= -1 && box.x + box.width <= PHONE.width + 1, 'o bloco da forma cabe na tela');
  report(
    await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    'o diálogo não rola para o lado',
  );
  await shot(page, 'v61-envio-390');
  await context.close();
});

await section('página da nota da API: "Não informada", o Financeiro preenche, o dono só vê', async () => {
  const { context, page } = await openAs(financeCookie, DESKTOP);

  await page.goto(`${baseUrl}/notas-fiscais/${apiNoteId}`, { waitUntil: 'networkidle' });

  const method = page.getByTestId('invoice-view-payment-method').first();

  report((await normalized(method)).includes('Não informada'), 'a forma aparece "Não informada"');
  await shot(page, 'v61-nota-nao-informada');

  await page.getByTestId('invoice-payment-edit').first().click();

  const dialog = page.getByTestId('invoice-payment-edit-dialog');

  await dialog.getByTestId('invoice-payment-edit-pix').click();
  await dialog.getByTestId('invoice-payment-edit-pix-key').fill(TEST_PIX_KEY);
  await shot(page, 'v61-nota-financeiro-preenche');
  await dialog.getByTestId('invoice-payment-edit-save').click();
  await dialog.waitFor({ state: 'detached', timeout: 20_000 });
  await page.getByTestId('invoice-view-pix-key').first().waitFor();
  report((await normalized(method)).includes('PIX'), 'depois de salvar, a forma é PIX');
  report(
    (await normalized(page.getByTestId('invoice-view-pix-key').first())).includes('11.222.333/0001-81'),
    'o Financeiro vê a chave inteira',
  );
  await shot(page, 'v61-nota-financeiro-salvou');
  await context.close();

  const owner = await openAs(ownerCookie, DESKTOP);

  await owner.page.goto(`${baseUrl}/notas-fiscais/${apiNoteId}`, { waitUntil: 'networkidle' });
  await owner.page.getByTestId('invoice-view-payment-method').first().waitFor();
  report(
    (await owner.page.getByTestId('invoice-payment-edit').count()) === 0,
    'o dono não tem o botão de mudar a forma',
  );
  report(
    (await normalized(owner.page.getByTestId('invoice-view-pix-key').first())).includes('11.***.***/****-81'),
    'o dono vê a chave mascarada',
  );

  // v.62: a forma de pagamento fica no cartão "Pagamento", fora do "O que foi assinado".
  const card = owner.page.getByTestId('invoice-view-payment').first();

  report((await card.count()) === 1, 'o cartão "Pagamento" existe');
  report((await normalized(card)).startsWith('Pagamento'), 'o cartão tem o título "Pagamento"');
  report((await card.getByTestId('invoice-view-pix-key').count()) === 1, 'a chave PIX está no cartão "Pagamento"');
  report(
    (await owner.page
      .locator('section, div')
      .filter({ has: owner.page.getByText('O que foi assinado', { exact: true }) })
      .filter({ has: owner.page.getByTestId('invoice-view-payment-method') })
      .filter({ hasNot: owner.page.getByTestId('invoice-view-payment') })
      .count()) === 0,
    'o "O que foi assinado" não tem mais a forma de pagamento',
  );
  await card.scrollIntoViewIfNeeded();
  await shot(owner.page, 'v62-cartao-pagamento-dono');
  await owner.context.close();
});

await section('fila do Financeiro: "A lançar" → "Lançadas" e "Boletos por vencimento"', async () => {
  const { context, page } = await openAs(financeCookie, DESKTOP);
  const listUrl = (queue) => `${baseUrl}/notas-fiscais?financeiro=${queue}&busca=${encodeURIComponent(run)}`;
  const rowOf = (title) => page.getByTestId('invoice-row').filter({ hasText: title });

  await page.goto(listUrl('a-lancar'), { waitUntil: 'networkidle' });
  await rowOf(toLaunchTitle).first().waitFor();
  report(true, 'a nota aprovada está em "A lançar"');
  await shot(page, 'v61-fila-a-lancar');

  await rowOf(toLaunchTitle).first().getByTestId('invoice-row-select').click();
  await page.getByTestId('invoice-launch-selected').click();

  const dialog = page.getByTestId('invoice-launch-dialog');

  await dialog.getByTestId('invoice-launch-note').fill('Lançada no sistema do Financeiro, lançamento nº 4242 (teste)');
  await shot(page, 'v61-lancar-dialogo');
  await dialog.getByTestId('invoice-launch-confirm').click();
  await dialog.waitFor({ state: 'detached', timeout: 20_000 });
  await rowOf(toLaunchTitle).first().waitFor({ state: 'detached', timeout: 20_000 });
  report(true, 'marcada, a nota sai de "A lançar"');

  await page.goto(listUrl('lancadas'), { waitUntil: 'networkidle' });
  await rowOf(toLaunchTitle).first().waitFor();
  report(
    (await normalized(rowOf(toLaunchTitle).first())).includes('Lançada'),
    'em "Lançadas", a nota tem a etiqueta "Lançada"',
  );
  await shot(page, 'v61-fila-lancadas');

  await page.goto(`${baseUrl}/notas-fiscais/${toLaunchId}`, { waitUntil: 'networkidle' });
  await page.getByTestId('invoice-view-launch-note').first().waitFor();
  report(
    (await normalized(page.getByTestId('invoice-view-launch-note').first())).includes('nº 4242'),
    'a página da nota mostra o texto da prova',
  );
  report((await page.getByTestId('invoice-launch-undo').count()) > 0, 'a página oferece "Desfazer lançamento"');
  await shot(page, 'v61-nota-lancada');

  await page.goto(listUrl('boletos'), { waitUntil: 'networkidle' });
  await rowOf(boletoNoteTitle).first().waitFor();
  report(
    (await rowOf(boletoNoteTitle).first().getByTestId('invoice-due-date-text').count()) > 0,
    'em "Boletos por vencimento", a nota com o boleto no PDF mostra o vencimento',
  );
  await shot(page, 'v61-fila-boletos');
  await context.close();
});

await section('v.62: duas notas e um boleto que não casa: o boleto é de cada nota', async () => {
  const { context, page } = await openAs(ownerCookie, DESKTOP);
  const dialog = await openSendDialog(page, multiDraftId);
  const problems = dialog.getByTestId('invoice-payment-problem');

  await problems.first().waitFor();

  const texts = await problems.allInnerTexts();

  report(
    texts.length >= 1 &&
      texts.every((text) => text.includes('Anexe o boleto desta nota ou marque que ele está no PDF da nota')),
    `cada nota diz o que falta (${texts.length})`,
  );
  report(await waitSubmit(page, false, 3_000), 'sem o boleto de cada nota, Enviar desabilitado');

  const pick = dialog.getByTestId('invoice-boleto-pick').first();

  await pick.waitFor();
  await pick.scrollIntoViewIfNeeded();
  await shot(page, 'v62-boleto-por-nota');

  await pick.getByTestId('invoice-boleto-pick-trigger').click();

  const option = page.getByRole('option').filter({ hasText: 'boleto-tela' }).first();

  await option.waitFor();
  report(true, 'o menu "Boleto desta nota" abre por cima do diálogo');
  await shot(page, 'v62-boleto-desta-nota-menu');
  await option.click();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="invoice-payment-problem"]')].filter(
        (element) => element.offsetParent !== null || element.getClientRects().length > 0,
      ).length <= 1,
    undefined,
    { timeout: 20_000 },
  );
  report(true, 'escolhido o boleto para uma nota, só a outra continua pedindo');
  await shot(page, 'v62-boleto-escolhido');
  await context.close();
});

await finish();
