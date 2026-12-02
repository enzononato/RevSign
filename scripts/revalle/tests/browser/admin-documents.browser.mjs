// REVALLE (v.33): chamado por `admin-documents.test.mjs` (ver `shared.mjs`). A 1280 e a 390 px: a lista com a busca, o vazio, a
// página do documento (com a permissão e sem ela) e, com a variável ligada, "Acessos ao conteúdo" e a permissão em Pessoas →
// Editar. Sem rolagem horizontal da página.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, adminCookie, limitedCookie, limitedEmail, mode, run, envelopeId, title, forbidden } = payload;
const { senderCookie, unitName, personalUrl } = payload;

const VIEWPORTS = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 844 },
];

const visit = async (page, route) => {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
};

const noOverflow = async (page, what) => {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  report(extra <= 1, `${what}: sem rolagem horizontal${extra > 1 ? ` (${extra}px a mais)` : ''}`);
};

for (const viewport of VIEWPORTS) {
  const size = { width: viewport.width, height: viewport.height };

  await section(`lista ${viewport.name}`, async () => {
    const { context, page } = await openAs(limitedCookie, size);

    await visit(page, `/admin/documents?busca=${run}`);
    await page.getByTestId('admin-document-row').first().waitFor();
    report((await page.getByTestId('admin-document-row').count()) === 2, `${viewport.name}: os dois enviados`);
    await noOverflow(page, `Lista ${viewport.name}`);
    await shot(page, `${viewport.name}-01-lista`, { fullPage: true });

    await page.getByLabel('Situação').selectOption('DRAFT');
    await page.waitForURL(/situacao=DRAFT/);
    report(true, `${viewport.name}: o filtro foi para o endereço`);

    await visit(page, `/admin/documents?busca=nada-${run}-nada`);
    await page.getByText('Nenhum documento com esses filtros.').waitFor();
    await noOverflow(page, `Lista vazia ${viewport.name}`);
    await shot(page, `${viewport.name}-02-vazio`);
    await context.close();
  });

  await section(`documento ${viewport.name}`, async () => {
    const { context, page } = await openAs(limitedCookie, size);

    await visit(page, `/admin/documents/${envelopeId}`);
    await page.getByTestId('admin-document-content').waitFor();
    report((await page.getByText(forbidden).count()) === 1, `${viewport.name}: o aviso sem a permissão`);
    report((await page.getByRole('link', { name: 'Ver o PDF' }).count()) === 0, `${viewport.name}: sem "Ver o PDF"`);
    await shot(page, `${viewport.name}-03-documento-sem-permissao`);
    await context.close();
  });

  await section(`aviso e organizações ${viewport.name}`, async () => {
    const admin = await openAs(adminCookie, size);

    await visit(admin.page, '/admin/documents');

    const warnings = await admin.page.getByTestId('content-owners-warning').count();

    report(warnings === (mode === 'INVALID' ? 1 : 0), `${viewport.name}: aviso da variável (${mode}): ${warnings}`);
    await noOverflow(admin.page, `Painel ${viewport.name}`);

    if (mode === 'INVALID') {
      await shot(admin.page, `${viewport.name}-07-aviso`);
    }

    await admin.context.close();

    const { context, page } = await openAs(senderCookie, size);

    await visit(page, '/settings/organisations');
    await page.getByText(unitName).first().waitFor();
    report(
      (await page.locator(`a[href^="/o/${personalUrl}"]`).count()) === 0,
      `${viewport.name}: Configurações → Organizações sem a pessoal`,
    );
    await shot(page, `${viewport.name}-08-organizacoes`);
    await context.close();
  });

  if (mode !== 'ON') {
    continue;
  }

  await section(`dono ${viewport.name}`, async () => {
    const { context, page } = await openAs(adminCookie, size);

    await visit(page, `/admin/documents/${envelopeId}`);
    report((await page.getByRole('link', { name: 'Ver o PDF' }).count()) === 1, `${viewport.name}: "Ver o PDF"`);
    await shot(page, `${viewport.name}-04-documento-com-permissao`);

    await visit(page, '/admin/acessos-conteudo');
    await page.getByTestId('content-access-row').first().waitFor();
    report((await page.getByText(title).count()) >= 1, `${viewport.name}: o documento aberto aparece nos acessos`);
    await noOverflow(page, `Acessos ${viewport.name}`);
    await shot(page, `${viewport.name}-05-acessos`, { fullPage: true });

    await visit(page, `/admin/pessoas?busca=${encodeURIComponent(limitedEmail)}`);
    await page.getByTestId('people-row').first().getByRole('button', { name: 'Editar' }).click();
    await page.getByTestId('person-content-permission').waitFor();
    report(true, `${viewport.name}: a permissão em Pessoas → Editar`);
    await page.getByTestId('person-content-permission').scrollIntoViewIfNeeded();
    await shot(page, `${viewport.name}-06-pessoas-permissao`);
    await context.close();
  });
}

await finish();
