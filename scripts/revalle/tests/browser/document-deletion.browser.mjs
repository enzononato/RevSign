// REVALLE (v.69): chamado por `document-deletion.test.mjs` (ver `shared.mjs`). Excluir e Arquivar na lista, na página do
// documento, na Caixa de entrada, no lote e no Admin, no computador (1280) e no celular (390).
//
// Entrada: a URL, o time, as sessões (dono, Membro que recebeu, quem é de fora, admin) e, por tamanho de tela, a palavra da
// busca (`run`), os títulos e os ids dos documentos.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, teamUrl, cookies, sizes } = payload;

const rowOf = (page, title) => page.getByTestId('document-row-card').filter({ hasText: title });

const openMenu = async (page, title) => {
  // Logo depois de abrir a página, a lista se redesenha uma vez e fecha o menu (já era assim): espera ele ficar aberto.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await rowOf(page, title).getByTestId('document-table-action-btn').click();
    await page.getByRole('menu').waitFor();
    await page.waitForTimeout(500);

    if ((await page.getByRole('menu').count()) > 0) {
      return;
    }
  }

  throw new Error(`o menu de "${title}" não ficou aberto`);
};

const item = (page, name) => page.getByRole('menuitem', { name, exact: false });

const fits = async (page, what) => {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  report(extra <= 0, `${what}: sem rolagem lateral (${extra})`);
};

const insideScreen = async (page, locator, what) => {
  const box = await locator.boundingBox();
  const width = page.viewportSize().width;

  report(box !== null && box.x >= 0 && box.x + box.width <= width + 0.5, `${what} cabe na tela`);
};

for (const [size, { run, titles, ids }] of Object.entries(sizes)) {
  const viewport = { width: Number(size), height: 900 };
  const list = `${baseUrl}/t/${teamUrl}/documents?query=${encodeURIComponent(run)}`;

  await section(`${size}: dono, documento assinado`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await openMenu(page, titles.signed);
    report((await item(page, 'Excluir').count()) === 0, `${size}: assinado não tem Excluir`);
    report((await item(page, 'Arquivar').count()) === 1, `${size}: assinado tem Arquivar`);
    await shot(page, `v69-${size}-menu-assinado`);
    await item(page, 'Arquivar').click();

    const dialog = page.getByRole('dialog');

    await dialog.getByTestId('document-signed-notice').waitFor();
    report(
      (await dialog.innerText()).includes('já tem assinatura, por isso não pode ser excluído'),
      `${size}: o diálogo explica`,
    );
    await insideScreen(page, dialog, `${size}: diálogo de arquivar`);
    await shot(page, `v69-${size}-dialogo-arquivar`);
    await dialog.getByRole('button', { name: 'Arquivar' }).click();
    await rowOf(page, titles.signed).waitFor({ state: 'detached' });
    report(true, `${size}: o arquivado saiu da lista`);

    await page.goto(`${list}&status=ARCHIVED`, { waitUntil: 'networkidle' });
    report((await rowOf(page, titles.signed).count()) === 1, `${size}: aparece em Arquivados`);
    report((await rowOf(page, titles.unsigned).count()) === 0, `${size}: Arquivados só tem o arquivado`);
    await fits(page, `${size}: Arquivados`);
    await shot(page, `v69-${size}-arquivados`);
    await page.getByTestId('documents-table-status-filter').click();
    await shot(page, `v69-${size}-filtro-status`);
    await page.keyboard.press('Escape');
    await openMenu(page, titles.signed);
    await item(page, 'Desarquivar').click();
    await rowOf(page, titles.signed).waitFor({ state: 'detached' });
    await page.goto(list, { waitUntil: 'networkidle' });
    report((await rowOf(page, titles.signed).count()) === 1, `${size}: desarquivado volta para a lista`);
    await context.close();
  });

  await section(`${size}: dono, documento sem assinatura e página do documento`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await openMenu(page, titles.unsigned);
    report((await item(page, 'Excluir').count()) === 1, `${size}: sem assinatura tem Excluir`);
    report((await item(page, 'Arquivar').count()) === 1, `${size}: e também Arquivar`);
    await shot(page, `v69-${size}-menu-sem-assinatura`);
    await page.keyboard.press('Escape');

    await page.goto(`${baseUrl}/t/${teamUrl}/documents/${ids.signed}`, { waitUntil: 'networkidle' });
    await page.getByTestId('document-page-view-action-btn').filter({ visible: true }).first().click();
    report((await item(page, 'Excluir').count()) === 0, `${size}: página do assinado sem Excluir`);
    report((await item(page, 'Arquivar').count()) === 1, `${size}: página do assinado com Arquivar`);
    await shot(page, `v69-${size}-pagina-menu`);
    await context.close();
  });

  await section(`${size}: Membro que recebeu`, async () => {
    const { context, page } = await openAs(cookies.member, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await openMenu(page, titles.unsigned);
    report((await item(page, 'Excluir').count()) === 0, `${size}: quem recebeu não tem Excluir`);
    report(
      (await item(page, 'Arquivar').getAttribute('aria-disabled')) === 'true',
      `${size}: Arquivar travado enquanto espera a assinatura`,
    );
    report((await item(page, 'Arquivar').innerText()).includes('Assine ou recuse antes'), `${size}: e diz o motivo`);
    await shot(page, `v69-${size}-menu-recebido`);
    await context.close();
  });

  await section(`${size}: Caixa de entrada`, async () => {
    const { context, page } = await openAs(cookies.outsider, viewport);

    await page.goto(`${baseUrl}/inbox?query=${encodeURIComponent(run)}`, { waitUntil: 'networkidle' });
    report(
      (await rowOf(page, titles.unsigned).getByRole('button', { name: 'Arquivar' }).count()) === 0,
      `${size}: o que espera a assinatura não tem Arquivar`,
    );
    await fits(page, `${size}: Caixa de entrada`);
    await shot(page, `v69-${size}-caixa-de-entrada`);
    await rowOf(page, titles.completed).getByRole('button', { name: 'Arquivar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Arquivar' }).click();
    await rowOf(page, titles.completed).waitFor({ state: 'detached' });
    await page.goto(`${baseUrl}/inbox?status=ARCHIVED&query=${encodeURIComponent(run)}`, { waitUntil: 'networkidle' });
    report((await rowOf(page, titles.completed).count()) === 1, `${size}: aparece em Arquivados da Caixa`);
    await shot(page, `v69-${size}-caixa-arquivados`);
    await context.close();
  });

  await section(`${size}: lote`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await page.getByRole('checkbox', { name: 'Selecionar tudo' }).click();

    const bar = page.getByRole('button', { name: 'Limpar seleção' }).locator('xpath=..');

    await insideScreen(page, bar, `${size}: barra do lote`);
    await shot(page, `v69-${size}-lote-barra`);
    await bar.getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();

    const toast = page.getByText(/2 já têm assinatura/).first();

    await toast.waitFor();
    report((await toast.innerText()).includes('dá para arquivar'), `${size}: o aviso diz quantos ficaram e por quê`);
    await shot(page, `v69-${size}-lote-resultado`);
    report((await rowOf(page, titles.unsigned).count()) === 0, `${size}: o sem assinatura foi excluído`);
    report((await rowOf(page, titles.signed).count()) === 1, `${size}: o assinado ficou`);
    await context.close();
  });

  await section(`${size}: Admin`, async () => {
    const { context, page } = await openAs(cookies.admin, viewport);

    await page.goto(`${baseUrl}/admin/documents/${ids.signed}`, { waitUntil: 'networkidle' });

    const notice = page.getByTestId('admin-document-signed-notice');

    await notice.scrollIntoViewIfNeeded();
    report((await notice.innerText()).includes('nem o administrador do sistema'), `${size}: o Admin explica`);
    report((await page.getByRole('button', { name: /excluir documento/i }).count()) === 0, `${size}: Admin sem botão`);
    await shot(page, `v69-${size}-admin-assinado`);
    await page.goto(`${baseUrl}/admin/documents?situacao=DELETED_SIGNED`, { waitUntil: 'networkidle' });
    report((await page.getByTestId('admin-document-row').count()) > 0, `${size}: Admin lista os assinados excluídos`);
    await fits(page, `${size}: Admin, assinados excluídos`);
    await shot(page, `v69-${size}-admin-excluidos-assinados`);
    await context.close();
  });
}

await finish();
