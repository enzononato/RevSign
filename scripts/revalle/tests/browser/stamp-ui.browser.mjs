// v.74: assinatura padrão. Roda DENTRO da imagem do Playwright (ver `shared.mjs`). A tela de assinar (V1 e V2) abre com o
// aviso do selo e sem quadro de desenhar; cadastro e perfil não pedem assinatura; "concluído" não mostra o
// nome em letra de mão.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const PAD = 'Assine Aqui';

const open = async (page, url) => {
  const response = await page.goto(`${payload.baseUrl}${url}`, { waitUntil: 'networkidle' });

  report(response.status() === 200, `${url.replace(/\/sign\/[^/]+/, '/sign/…')}: HTTP ${response.status()}`);
};

for (const [version, token] of Object.entries(payload.signTokens)) {
  for (const [size, viewport] of Object.entries({
    computador: { width: 1280, height: 900 },
    celular: { width: 390, height: 844 },
  })) {
    await section(`${version} ${size}`, async () => {
      const { context, page } = await openAs(undefined, viewport);

      await open(page, `/sign/${token}`);

      if (size === 'computador') {
        await page.getByTestId('revalle-stamp-note').first().waitFor();
        report(true, `${version}: aviso do selo na tela de assinar`);
      }

      report((await page.getByText(PAD).count()) === 0, `${version} ${size}: sem quadro de assinatura`);
      await shot(page, `selo-${version}-${size}`);

      // O campo (10% a 40% da largura, 80% a 88% da altura) só mostra o aviso: nenhum diálogo abre.
      if (version === 'v2') {
        const canvas = page.locator('.konva-container').first();

        await canvas.locator('canvas').first().waitFor();
        await canvas.evaluate((element) => {
          const rect = element.getBoundingClientRect();

          (element.closest('.embed--DocumentContainer') ?? window).scrollBy(0, rect.top + rect.height * 0.84 - 300);
          window.scrollBy(0, element.getBoundingClientRect().top + rect.height * 0.84 - 300);
        });
        await page.waitForTimeout(500);

        const box = await canvas.boundingBox();

        await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.84);
      } else {
        await page.locator('[data-field-type="SIGNATURE"]').first().click();
      }

      await page.getByText('O selo entra quando você concluir', { exact: true }).first().waitFor({ timeout: 8000 });
      report((await page.getByRole('dialog').count()) === 0, `${version} ${size}: clicar no campo só mostra o aviso`);
      await shot(page, `selo-${version}-${size}-aviso`);
      await context.close();
    });
  }
}

await section('concluído', async () => {
  const { context, page } = await openAs();

  await open(page, `/sign/${payload.completedToken}/complete`);
  await page.getByRole('heading').first().waitFor();

  const handwritten = await page.evaluate(
    () => [...document.querySelectorAll('.font-signature')].filter((element) => element.textContent.trim()).length,
  );

  report(handwritten === 0, 'concluído: sem o nome em letra de mão');
  await shot(page, 'selo-concluido');
  await context.close();
});

await section('cadastro', async () => {
  const { context, page } = await openAs();

  await open(page, '/signup');
  await page.getByLabel('CPF').waitFor();
  report((await page.getByText(PAD).count()) === 0, 'cadastro: sem quadro de assinatura');
  await shot(page, 'selo-cadastro', { fullPage: true });
  await context.close();
});

await section('perfil', async () => {
  const { context, page } = await openAs(payload.cookie);

  await open(page, '/settings/profile');

  const name = page.getByLabel('Nome completo');

  await name.waitFor();
  report((await page.getByText(PAD).count()) === 0, 'perfil: sem quadro de assinatura');

  const save = page.waitForResponse((response) => response.url().includes('profile.updateProfile'));

  await page.getByRole('button', { name: 'Atualizar perfil' }).click();
  report((await save).status() === 200, 'perfil: salva sem assinatura');
  await shot(page, 'selo-perfil');
  await context.close();
});

await finish();
