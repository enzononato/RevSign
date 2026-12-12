// REVALLE (Fase 7, Task 7): chamado por `invoice-visibility.test.mjs` e, na fase `owner-view`, por `acceptance-f7.test.mjs`
// (ver `shared.mjs`). As telas desenham o contador do menu, a fila de abertura da página "Notas fiscais" e o botão "View"
// no navegador (as consultas rodam lá), então só um navegador de verdade as vê.
//
// Entrada: as sessões, o que cada tela deve mostrar e as NFs de teste.
import { finish, openAs, payload, report, shot } from './shared.mjs';

const { phase = 'main', baseUrl, teamUrl, expected, cookies, own, received } = payload;

const badgeLabel = (total) =>
  total === 1 ? '1 nota fiscal aguardando você' : `${total} notas fiscais aguardando você`;
const countText = (total) => (total === 1 ? '1 nota fiscal' : `${total} notas fiscais`);

const selectValue = (page, id) => page.locator(`#${id}`).inputValue();

const waitSelectValue = async (page, id, value) => {
  try {
    await page.waitForFunction(
      ([selector, wanted]) => document.querySelector(selector)?.value === wanted,
      [`#${id}`, value],
      { timeout: 20_000 },
    );
  } catch {
    // o relatório abaixo mostra o valor que ficou
  }

  return await selectValue(page, id);
};

// Abre a página das NFs e espera o perfil e a lista carregarem (a contagem aparece acima da tabela).
const openInvoices = async (cookie, query = '', viewport) => {
  const { context, page } = await openAs(cookie, viewport);
  const counts = page.waitForResponse((response) => response.url().includes('revalle.invoice.pendingCounts'));

  await page.goto(`${baseUrl}/notas-fiscais${query}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('invoices-page').waitFor();
  await counts.catch(() => undefined);
  // Perfis e lista carregam em consultas separadas: sem rede em andamento, o que a tela mostra já é o resultado delas.
  await page.waitForLoadState('networkidle');

  return { context, page };
};

const waitCount = async (page, total) => {
  try {
    await page.getByText(countText(total), { exact: true }).first().waitFor({ timeout: 20_000 });

    return true;
  } catch {
    return false;
  }
};

const badge = (page) => page.getByTestId('invoices-nav-badge');

// Botão "View" depois de assinar: na lista de documentos, quem tem o documento no próprio time vai à página dele.
const checkOwnerView = async () => {
  const { context, page } = await openAs(cookies.owner);

  await page.goto(`${baseUrl}/t/${teamUrl}/documents?query=${encodeURIComponent(own.title)}`, {
    waitUntil: 'domcontentloaded',
  });

  const row = page.getByRole('row').filter({ hasText: own.title });

  await row.first().waitFor();

  const viewLink = row.locator(`a[href="/t/${teamUrl}/documents/${own.id}"]`);

  report(
    (await viewLink.count()) > 0,
    'remetente que assinou: a lista de documentos tem o link para a página do documento',
  );
  report(
    (await row.locator('button[disabled]').count()) === 0,
    'remetente que assinou: nenhum botão desabilitado na linha',
  );
  await shot(page, '04-documentos-view');

  if ((await viewLink.count()) > 0) {
    await viewLink.first().click();
    await page.waitForURL(new RegExp(`/t/${teamUrl}/documents/${own.id}$`));
    report(true, 'o botão "View" abre a página do documento');
  }

  await context.close();
};

if (phase === 'owner-view') {
  await checkOwnerView();
}

if (phase === 'main') {
  // ---- Contabilidade (v.41, só consulta): abre sem fila, sem contador e sem botões de ação ---------------------------
  {
    const { context, page } = await openInvoices(cookies.accountant);

    report(
      (await selectValue(page, 'invoices-finance')) === '',
      'Contabilidade (sem Financeiro) abre sem filtro de fila',
    );
    report((await page.locator('#invoices-accounting').count()) === 0, 'não existe mais o filtro da Contabilidade');

    try {
      await page.getByTestId('invoice-row').first().waitFor({ timeout: 20_000 });
      report(true, 'a Contabilidade vê a lista das notas');
    } catch {
      report(false, 'a Contabilidade vê a lista das notas');
    }

    report(
      (await page.getByTestId('invoice-row-action').count()) === 0 &&
        (await page.getByTestId('invoice-row-correct').count()) === 0,
      'a Contabilidade não vê botão de ação nas notas',
    );
    report((await page.getByTestId('invoice-row-accounting').count()) === 0, 'nenhuma nota mostra "Centro validado"');
    await page.waitForTimeout(1500);
    report((await badge(page).count()) === 0, 'a Contabilidade não tem contador no menu');
    await shot(page, '01-contabilidade-lista');
    await context.close();
  }

  // ---- Financeiro: abre na fila dele ----------------------------------------------------------------------------------
  {
    const { context, page } = await openInvoices(cookies.financeOnly);
    const pending = expected.financeOnly.finance;

    report(
      (await waitSelectValue(page, 'invoices-finance', 'pendentes')) === 'pendentes',
      'Financeiro abre filtrado em "Aguardando o Financeiro"',
    );
    report(await waitCount(page, pending), `a fila do Financeiro mostra ${countText(pending)}`);
    await badge(page)
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(() => undefined);
    report(
      (await badge(page).first().getAttribute('aria-label')) === badgeLabel(pending),
      `o contador do Financeiro diz "${badgeLabel(pending)}"`,
    );
    await context.close();
  }

  // ---- Os dois perfis: abre na fila do Financeiro e o contador é o dela ---------------------------------------------
  {
    const { context, page } = await openInvoices(cookies.both);

    report(
      (await waitSelectValue(page, 'invoices-finance', 'pendentes')) === 'pendentes',
      'quem tem os dois perfis abre na fila do Financeiro',
    );
    report(await waitCount(page, expected.both.finance), `a fila mostra ${countText(expected.both.finance)}`);
    await badge(page)
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(() => undefined);
    report(
      (await badge(page).first().getAttribute('aria-label')) === badgeLabel(expected.both.finance),
      `o contador diz "${badgeLabel(expected.both.finance)}"`,
    );
    await context.close();
  }

  // ---- Sem perfil: nenhum contador, nenhuma fila ---------------------------------------------------------------------
  {
    const { context, page } = await openInvoices(cookies.outsider);

    report((await selectValue(page, 'invoices-finance')) === '', 'sem perfil não abre filtrado');
    await page.waitForTimeout(1500);
    report((await badge(page).count()) === 0, 'sem perfil, o menu não tem contador');
    await context.close();
  }

  // ---- Celular: o contador no menu de 360 px ---------------------------------------------------------------------------
  {
    const { context, page } = await openInvoices(cookies.financeOnly, '', { width: 360, height: 740 });
    const pending = expected.financeOnly.finance;

    await page.locator('button:has(svg.lucide-menu)').filter({ visible: true }).first().click();

    const link = page.locator('a[href="/notas-fiscais"]').filter({ visible: true }).first();

    await link.waitFor();
    await badge(link)
      .waitFor({ timeout: 20_000 })
      .catch(() => undefined);
    report(
      (await badge(link).first().getAttribute('aria-label')) === badgeLabel(pending),
      `no celular o menu mostra o contador "${badgeLabel(pending)}"`,
    );
    await page.waitForTimeout(700);
    await shot(page, '03-celular-menu');
    await context.close();
  }

  await checkOwnerView();

  // ---- Botão "View" depois de assinar: caixa de entrada de quem só recebeu --------------------------------------------------
  {
    const { context, page } = await openAs(cookies.outsider);

    await page.goto(`${baseUrl}/inbox?query=${encodeURIComponent(received.title)}`, { waitUntil: 'domcontentloaded' });

    const row = page.getByRole('row').filter({ hasText: received.title });

    await row.first().waitFor();

    const viewLink = row.locator(`a[href="/sign/${received.token}"]`);

    report(
      (await viewLink.count()) > 0,
      'quem só recebeu e assinou: a caixa de entrada tem o link para a página de conclusão',
    );
    report(
      (await row.locator('button[disabled]').count()) === 0,
      'quem só recebeu e assinou: nenhum botão desabilitado na linha',
    );
    await shot(page, '05-caixa-view');

    if ((await viewLink.count()) > 0) {
      await viewLink.first().click();
      await page.waitForURL(new RegExp(`/sign/${received.token}/complete$`));

      const open = page.getByTestId('complete-view-document').first();

      await open.waitFor();
      report((await open.getAttribute('target')) === '_blank', 'a página de conclusão tem "Ver documento" em nova aba');

      const response = await context.request.get(new URL(await open.getAttribute('href'), baseUrl).href);

      report(
        response.status() === 200 && (response.headers()['content-type'] ?? '').includes('application/pdf'),
        '"Ver documento" abre o PDF',
      );
      await shot(page, '06-conclusao-ver-documento');
    }

    await context.close();
  }

  // ---- Página da NF: o botão "Baixar PDF" ----------------------------------------------------------------------------------
  {
    const { context, page } = await openAs(cookies.accountant);

    await page.goto(`${baseUrl}/notas-fiscais/${own.id}`, { waitUntil: 'domcontentloaded' });

    const download = page.getByTestId('invoice-view-download').first();

    await download.waitFor();

    const href = (await download.getAttribute('href')) ?? '';

    report(
      new RegExp(`^/notas-fiscais/${own.id}/pdf/[^/?]+\\?download=1$`).test(href),
      'a página da NF tem o botão "Baixar PDF" com download=1',
    );
    await shot(page, '07-nf-baixar-pdf');
    await context.close();
  }
}

if (phase === 'admin-quiet') {
  const { context, page } = await openAs(payload.adminCookie);

  await page.goto(`${baseUrl}/admin/pessoas`, { waitUntil: 'domcontentloaded' });
  // v.27: os avisos ficam na página Pessoas e chegam junto com a lista: espera uma pessoa antes de concluir que não há
  // aviso.
  await page
    .getByTestId('people-row')
    .first()
    .waitFor({ timeout: 20_000 })
    .catch(() => undefined);
  report(
    (await page.getByTestId('accounting-admin-alert').count()) === 0,
    'a tela do admin não avisa de nota esperando a Contabilidade (ela não é etapa)',
  );
  await context.close();
}

await finish();
