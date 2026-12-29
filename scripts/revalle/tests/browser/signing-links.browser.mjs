// REVALLE (v.71): chamado por `signing-links.test.mjs` (ver `shared.mjs`). Quem recebeu copia só o próprio link; quem enviou e
// o gerente copiam o de todos e têm "Links de Assinatura" no menu.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, teamUrl, run, envelopeId, title, cookies } = payload;

const openMenu = async (page, trigger) => {
  // A página se redesenha uma vez logo depois de abrir e fecha o menu: espera ele ficar aberto.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await trigger.click();
    await page.getByRole('menu').waitFor();
    await page.waitForTimeout(500);

    if ((await page.getByRole('menu').count()) > 0) {
      return;
    }
  }

  throw new Error('o menu não ficou aberto');
};

const linksItem = (page) => page.getByRole('menuitem', { name: 'Links de Assinatura' });

for (const width of [1280, 390]) {
  for (const [who, copies] of [
    ['owner', 3],
    ['manager', 3],
    ['member', 1],
  ]) {
    await section(`${width}: ${who}`, async () => {
      const { context, page } = await openAs(cookies[who], { width, height: 900 });

      await page.goto(`${baseUrl}/t/${teamUrl}/documents/${envelopeId}`, { waitUntil: 'networkidle' });

      const buttons = page.locator('li button:has(svg.lucide-copy)');

      await page.getByTestId('recipient-send-explanation').waitFor();

      const count = await buttons.count();

      report(count === copies, `${width}: ${who}: ${count} link(s) para copiar (esperado ${copies})`);
      await shot(page, `v71-${width}-links-${who}`, { fullPage: true });

      await page.goto(`${baseUrl}/t/${teamUrl}/documents?query=${encodeURIComponent(run)}`, {
        waitUntil: 'networkidle',
      });
      await openMenu(
        page,
        page.getByTestId('document-row-card').filter({ hasText: title }).getByTestId('document-table-action-btn'),
      );

      const hasItem = (await linksItem(page).count()) > 0;

      report(hasItem === (who !== 'member'), `${width}: ${who}: "Links de Assinatura" no menu = ${hasItem}`);
      await shot(page, `v71-${width}-menu-links-${who}`);

      if (hasItem) {
        await linksItem(page).click();
        await page.getByRole('dialog').waitFor();
        report(
          (await page.getByRole('dialog').locator('li').count()) === 3,
          `${width}: ${who}: a janela com os 3 links`,
        );
      }

      await context.close();
    });
  }
}

await finish();
