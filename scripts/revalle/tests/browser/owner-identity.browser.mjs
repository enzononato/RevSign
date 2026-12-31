// REVALLE (v.73): chamado por `email-owner-change.test.mjs` (ver `shared.mjs`). A 1280 e a 390 px: o filtro "Conferir
// identidade", o aviso em "Editar" e a escolha de quem usa a conta em "E-mail mudou de dono" (sem marcar).
//
// Entrada: a URL, o cookie do admin, o e-mail da conta (`email`), o nome no RH (`hrName`) e a pessoa a escolher (`owner`).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, adminCookie, email, hrName, owner } = payload;

for (const [name, width, height] of [
  ['1280', 1280, 900],
  ['390', 390, 844],
]) {
  await section(`identidade ${name}`, async () => {
    const { context, page } = await openAs(adminCookie, { width, height });

    await page.goto(`${baseUrl}/admin/pessoas?filtro=conferir-identidade&busca=${encodeURIComponent(email)}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForLoadState('networkidle');
    await page.getByText('Conferir identidade').last().waitFor();
    await shot(page, `${name}-01-filtro`);

    await page
      .getByRole('button', { name: /Editar/ })
      .first()
      .click();

    const alert = page.getByTestId('person-identity-alert');

    await alert.waitFor();
    report((await alert.textContent()).includes(hrName), `${name}: o aviso diz de quem é no RH`);
    await alert.scrollIntoViewIfNeeded();
    await shot(page, `${name}-02-aviso`);

    await page.getByTestId('person-owner-check').getByRole('button', { name: 'E-mail mudou de dono' }).click();
    await page.getByLabel(/Quem usa este e-mail agora/).fill(owner);
    await page.getByRole('button', { name: new RegExp(owner) }).click();

    const chosen = page.getByTestId('owner-chosen');

    await chosen.waitFor();
    report((await chosen.textContent()).includes(owner), `${name}: a pessoa escolhida aparece`);
    await chosen.scrollIntoViewIfNeeded();
    await shot(page, `${name}-03-escolhida`);

    const box = await page.getByRole('button', { name: 'Marcar', exact: true }).boundingBox();

    report(!!box && box.width > 0, `${name}: o botão Marcar aparece`);

    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

    report(extra <= 1, `${name}: sem rolagem horizontal`);
    await context.close();
  });
}

await finish();
