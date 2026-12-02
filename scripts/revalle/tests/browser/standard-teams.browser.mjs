// REVALLE (v.32): chamado por `standard-teams.test.mjs` (ver `shared.mjs`). A 1280 e a 390 px: o bloco "Times padrão", a unidade
// com um time antigo e o "Juntar em…", Pessoas (o time escolhido na linha grava, a linha fica no lugar e uma letra com a lista
// fechada não grava nada), o "Editar", a prévia de "Levar os documentos…" e "Suas unidades". Sem rolagem horizontal da página.
//
// Entrada: a URL, o cookie do admin, a unidade (`organisationId`, `oldTeamName`), a pessoa sem time padrão (`placeEmail`, uma por
// largura) e o cookie de quem ainda vai escolher (`chooserCookie`).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, adminCookie, organisationId, oldTeamName, placeEmails, chooserCookie } = payload;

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

for (const [index, viewport] of VIEWPORTS.entries()) {
  const size = { width: viewport.width, height: viewport.height };

  await section(`unidades ${viewport.name}`, async () => {
    const { context, page } = await openAs(adminCookie, size);

    await visit(page, '/admin/unidades');
    await page.getByTestId('standard-team-row').first().waitFor();
    report((await page.getByTestId('standard-team-row').count()) >= 14, `${viewport.name}: a lista dos times padrão`);
    await noOverflow(page, `Unidades e times ${viewport.name}`);
    await shot(page, `${viewport.name}-01-times-padrao`, { fullPage: true });

    await visit(page, `/admin/unidades/${organisationId}`);
    await page.getByTestId('unit-old-teams').waitFor();
    await noOverflow(page, `Unidade ${viewport.name}`);
    await shot(page, `${viewport.name}-02-unidade`, { fullPage: true });

    await page
      .getByTestId('unit-old-teams')
      .getByRole('listitem')
      .filter({ hasText: oldTeamName })
      .getByRole('button', { name: 'Juntar em…' })
      .click();
    await page.getByRole('dialog').getByRole('combobox').click();
    await page.getByRole('option', { name: 'Vendas', exact: true }).click();
    await page.getByTestId('merge-team-preview').waitFor();
    report(true, `${viewport.name}: a prévia do "Juntar em…"`);
    await shot(page, `${viewport.name}-03-juntar`);
    await context.close();
  });

  await section(`pessoas ${viewport.name}`, async () => {
    const { context, page } = await openAs(adminCookie, size);
    const email = placeEmails[index];

    await visit(page, '/admin/pessoas');
    await page.getByTestId('people-row').first().waitFor();
    await noOverflow(page, `Pessoas ${viewport.name}`);
    await shot(page, `${viewport.name}-04-pessoas`);

    await visit(page, `/admin/pessoas?filtro=falta-time-padrao&unidade=${organisationId}`);

    const row = page.getByTestId('people-row').filter({ hasText: email });

    await row.waitFor();
    await shot(page, `${viewport.name}-05-falta-time`);

    const select = row.getByTestId('person-quick-team').getByRole('combobox').last();

    // Com a lista fechada, uma letra não grava (o campo do Radix escolhe ao digitar).
    await select.focus();
    await page.keyboard.press('v');
    await page.waitForTimeout(800);
    report((await row.getByText('Salvo').count()) === 0, `${viewport.name}: uma letra com a lista fechada não grava`);

    await select.click();
    await page.getByRole('option', { name: 'Vendas', exact: true }).click();
    await row.getByText('Salvo').waitFor();
    report(await row.isVisible(), `${viewport.name}: a linha fica no lugar depois de gravar`);
    await page.getByTestId('people-placing-bar').waitFor();
    await shot(page, `${viewport.name}-06-colocada`);

    await row
      .getByRole('button', { name: /^Editar/ })
      .locator('visible=true')
      .first()
      .click();
    await page.locator('#person-team').waitFor();
    await page.waitForTimeout(600);
    await shot(page, `${viewport.name}-07-editar`);
    report(
      ((await page.locator('#person-team').textContent()) ?? '').includes('Vendas'),
      `${viewport.name}: o Editar abre com o time escolhido`,
    );
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Levar os documentos para o time de cada pessoa' }).click();
    await page.getByRole('alertdialog').waitFor();
    await page.waitForTimeout(400);
    await noOverflow(page, `Levar ${viewport.name}`);

    const inner = await page.getByRole('alertdialog').evaluate((node) => node.scrollWidth - node.clientWidth);

    report(inner <= 1, `Levar ${viewport.name}: o conteúdo cabe no diálogo${inner > 1 ? ` (${inner}px a mais)` : ''}`);
    await shot(page, `${viewport.name}-08-levar`);
    await context.close();
  });

  await section(`suas unidades ${viewport.name}`, async () => {
    const { context, page } = await openAs(chooserCookie, size);

    await visit(page, '/settings/profile');
    report(page.url().endsWith('/suas-unidades'), `${viewport.name}: quem falta escolher vai à tela`);
    await page.getByTestId('unit-choice-setor').click();
    await page.getByRole('option', { name: 'Vendas', exact: true }).click();
    await page.getByTestId('unit-choice-left-teams').waitFor();
    report(
      (await page.getByTestId('unit-choice-no-team').count()) === 0,
      `${viewport.name}: sem "Meu setor não aparece"`,
    );
    await noOverflow(page, `Suas unidades ${viewport.name}`);
    await shot(page, `${viewport.name}-09-suas-unidades`, { fullPage: true });
    await context.close();
  });
}

await finish();
