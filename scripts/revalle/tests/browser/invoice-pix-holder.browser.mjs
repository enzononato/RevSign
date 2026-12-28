// REVALLE (v.65): chamado por `invoice-pix-holder.test.mjs` (ver `shared.mjs`). Confere, no navegador:
//   - o diálogo de envio de uma nota de um fornecedor com chave aprovada: o botão "Usar a chave PIX já aprovada deste
//     fornecedor", a chave de outro CNPJ com o alerta forte e, usada a chave guardada, o bloco sem a chave inteira (1280 e
//     390 px, sem rolagem lateral). Não envia;
//   - a aprovação do Financeiro de uma nota com alerta forte: o alerta e a caixa "Conferi o titular da chave PIX", o botão
//     só libera marcada; aprova;
//   - a página da nota para quem enviou: o alerta com o CNPJ da chave mascarado;
//   - Admin → Contas contábeis: a lista "Chaves PIX por fornecedor";
//   - Novidades: o selo "Novo" no menu (computador e celular) e o aviso; fechar tira o aviso e deixa o selo; abrir a página
//     tira o selo.
//
// Entrada: a URL, o time, as sessões do dono e do Financeiro (admin), o rascunho (`draftId`), a nota enviada com alerta
// forte (`strongId`) e o CNPJ do fornecedor (`issuer`).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, teamUrl, ownerCookie, financeCookie, draftId, strongId, approvedId, issuer } = payload;

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const OTHER_CNPJ = '11222333000181';

const noHorizontalScroll = async (page) =>
  await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const openSendDialog = async (page) => {
  await page.goto(`${baseUrl}/t/${teamUrl}/documents/${draftId}/edit`, { waitUntil: 'networkidle' });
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

await section('envio: chave aprovada do fornecedor e alerta de outro CNPJ', async () => {
  for (const [label, viewport] of [
    ['1280', DESKTOP],
    ['390', PHONE],
  ]) {
    const { context, page } = await openAs(ownerCookie, viewport);
    const dialog = await openSendDialog(page);

    await dialog.getByTestId('invoice-payment-method-pix').click();

    const useSaved = dialog.getByTestId('invoice-use-supplier-pix');

    await useSaved.waitFor();
    report(/••••0181/.test(await useSaved.innerText()), `${label}: o botão da chave aprovada mostra só o final`);

    const input = dialog.getByTestId('invoice-pix-key');

    await input.fill(OTHER_CNPJ);
    await input.blur();

    const alert = dialog.getByTestId('invoice-pix-holder-send');

    await alert.waitFor();
    report((await alert.getAttribute('data-level')) === 'STRONG', `${label}: chave de outro CNPJ = alerta forte`);
    report(/outro CNPJ/.test(await alert.innerText()), `${label}: o alerta diz "outro CNPJ"`);
    report(
      await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      `${label}: o diálogo não rola para o lado`,
    );
    await alert.scrollIntoViewIfNeeded();
    await shot(page, `v65-envio-alerta-${label}`);

    await useSaved.click();

    const inUse = dialog.getByTestId('invoice-supplier-pix-in-use');

    await inUse.waitFor({ timeout: 20_000 });
    report(!(await dialog.innerText()).includes(OTHER_CNPJ), `${label}: a chave guardada não aparece inteira`);
    report((await dialog.getByTestId('invoice-type-other-pix').count()) === 1, `${label}: "Digitar outra chave"`);
    await inUse.scrollIntoViewIfNeeded();
    await shot(page, `v65-envio-chave-aprovada-${label}`);

    // Volta a digitar (o próximo tamanho de tela começa do mesmo jeito).
    await dialog.getByTestId('invoice-type-other-pix').click();
    await dialog.getByTestId('invoice-pix-key').waitFor();
    await context.close();
  }
});

await section('aprovação com alerta forte: exige "Conferi o titular da chave PIX"', async () => {
  const { context, page } = await openAs(financeCookie, DESKTOP);

  await page.goto(`${baseUrl}/notas-fiscais/${strongId}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Aprovar conta' }).first().click();

  const dialog = page.getByTestId('finance-approve-dialog');

  await dialog.getByTestId('finance-pix-holder-alert').waitFor();

  const confirm = dialog.getByRole('button', { name: 'Aprovar conta' });

  report(await confirm.isDisabled(), 'sem a caixa, Aprovar fica desabilitado');
  report(
    (await dialog.getByTestId('finance-pix-holder-alert').innerText()).includes('11.222.333/0001-81'),
    'o Financeiro vê o CNPJ da chave inteiro',
  );
  await shot(page, 'v65-aprovar-conferencia-1280');

  await dialog.getByTestId('finance-pix-holder-check').click();
  report(await confirm.isEnabled(), 'marcada a caixa, Aprovar libera');
  await confirm.click();
  await dialog.waitFor({ state: 'detached', timeout: 20_000 });
  await page.getByTestId('invoice-pix-holder-checked').first().waitFor({ timeout: 20_000 });
  report(true, 'depois de aprovar, a página mostra quem conferiu');
  await shot(page, 'v65-aprovada-conferida-1280', { fullPage: true });

  await context.close();

  const phone = await openAs(financeCookie, PHONE);

  await phone.page.goto(`${baseUrl}/notas-fiscais/${strongId}`, { waitUntil: 'networkidle' });
  await phone.page.getByTestId('invoice-pix-holder').first().waitFor();
  report(await noHorizontalScroll(phone.page), '390: página da nota sem rolagem lateral');
  await phone.page.getByTestId('invoice-pix-holder').first().scrollIntoViewIfNeeded();
  await shot(phone.page, 'v65-nota-financeiro-390');
  await phone.context.close();
});

await section('página da nota para quem enviou: CNPJ da chave mascarado', async () => {
  const { context, page } = await openAs(ownerCookie, DESKTOP);

  await page.goto(`${baseUrl}/notas-fiscais/${strongId}`, { waitUntil: 'networkidle' });

  const alert = page.getByTestId('invoice-pix-holder').first();

  await alert.waitFor();

  const text = await alert.innerText();

  report(text.includes('11.***.***/****-81') && !text.includes('11.222.333'), `alerta mascarado para o dono (${text})`);
  await alert.scrollIntoViewIfNeeded();
  await shot(page, 'v65-nota-dono-1280');
  await context.close();
});

await section('Admin → Contas contábeis: chaves PIX por fornecedor', async () => {
  for (const [label, viewport] of [
    ['1280', DESKTOP],
    ['390', PHONE],
  ]) {
    const { context, page } = await openAs(financeCookie, viewport);

    await page.goto(`${baseUrl}/admin/revalle-contas-contabeis`, { waitUntil: 'networkidle' });

    const section = page.getByTestId('supplier-pix-keys-section');

    await section.waitFor();

    const rows = section.getByTestId('supplier-pix-key-row');
    const texts = await rows.allInnerTexts();

    report(
      texts.some((row) => row.replace(/\D/g, '').includes(issuer)),
      `${label}: a lista tem o fornecedor da execução`,
    );
    report(await noHorizontalScroll(page), `${label}: sem rolagem lateral`);
    await section.scrollIntoViewIfNeeded();
    await shot(page, `v65-admin-chaves-${label}`);
    await context.close();
  }
});

// v.66: o editor da forma de pagamento na nota JÁ APROVADA: a chave de outro titular mostra o alerta e pede "Conferi o
// titular da chave PIX" para salvar; trocar a chave desmarca a caixa. No celular só confere e cancela; no computador
// salva com a caixa marcada.
await section('v.66: editor da forma de pagamento na nota aprovada', async () => {
  for (const [label, viewport] of [
    ['390', PHONE],
    ['1280', DESKTOP],
  ]) {
    const { context, page } = await openAs(financeCookie, viewport);

    await page.goto(`${baseUrl}/notas-fiscais/${approvedId}`, { waitUntil: 'networkidle' });
    await page.getByTestId('invoice-payment-edit').first().click();

    const dialog = page.getByTestId('invoice-payment-edit-dialog');
    const input = dialog.getByTestId('invoice-payment-edit-pix-key');
    const save = dialog.getByTestId('invoice-payment-edit-save');
    const check = dialog.getByTestId('invoice-payment-edit-pix-holder-check');

    await input.waitFor();
    await input.fill(OTHER_CNPJ);

    const alert = dialog.getByTestId('invoice-payment-edit-pix-holder');

    await alert.waitFor();
    report(
      (await alert.getAttribute('data-level')) === 'STRONG',
      `${label}: chave de outro CNPJ = alerta forte no editor`,
    );
    await check.waitFor();
    report(await save.isDisabled(), `${label}: sem a caixa, Salvar fica desabilitado`);
    report(
      await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      `${label}: o editor não rola para o lado`,
    );
    await shot(page, `v66-editor-alerta-${label}`);

    await check.click();
    report(await save.isEnabled(), `${label}: marcada a caixa, Salvar libera`);

    await input.fill('52998224725');
    report((await check.getAttribute('data-state')) === 'unchecked', `${label}: trocar a chave desmarca a caixa`);
    report(await save.isDisabled(), `${label}: depois de trocar a chave, Salvar volta a pedir a caixa`);

    if (label === '390') {
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await context.close();
      continue;
    }

    await input.fill(OTHER_CNPJ);
    await check.click();
    await shot(page, `v66-editor-marcado-${label}`);
    await save.click();
    await dialog.waitFor({ state: 'detached', timeout: 20_000 });
    await page.getByTestId('invoice-pix-holder-checked').first().waitFor({ timeout: 20_000 });
    report(true, `${label}: salvo, a página mostra quem conferiu`);
    await page.getByTestId('invoice-view-payment').scrollIntoViewIfNeeded();
    await shot(page, `v66-editor-salvo-${label}`);
    await context.close();
  }
});

await section('Novidades: selo "Novo" e aviso', async () => {
  const phone = await openAs(ownerCookie, PHONE);

  await phone.page.goto(`${baseUrl}/notas-fiscais`, { waitUntil: 'networkidle' });
  await phone.page.getByTestId('release-notes-banner').waitFor();
  report(await noHorizontalScroll(phone.page), '390: aviso sem rolagem lateral');
  await shot(phone.page, 'v65-novidades-aviso-390');
  await phone.page.getByRole('button', { name: 'Menu' }).first().click();
  await phone.page.getByRole('dialog').getByTestId('release-notes-new-badge').waitFor();
  report(true, '390: o selo "Novo" no menu do celular');
  await phone.page.waitForTimeout(700); // o menu termina de entrar
  await shot(phone.page, 'v65-novidades-menu-390');
  await phone.context.close();

  const { context, page } = await openAs(ownerCookie, DESKTOP);

  await page.goto(`${baseUrl}/notas-fiscais`, { waitUntil: 'networkidle' });

  const banner = page.getByTestId('release-notes-banner');

  await banner.waitFor();
  await page.getByTestId('release-notes-new-badge').filter({ visible: true }).first().waitFor();
  await shot(page, 'v65-novidades-aviso-selo-1280');

  const dismissed = page.waitForResponse((response) => response.url().includes('releaseNotes.dismissBanner'));

  await page.getByTestId('release-notes-banner-close').click();
  await banner.waitFor({ state: 'detached' });
  await dismissed;
  await page.reload({ waitUntil: 'networkidle' });
  report((await page.getByTestId('release-notes-banner').count()) === 0, 'fechado, o aviso não volta');
  report(
    (await page.getByTestId('release-notes-new-badge').filter({ visible: true }).count()) === 1,
    'fechar o aviso deixa o selo',
  );

  await page
    .getByRole('link', { name: /Novidades/ })
    .filter({ visible: true })
    .first()
    .click();
  await page.waitForURL(/\/novidades/);
  await page.getByTestId('release-notes-new-badge').filter({ visible: true }).first().waitFor({ state: 'detached' });
  report(true, 'abrir Novidades tira o selo');
  await shot(page, 'v65-novidades-pagina-1280');
  await context.close();
});

await finish();
