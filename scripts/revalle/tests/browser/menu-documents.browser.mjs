// REVALLE (v.20, v.27): chamado por `menu-documents.test.mjs` (ver `shared.mjs`). Confere, no navegador, o item
// "Documentos" do menu lateral fora das páginas de time: a conta nos times de unidade vê o time da unidade principal (o
// do setor); o cookie de um time do espaço pessoal é ignorado (no HTML e depois da hidratação); ao abrir outro time de
// unidade, o cookie do último time é gravado e, voltando a Notas fiscais pelo menu (sem recarregar) e recarregando, o
// item vai a ele; a conta só com o espaço pessoal e a conta recuperada (sem organização até entrar) não veem o item. Sem
// erro de hidratação no console.
//
// Entrada: a URL e as contas (`member`: cookie, personalTeamUrl, primaryTeamUrl, otherUnitTeamUrl; `personalOnly`:
// cookie; `healed`: cookie ou null).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, lastTeamCookie, oneYearInSeconds, member, personalOnly, healed } = payload;

const HYDRATION = /hydrat|did not match|server rendered/i;

const href = (teamUrl) => `/t/${teamUrl}/documents`;

const mainNav = (page) => page.getByRole('navigation', { name: 'Navegação principal' });

const documentsLink = (page) => mainNav(page).getByRole('link', { name: 'Documentos', exact: true });

const documentsHref = async (page) => {
  const link = documentsLink(page);

  await link.waitFor();

  return await link.getAttribute('href');
};

// O menu já saiu (o link de Notas fiscais está lá) e não tem "Documentos".
const hasNoDocumentsLink = async (page) => {
  await mainNav(page).getByRole('link', { name: 'Notas fiscais' }).waitFor();

  return (await documentsLink(page).count()) === 0;
};

const visit = async (page, route) => {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
};

const watchHydration = (page) => {
  const errors = [];

  page.on('console', (message) => {
    if (message.type() === 'error' && HYDRATION.test(message.text())) {
      errors.push(message.text().split('\n')[0]);
    }
  });
  page.on('pageerror', (error) => {
    if (HYDRATION.test(error.message)) {
      errors.push(error.message.split('\n')[0]);
    }
  });

  return errors;
};

await section('times de unidade', async () => {
  const { context, page } = await openAs(member.cookie);
  const hydration = watchHydration(page);

  await visit(page, '/notas-fiscais');

  const first = await documentsHref(page);

  report(
    first === href(member.primaryTeamUrl),
    `nunca abriu um time: Documentos vai ao time da unidade principal (${first})`,
  );
  await shot(page, 'menu-unidade-principal');

  // O cookie do último time apontando para o espaço pessoal (de antes da v.27) é ignorado, no servidor e no navegador.
  await context.addCookies([{ name: lastTeamCookie, value: member.personalTeamUrl, url: baseUrl }]);
  await visit(page, '/notas-fiscais');

  const withPersonal = await documentsHref(page);

  report(
    withPersonal === href(member.primaryTeamUrl),
    `com o último time no espaço pessoal: Documentos vai ao time da unidade principal (${withPersonal})`,
  );

  // Abre outro time de unidade: o navegador grava o cookie do último time (1 ano, todo o site).
  await visit(page, href(member.otherUnitTeamUrl));

  const cookie = (await context.cookies(baseUrl)).find((item) => item.name === lastTeamCookie);
  const daysLeft = cookie ? (cookie.expires - Date.now() / 1000) / 86_400 : 0;

  report(
    cookie?.value === member.otherUnitTeamUrl && cookie.path === '/' && daysLeft > oneYearInSeconds / 86_400 - 2,
    `ao abrir outro time de unidade, o cookie do último time é gravado (${cookie?.value}, ${Math.round(daysLeft)} dias)`,
  );

  // O pedido seguinte, sem JavaScript: o HTML do servidor já traz Documentos para esse time.
  const ssr = await (await context.request.get(`${baseUrl}/notas-fiscais`)).text();

  report(
    ssr.includes(`href="${href(member.otherUnitTeamUrl)}"`),
    'no pedido seguinte, o HTML do servidor já traz Documentos para o último time de unidade aberto',
  );

  // Volta a Notas fiscais pelo menu, sem recarregar.
  await mainNav(page).getByRole('link', { name: 'Notas fiscais' }).click();
  await page.waitForURL(/\/notas-fiscais$/);

  const afterNav = await documentsHref(page);

  report(
    afterNav === href(member.otherUnitTeamUrl),
    `depois de abrir outro time de unidade, pelo menu: Documentos vai a ele (${afterNav})`,
  );

  // Recarregando: o servidor lê o cookie e já manda o link certo.
  await visit(page, '/notas-fiscais');

  const afterReload = await documentsHref(page);

  report(
    afterReload === href(member.otherUnitTeamUrl),
    `depois de abrir outro time de unidade, recarregando: Documentos vai a ele (${afterReload})`,
  );

  // Clicar em Documentos abre a lista do time.
  await documentsLink(page).click();
  await page.waitForURL(new RegExp(`${href(member.otherUnitTeamUrl)}$`));
  report(true, 'clicar em Documentos abre os documentos do time');
  await shot(page, 'menu-outro-time-de-unidade');

  report(hydration.length === 0, `sem erro de hidratação (${hydration.join(' | ') || 'nenhum'})`);
  await context.close();
});

await section('só o espaço pessoal', async () => {
  const { context, page } = await openAs(personalOnly.cookie);
  const hydration = watchHydration(page);

  await visit(page, '/notas-fiscais');
  report(await hasNoDocumentsLink(page), 'conta só com o espaço pessoal: o menu não tem Documentos');
  await shot(page, 'menu-so-pessoal');
  report(hydration.length === 0, `sem erro de hidratação (${hydration.join(' | ') || 'nenhum'})`);
  await context.close();
});

if (healed) {
  await section('conta recuperada', async () => {
    const { context, page } = await openAs(healed.cookie);

    await visit(page, '/notas-fiscais');
    report(
      await hasNoDocumentsLink(page),
      'conta sem organização, ao entrar: o menu abre sem Documentos (o pessoal recuperado fica escondido)',
    );
    await context.close();
  });
} else {
  report(false, 'conta recuperada: o teste da conta sem organização não passou, sem conta para abrir');
}

await finish();
