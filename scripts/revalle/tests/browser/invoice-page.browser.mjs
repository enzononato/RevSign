// REVALLE (v.31): chamado por `finance-multi.test.mjs` (ver `shared.mjs`). Confere, no navegador, a página da NF de um envio
// com três notas e um boleto: o título numa linha, um só "Baixar", o seletor de notas (clique, teclado, `#nota-…`), o
// "Corrigir conta ou centro" da lista (`?acao=corrigir-conta#nota-…`) e o celular de 390 px sem rolagem lateral. Nada é gravado.
//
// Entrada: a URL, a sessão de quem é do Financeiro, o envio (`envelopeId`) e os arquivos (`items`: título → id).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, financeCookie, envelopeId, items } = payload;

const noteIds = ['nf-a.pdf', 'nf-b.pdf', 'nf-c.pdf'].map((title) => items[title]);
const pageUrl = `${baseUrl}/notas-fiscais/${envelopeId}`;

const openPage = async (suffix, viewport) => {
  const { context, page } = await openAs(financeCookie, viewport);

  await page.goto(`${pageUrl}${suffix}`, { waitUntil: 'networkidle' });
  await page.getByTestId('invoice-note-switcher').waitFor();

  return { context, page };
};

// A aba, a seção de cartões e o PDF têm de ser os da mesma nota, e só dela.
const waitNote = (page, id) =>
  page
    .waitForFunction(
      (wanted) => {
        const selected = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')];
        const panels = [...document.querySelectorAll('[role="tabpanel"]')].filter(
          (panel) => getComputedStyle(panel).display !== 'none',
        );

        return (
          selected.length === 1 &&
          selected[0].dataset.noteId === wanted &&
          panels.length === 2 &&
          panels.every((panel) => [`nota-painel-${wanted}`, `nota-pdf-${wanted}`].includes(panel.id))
        );
      },
      id,
      { timeout: 10_000 },
    )
    .then(
      () => true,
      () => false,
    );

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

await section('computador: cabeçalho e "Baixar"', async () => {
  const { context, page } = await openPage('');
  const title = page.getByTestId('invoice-view-title');
  const box = await title.boundingBox();

  report(box.width > 600 && box.height < 60, `o título ocupa a linha dele (${box.width} x ${box.height})`);
  report(Boolean(await title.getAttribute('title')), 'o título completo está no atributo title');
  report((await sideways(page)) <= 1, 'a página não rola para o lado');

  await page.getByTestId('invoice-view-download-menu').click();

  const links = page.getByTestId('invoice-view-download');

  await links.first().waitFor();

  const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')));

  report(
    JSON.stringify([...hrefs].sort()) ===
      JSON.stringify(
        Object.values(items)
          .map((id) => `/notas-fiscais/${envelopeId}/pdf/${id}?download=1`)
          .sort(),
      ),
    'o menu "Baixar" lista cada arquivo do envio',
  );
  await shot(page, 'v31-nf-baixar');
  await context.close();
});

await section('computador: seletor de notas', async () => {
  const { context, page } = await openPage('');
  const tabs = page.getByRole('tab');

  report((await tabs.count()) === 3, 'uma aba por nota (o boleto não é nota)');
  report(await waitNote(page, noteIds[0]), 'sem âncora, a primeira nota');

  await tabs.nth(1).click();
  report(await waitNote(page, noteIds[1]), 'clicar mostra só o PDF e os cartões daquela nota');
  report(page.url().endsWith(`#nota-${noteIds[1]}`), 'a nota escolhida fica na URL');
  report(
    await page.getByText('Destinatários', { exact: true }).first().isVisible(),
    'os cartões do envio continuam à vista',
  );
  await shot(page, 'v31-nf-nota-2', { fullPage: true });

  await page.keyboard.press('ArrowRight');
  report(await waitNote(page, noteIds[2]), 'a seta para a direita vai para a próxima nota');
  await page.keyboard.press('ArrowRight');
  report(await waitNote(page, noteIds[0]), 'depois da última, volta para a primeira');
  await page.keyboard.press('End');
  report(await waitNote(page, noteIds[2]), 'End vai para a última');
  report(
    await page.evaluate((id) => document.activeElement?.dataset.noteId === id, noteIds[2]),
    'o foco acompanha a aba escolhida',
  );

  await page.reload({ waitUntil: 'networkidle' });
  report(await waitNote(page, noteIds[2]), 'recarregar mantém a nota escolhida');
  await context.close();
});

await section('links da lista', async () => {
  const anchored = await openPage(`#nota-${noteIds[1]}`);

  report(await waitNote(anchored.page, noteIds[1]), 'o link #nota-… abre a nota certa');
  await anchored.context.close();

  const { context, page } = await openPage(`?acao=corrigir-conta#nota-${noteIds[2]}`);

  await page.getByRole('dialog').getByText('Corrigir conta ou centro', { exact: true }).waitFor();
  report(true, '"Corrigir conta ou centro" abre o diálogo');
  await page.waitForURL((url) => !url.search.includes('acao'));
  report(page.url().endsWith(`#nota-${noteIds[2]}`), 'o parâmetro sai da URL e a nota fica');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  report(await waitNote(page, noteIds[2]), 'o diálogo é o da nota do link');
  await context.close();
});

// Navegação dentro do app (não `goto`): o roteador procura o elemento da âncora para rolar, e já deixou a página na altura
// em que a lista estava.
for (const [name, viewport] of [
  ['computador', { width: 1280, height: 400 }],
  ['celular', { width: 390, height: 500 }],
]) {
  await section(`${name}: da lista rolada para a nota`, async () => {
    const { context, page } = await openAs(financeCookie, viewport);

    for (const id of [noteIds[1], noteIds[0]]) {
      await page.goto(`${baseUrl}/notas-fiscais`, { waitUntil: 'networkidle' });

      const link = page.locator(`h3 a[href="/notas-fiscais/${envelopeId}#nota-${id}"]`);

      await link.waitFor({ state: 'attached' });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForFunction(() => window.scrollY > 100);
      // O clique do Playwright rolaria até o link; este não mexe na rolagem.
      await link.evaluate((element) => element.click());
      await page.getByTestId('invoice-note-switcher').waitFor();

      report(await waitNote(page, id), `${name}: abre a nota certa (${noteIds.indexOf(id) + 1})`);
      await page.waitForLoadState('networkidle');
      report((await page.evaluate(() => window.scrollY)) === 0, `${name}: a página abre no alto`);
    }

    // Trocar de aba, sair e voltar: a nota escolhida continua.
    await page.getByRole('tab').nth(2).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('invoice-view-page').getByRole('link', { name: 'Notas fiscais', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/notas-fiscais');
    await page.goBack();
    await page.getByTestId('invoice-note-switcher').waitFor();
    report(await waitNote(page, noteIds[2]), `${name}: voltar no navegador mantém a nota`);
    await context.close();
  });
}

await section('celular de 390 px', async () => {
  const { context, page } = await openPage(`#nota-${noteIds[2]}`, { width: 390, height: 844 });

  report(await waitNote(page, noteIds[2]), 'o link #nota-… abre a nota certa');
  report((await sideways(page)) <= 1, 'a página não rola para o lado');

  const tab = await page.locator('[role="tab"][aria-selected="true"]').boundingBox();

  report(tab.x >= 0 && tab.x + tab.width <= 391, 'a aba escolhida está à vista na faixa');
  report(tab.height >= 44, `a aba tem ao menos 44 px (${tab.height})`);

  const pdf = await page.locator(`[id="nota-pdf-${noteIds[2]}"]`).boundingBox();
  const cards = await page.locator(`[id="nota-painel-${noteIds[2]}"]`).boundingBox();

  report(cards.y >= pdf.y + pdf.height, 'os cartões ficam depois do PDF');
  await shot(page, 'v31-nf-390');

  await page.getByTestId('invoice-view-go-to-cards').click();
  report(
    await page.evaluate((id) => {
      const { top } = document.getElementById(`nota-painel-${id}`).getBoundingClientRect();

      return top >= 0 && top < window.innerHeight / 2;
    }, noteIds[2]),
    '"Ir para os dados da nota" leva aos cartões da nota',
  );
  await context.close();
});

await finish();
