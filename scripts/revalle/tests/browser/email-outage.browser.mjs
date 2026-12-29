// REVALLE (v.71): chamado por `email-outage.test.mjs` (ver `shared.mjs`), com o envio de e-mails fora do ar. O aviso do
// administrador, o convite que não saiu na página do documento, os textos pelo papel e a mensagem de quem pede o código.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, teamUrl, ids, signToken, formCode, cookies } = payload;
const CODE_TEXT = 'O RevSign não está conseguindo enviar e-mails agora';

const fits = async (page, what) => {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  report(extra <= 0, `${what}: sem rolagem lateral (${extra})`);
};

for (const width of [1280, 390]) {
  const viewport = { width, height: 900 };

  await section(`${width}: aviso do administrador`, async () => {
    const { context, page } = await openAs(cookies.admin, viewport);
    const banner = page.getByTestId('email-down-banner');

    for (const [name, path] of [
      ['inicio', '/'],
      ['pessoas', '/admin/pessoas'],
    ]) {
      await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle' });
      await banner.waitFor();

      const text = await banner.innerText();

      report(/fora do ar desde \d{2}\/\d{2}\/\d{4}/.test(text), `${width}: ${name}: desde quando`);
      report(text.includes('na fila') && text.includes('firewall'), `${width}: ${name}: contagem e o que fazer`);
      report(!/fake-smtp|test-user/.test(text), `${width}: ${name}: sem dados do servidor`);
      await fits(page, `${width}: ${name}`);
      await shot(page, `v71-${width}-aviso-${name}`);
    }

    const button = page.getByTestId('email-down-test');
    const box = await button.boundingBox();

    report(box.height >= 44, `${width}: "Testar agora" com 44 px (${box.height})`);
    await button.click();
    await page
      .getByText(/continua fora do ar|Espere um minuto/)
      .first()
      .waitFor();
    report(true, `${width}: "Testar agora" responde`);
    await context.close();
  });

  await section(`${width}: conta comum`, async () => {
    const { context, page } = await openAs(cookies.person, viewport);

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    report((await page.getByTestId('email-down-banner').count()) === 0, `${width}: conta comum não vê o aviso`);
    await context.close();
  });

  await section(`${width}: página do documento`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(`${baseUrl}/t/${teamUrl}/documents/${ids.held}`, { waitUntil: 'networkidle' });

    const timelines = page.getByTestId('recipient-send-timeline');

    await timelines.first().waitFor();

    const texts = await timelines.allInnerTexts();

    report(texts.length === 3, `${width}: os passos das 3 pessoas (${texts.length})`);
    report(
      texts.every((text) => text.includes('Convite ainda não saiu') && text.includes('sozinho')),
      `${width}: o convite que não saiu, em vez de "Enviado"`,
    );
    report(
      texts[0].includes('Ainda não assinou') &&
        texts[1].includes('Ainda não aprovou') &&
        texts[2].includes('Ainda não marcou como visto'),
      `${width}: o que falta pelo papel`,
    );
    await timelines.first().scrollIntoViewIfNeeded();
    await fits(page, `${width}: página do documento`);
    await shot(page, `v71-${width}-convite-nao-saiu`, { fullPage: true });
    await context.close();
  });

  await section(`${width}: página da nota`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(`${baseUrl}/notas-fiscais/${ids.invoice}`, { waitUntil: 'networkidle' });

    const rows = page.getByTestId('invoice-view-recipients').locator('> li');

    await rows.first().waitFor();

    const texts = await rows.allInnerTexts();
    const [signer, approver, viewer] = ['Ana Assina', 'Bruno Aprova', 'Vera Vê'].map((name) =>
      texts.find((text) => text.includes(name)),
    );

    report(signer.includes('Ainda não assinou'), `${width}: nota: quem assina`);
    report(
      approver.includes('Ainda não aprovou') && !approver.includes('Ainda não assinou'),
      `${width}: nota: quem aprova`,
    );
    report(
      viewer.includes('Ainda não marcou como visto') &&
        viewer.includes('Abriu o link') &&
        !/Visualizado|Ainda não assinou/.test(viewer),
      `${width}: nota: quem só vê`,
    );
    await rows.first().scrollIntoViewIfNeeded();
    await fits(page, `${width}: nota`);
    await shot(page, `v71-${width}-nota-papeis`);
    await context.close();
  });

  await section(`${width}: código do formulário`, async () => {
    const { context, page } = await openAs(null, viewport);

    await page.goto(`${baseUrl}/f/${formCode}`, { waitUntil: 'networkidle' });
    await page.locator('input').nth(0).fill('39053344705');
    await page.locator('input').nth(1).fill('07/03/1990');
    await page.getByTestId('form-verify').click();
    await page.getByTestId('form-email-mine').click();

    const error = page.getByTestId('form-error');

    await error.waitFor();
    report((await error.innerText()).startsWith(CODE_TEXT), `${width}: o motivo no formulário`);
    await fits(page, `${width}: formulário`);
    await shot(page, `v71-${width}-formulario-codigo`);
    await context.close();
  });

  await section(`${width}: código do documento`, async () => {
    const { context, page } = await openAs(null, viewport);

    await page.goto(`${baseUrl}/sign/${signToken}`, { waitUntil: 'networkidle' });

    const send = page.getByRole('button', { name: 'Enviar código para meu e-mail' });

    // A página se redesenha uma vez logo depois de abrir e fecha a janela: tenta de novo até o passo do código aparecer.
    for (let attempt = 0; attempt < 5 && (await send.count()) === 0; attempt += 1) {
      const dialog = page.getByRole('dialog');

      if ((await dialog.count()) === 0) {
        await page.getByRole('button', { name: /visto/i }).filter({ visible: true }).first().click();
        await page.waitForTimeout(500);
      }

      if ((await dialog.count()) > 0) {
        await dialog.getByRole('button', { name: /visto/i }).click();
        await send.waitFor({ timeout: 5000 }).catch(() => {});
      }
    }

    await send.click();

    const message = page.getByTestId('email-down-message');

    await message.waitFor();
    report((await message.innerText()).startsWith(CODE_TEXT), `${width}: o motivo na assinatura`);
    await fits(page, `${width}: assinatura`);
    await shot(page, `v71-${width}-assinatura-codigo`);
    await context.close();
  });
}

await finish();
