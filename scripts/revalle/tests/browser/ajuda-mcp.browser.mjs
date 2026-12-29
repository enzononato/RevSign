// REVALLE (v.67): chamado por `ajuda-mcp.test.mjs` (ver `shared.mjs`). A página Ajuda (busca, artigo, volta), a tela de
// consentimento (com o login no meio) e as conexões, no computador e no celular. Sem barra de rolagem lateral e sem erro
// no console. A volta para claude.ai é interceptada: nada sai para o site de verdade.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, admin, member, pedidos, login } = payload;

const VIEWPORTS = [
  { name: '1280', size: { width: 1280, height: 900 } },
  { name: '390', size: { width: 390, height: 844 } },
];

const watch = (page) => {
  const errors = [];

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text().split('\n')[0].slice(0, 200));
    }
  });
  page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));

  return errors;
};

const noSideScroll = async (page) =>
  await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

const visit = async (page, route) => {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
};

for (const { name, size } of VIEWPORTS) {
  await section(`Ajuda (${name})`, async () => {
    const { page } = await openAs(member, size);
    const errors = watch(page);

    await visit(page, '/novidades');

    if (name === '390') {
      await page.getByRole('button', { name: /menu/i }).first().click();
    }

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Ajuda', exact: true })
      .filter({ visible: true })
      .click();
    await page.getByTestId('help-areas').waitFor();
    report(new URL(page.url()).pathname === '/ajuda', `${name}: o menu abre a Ajuda`);
    report((await page.getByText('Administração', { exact: true }).count()) === 0, `${name}: sem a área de Admin`);
    report((await page.getByTestId('help-ai-section').count()) === 1, `${name}: com o perfil, vê a parte da IA`);
    report(await noSideScroll(page), `${name}: Ajuda sem rolagem lateral`);
    await shot(page, `v67-ajuda-${name}`);

    await page.getByTestId('help-search').fill('pagar nota com pix');
    await page.getByTestId('help-results').getByRole('link').first().waitFor();
    await shot(page, `v67-ajuda-busca-${name}`);
    await page.getByTestId('help-results').getByRole('link').first().click();
    await page.getByTestId('help-article').waitFor();
    report(page.url().endsWith('/ajuda/pagar-nota-com-pix'), `${name}: a busca leva ao artigo certo`);
    report(await noSideScroll(page), `${name}: artigo sem rolagem lateral`);
    await shot(page, `v67-ajuda-artigo-${name}`, { fullPage: true });
    await page.goBack();
    await page.getByTestId('help-results').waitFor();
    report(
      (await page.getByTestId('help-search').inputValue()) === 'pagar nota com pix',
      `${name}: voltar do artigo mantém a busca`,
    );
    report(errors.length === 0, `${name}: sem erro no console (${errors.join(' | ')})`);
  });

  await section(`IA (${name})`, async () => {
    const { page } = await openAs(admin, size);

    await visit(page, '/ajuda');
    await page.getByRole('link', { name: 'Usar no Claude ou no ChatGPT', exact: true }).click();
    await page.getByTestId('help-ai-connections').waitFor();
    report(
      (await page.getByTestId('help-ai-address').textContent()).trim() === `${baseUrl}/api/mcp`,
      `${name}: mostra o endereço para copiar`,
    );
    report(await noSideScroll(page), `${name}: parte da IA sem rolagem lateral`);
    await page
      .getByTestId('help-ai-section')
      .screenshot({ path: `${process.env.SHOT_DIR ?? '/tmp'}/v67-ia-${name}.png` });
  });

  await section(`programa no computador (${name})`, async () => {
    const { page } = await openAs(admin, size);

    await visit(page, `/conectar-ia?pedido=${pedidos[1]}`);
    await page.getByTestId('help-ai-consent-loopback').waitFor();
    report(await noSideScroll(page), `${name}: consentimento sem rolagem lateral`);
    await shot(page, `v67-consentimento-computador-${name}`);
  });
}

await section('consentimento com o login no meio', async () => {
  const { context, page } = await openAs(null);
  const errors = watch(page);

  await context.route('https://claude.ai/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>voltou</h1>' }),
  );
  await visit(page, `/conectar-ia?pedido=${pedidos[0]}`);
  report(new URL(page.url()).pathname === '/signin', 'sem sessão, vai para o login');
  await page.locator('input[type="email"]').fill(login.email);
  await page.locator('input[type="password"]').fill(login.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByTestId('help-ai-consent').waitFor();
  // O login recarrega a página: sem esperar a rede, o clique em "Autorizar" pode chegar antes da hidratação e se perder.
  await page.waitForLoadState('networkidle');
  report(
    (await page.getByTestId('help-ai-consent-client').textContent()).trim() === 'claude.ai' &&
      (await page.getByTestId('help-ai-consent-redirect').textContent()).trim() === 'claude.ai',
    'depois do login, a tela mostra o aplicativo e o destino',
  );
  await shot(page, 'v67-consentimento-1280');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'v67-consentimento-390', { fullPage: true });
  await page.getByRole('button', { name: 'Autorizar' }).click();
  await page.waitForURL('https://claude.ai/**');

  const url = new URL(page.url());

  report(
    url.pathname === '/api/mcp/auth_callback' && url.searchParams.has('code') && url.searchParams.has('state'),
    'Autorizar volta ao Claude com o código',
  );
  report(errors.length === 0, `sem erro no console no consentimento (${errors.join(' | ')})`);
});

await section('desconectar', async () => {
  const { page } = await openAs(admin);

  await visit(page, '/ajuda');

  const items = page.getByTestId('help-ai-connections').getByRole('listitem');

  await items.first().waitFor();

  const total = await items.count();

  await items.first().getByRole('button', { name: 'Desconectar' }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="help-ai-connections"] li').length < count,
    total,
  );
  report(true, 'Desconectar tira a conexão da lista');
});

await section('perfil em Pessoas → Editar', async () => {
  const { page } = await openAs(admin, { width: 1280, height: 1100 });

  await visit(page, `/admin/pessoas?q=${encodeURIComponent(payload.memberEmail)}`);
  await page
    .getByPlaceholder(/nome|e-mail|buscar/i)
    .first()
    .fill(payload.memberEmail);
  await page
    .getByTestId('people-row')
    .filter({ hasText: payload.memberEmail })
    .getByRole('button', { name: /^Editar/ })
    .filter({ visible: true })
    .first()
    .click();

  const profile = page.getByTestId('person-help-ai');

  await profile.scrollIntoViewIfNeeded();
  await shot(page, 'v67-pessoas-perfil');
  report((await profile.getByRole('switch').getAttribute('data-state')) === 'checked', 'o perfil aparece ligado');
  await profile.getByRole('switch').click();
  await page.getByText('Perfil "Usar a IA de ajuda" tirado', { exact: false }).first().waitFor();
  report(true, 'desligar o perfil vale na hora');
});

await finish();
