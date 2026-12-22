// REVALLE (Fase 7, Task 9): chamado por `ui-cleanup.test.mjs` (ver `shared.mjs`). Os menus, a busca, a lista de
// configurações, o editor e o seletor de papel são desenhados no navegador, então só um navegador de verdade confere que a
// IA, os Modelos, o papel Assistente, o Idioma e o Suporte saíram da tela (e que o resto continua lá).
//
// Entrada: a URL, o time e a organização (de uma unidade, v.27), o cookie da dona dela (conta comum) e um rascunho.
import { finish, openAs as openWithSession, payload, report, section, shot } from './shared.mjs';

const { phase = 'main', baseUrl, teamUrl, orgUrl, cookie, draftId } = payload;

// A tela sai em português, mas o teste vale para os dois idiomas: o que não pode aparecer, nem em inglês.
const TEMPLATES = /\b(Templates?|Modelos?)\b/i;
const LANGUAGE = /^(Language|Idioma)$/i;
const SUPPORT = /^(Support|Suporte)$/i;
const AI_BUTTON =
  /Detect with AI|Detectar com IA|Detect recipients|Detectar destinat|Enable AI|Ativar a IA|Ativar detec/i;
const ASSISTANT = /Can prepare|Pode preparar|Assistant|Assistente/i;
const SAVE_AS_TEMPLATE = /Save as Template|Salvar como modelo/i;
// v.27: só o administrador do sistema cria organização.
const CREATE_ORGANISATION = /Create Organisation|Criar organiza/i;
// v.54: criar equipe também é só do administrador do sistema (TI).
const CREATE_TEAM = /Create Team|Criar Equipe|Criar time/i;

const openAs = (viewport) => openWithSession(cookie, viewport);

const visit = async (page, route) => {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
};

const texts = (locator) => locator.allInnerTexts().then((list) => list.map((text) => text.trim()).filter(Boolean));

// ---- Fase do ADMIN (a conta é promovida por quem chama): vê Tokens de API e Webhooks, e só isso a mais ---------------
if (phase === 'admin') {
  await section('configurações do ADMIN', async () => {
    const { context, page } = await openAs();

    await visit(page, `/t/${teamUrl}/settings/general`);

    const adminNav = await page
      .locator('[data-testid^="unified-settings-nav-"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));

    for (const keep of [
      'team-general',
      'team-reminders',
      'team-members',
      'team-groups',
      'team-tokens',
      'team-webhooks',
    ]) {
      report(adminNav.includes(`unified-settings-nav-${keep}`), `o ADMIN vê ${keep} nas configurações`);
    }

    for (const hidden of ['preferences', 'branding', 'email', 'document', 'certificates', 'public-profile']) {
      report(
        !adminNav.some((id) => id?.endsWith(`-${hidden}`)),
        `o ADMIN também não vê ${hidden} (${adminNav.filter((id) => id?.endsWith(`-${hidden}`)).join(', ') || 'ausente'})`,
      );
    }

    await shot(page, '10-configuracoes-admin');

    await visit(page, `/t/${teamUrl}/documents`);
    await page.getByTestId('menu-switcher').click();
    await page.getByRole('menuitem').first().waitFor();
    report((await page.getByText(CREATE_ORGANISATION).count()) > 0, 'o menu da conta do ADMIN tem Criar organização');
    await page.keyboard.press('Escape');

    // v.54: o ADMIN continua com o botão "Criar equipe" nos times da organização.
    await visit(page, `/o/${orgUrl}/settings/teams`);
    report(
      (await page.getByRole('button', { name: CREATE_TEAM }).count()) > 0,
      'os times da organização oferecem Criar equipe ao ADMIN',
    );

    await visit(page, `/t/${teamUrl}/settings/tokens`);
    report(page.url() === `${baseUrl}/t/${teamUrl}/settings/tokens`, `o ADMIN abre /settings/tokens (${page.url()})`);
    report(
      /API Tokens|Tokens de API/i.test(await page.locator('body').innerText()),
      'a página de tokens mostra o título',
    );
    await visit(page, `/t/${teamUrl}/settings/webhooks`);
    report(
      page.url() === `${baseUrl}/t/${teamUrl}/settings/webhooks`,
      `o ADMIN abre /settings/webhooks (${page.url()})`,
    );
    await context.close();
  });

  await finish();
}

// ---- Menu do computador ----------------------------------------------------------------------------------------------
await section('menu do computador', async () => {
  const { context, page } = await openAs();

  await visit(page, `/t/${teamUrl}/documents`);
  await page.getByTestId('menu-switcher').waitFor();

  // Redesign v3: o menu do computador é a barra lateral azul.
  const links = await page
    .locator('[data-testid="app-sidebar"] a[href]')
    .evaluateAll((anchors) => anchors.map((a) => a.getAttribute('href')));

  report(links.includes(`/t/${teamUrl}/documents`), 'o menu do computador tem Documentos');
  report(links.includes('/notas-fiscais'), 'o menu do computador tem Notas fiscais');
  report(!links.some((href) => /\/templates/.test(href ?? '')), 'o menu do computador não tem Modelos');
  report(
    !TEMPLATES.test(await page.getByTestId('app-sidebar').innerText()),
    'a barra lateral não escreve Modelos/Templates',
  );
  await shot(page, '01-menu-computador');

  // Menu da conta: Idioma e Suporte saem; Unidade e time, Minha conta e Sair ficam. v.27: criar organização só para o ADMIN.
  await page.getByTestId('menu-switcher').click();
  await page.getByRole('menuitem').first().waitFor();

  const items = await texts(page.getByRole('menuitem'));

  report(
    items.length > 0 && items.some((text) => /^(Sign Out|Sair)$/i.test(text)),
    `o menu da conta abriu (${items.join(', ')})`,
  );
  report(!items.some((text) => LANGUAGE.test(text)), 'o menu da conta não tem Idioma');
  report(!items.some((text) => SUPPORT.test(text)), 'o menu da conta não tem Suporte');
  // v.50: "Configurações" virou "Unidade e time" e "Minha conta".
  report(
    items.some((text) => /^Unidade e time$/i.test(text)) && items.some((text) => /^Minha conta$/i.test(text)),
    'o menu da conta mantém Unidade e time e Minha conta',
  );
  report(
    (await page.getByText(CREATE_ORGANISATION).count()) === 0,
    'o menu da conta de quem não é ADMIN não tem Criar organização',
  );
  report((await page.getByText(CREATE_TEAM).count()) === 0, 'o menu da conta de quem não é ADMIN não tem Criar Equipe');
  await shot(page, '02-menu-da-conta');
  await page.keyboard.press('Escape');

  // v.54: nos times da organização, sem o botão "Criar equipe" e sem o diálogo pelo ?action=add-team.
  await visit(page, `/o/${orgUrl}/settings/teams?action=add-team`);
  await page.waitForTimeout(1_000);
  report(
    (await page.getByRole('button', { name: CREATE_TEAM }).count()) === 0 &&
      (await page.getByRole('dialog').count()) === 0,
    'os times da organização não oferecem Criar equipe a quem não é ADMIN',
  );
  await visit(page, `/t/${teamUrl}/documents`);

  // Busca (Ctrl+K): sem categoria de Modelos, sem "Alterar idioma"; com Documentos (controle positivo).
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').waitFor();

  const palette = await page.getByRole('dialog').innerText();

  report(/Document|Documento/i.test(palette), 'a busca abre com a categoria de Documentos');
  report(!TEMPLATES.test(palette), 'a busca não oferece Modelos');
  report(!/Change language|Alterar idioma|Mudar idioma/i.test(palette), 'a busca não oferece trocar o idioma');
  await shot(page, '03-busca');
  await context.close();
});

// ---- Menu do celular -------------------------------------------------------------------------------------------------
await section('menu do celular', async () => {
  const { context, page } = await openAs({ width: 360, height: 740 });

  await visit(page, `/t/${teamUrl}/documents`);
  await page.locator('header button').last().click();

  const sheet = page.getByRole('dialog');

  await sheet.waitFor();

  const mobileLinks = await sheet
    .locator('a[href]')
    .evaluateAll((anchors) => anchors.map((a) => a.getAttribute('href')));

  report(mobileLinks.includes(`/t/${teamUrl}/documents`), 'o menu do celular tem Documentos');
  report(mobileLinks.includes('/notas-fiscais'), 'o menu do celular tem Notas fiscais');
  report(!mobileLinks.some((href) => /\/templates/.test(href ?? '')), 'o menu do celular não tem Modelos');
  await shot(page, '04-menu-celular');
  await context.close();
});

// ---- Configurações ---------------------------------------------------------------------------------------------------
await section('configurações', async () => {
  const { context, page } = await openAs();

  await visit(page, `/t/${teamUrl}/settings/general`);

  // Se ainda existir um grupo "Preferências" (recolhido), abre antes de ler: as páginas escondidas ficam dentro dele.
  for (const group of await page.locator('[data-testid$="-preferences"]').all()) {
    await group.click();
  }

  const teamNav = await page
    .locator('[data-testid^="unified-settings-nav-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));

  for (const keep of ['team-general', 'team-reminders', 'organisation-teams']) {
    report(teamNav.includes(`unified-settings-nav-${keep}`), `as configurações mantêm ${keep}`);
  }

  // v.27: numa unidade, Membros e Grupos (do time e da organização) são só do ADMIN, que os vê na fase dele.
  for (const hidden of [
    'preferences',
    'branding',
    'email',
    'document',
    'certificates',
    'public-profile',
    'tokens',
    'webhooks',
    'members',
    'groups',
  ]) {
    report(
      !teamNav.some((id) => id?.endsWith(`-${hidden}`)),
      `as configurações não têm ${hidden} (${teamNav.filter((id) => id?.endsWith(`-${hidden}`)).join(', ') || 'ausente'})`,
    );
  }

  await shot(page, '05-configuracoes-time');

  // Página escondida aberta pelo endereço: cai nos documentos (time) ou nas configurações gerais (organização).
  await visit(page, `/t/${teamUrl}/settings/branding`);
  report(page.url() === `${baseUrl}/t/${teamUrl}/documents`, `/settings/branding no navegador cai em ${page.url()}`);
  await visit(page, `/t/${teamUrl}/templates`);
  report(page.url() === `${baseUrl}/t/${teamUrl}/documents`, `/templates no navegador cai em ${page.url()}`);
  await visit(page, `/o/${orgUrl}/settings/email`);
  report(
    page.url() === `${baseUrl}/o/${orgUrl}/settings/general`,
    `/o/.../settings/email no navegador cai em ${page.url()}`,
  );
  await context.close();
});

// ---- Lista de documentos e página do documento: sem "Salvar como modelo" ---------------------------------------------
await section('lista de documentos', async () => {
  const { context, page } = await openAs();

  await visit(page, `/t/${teamUrl}/documents`);
  await page.getByTestId('document-table-action-btn').first().click();

  const rowMenu = await page.getByRole('menu').innerText();

  report(/Duplicate|Duplicar/i.test(rowMenu), 'o menu da linha do documento abriu (tem Duplicar)');
  report(!SAVE_AS_TEMPLATE.test(rowMenu), 'o menu da linha do documento não tem Salvar como modelo');
  await shot(page, '06-menu-da-linha');
  await page.keyboard.press('Escape');
  await context.close();
});

// ---- Editor: sem IA, sem Assistente, sem Salvar como modelo ----------------------------------------------------------
await section('editor', async () => {
  const { context, page } = await openAs({ width: 1440, height: 1000 });

  await visit(page, `/t/${teamUrl}/documents/${draftId}/edit`);
  await page
    .getByText(/Add Myself|Adicionar a mim|Adicionar eu/i)
    .first()
    .waitFor();

  report(
    (await page.locator('svg.lucide-sparkles').count()) === 0,
    'o editor não tem o botão de IA (ícone de faíscas)',
  );
  report(
    !AI_BUTTON.test(await page.locator('body').innerText()),
    'o editor não escreve "Detectar destinatários/campos com IA"',
  );
  report(!SAVE_AS_TEMPLATE.test(await page.locator('body').innerText()), 'o editor não oferece Salvar como modelo');
  await shot(page, '07-editor-destinatarios');

  // Seletor de papel: Precisa assinar e os outros ficam; "Pode preparar" (Assistente) sai.
  await page.locator('button[title="SIGNER"]').first().click();

  const roles = await page.getByRole('listbox').innerText();

  report(
    /Needs to sign|Precisa assinar/i.test(roles),
    `o seletor de papel abriu (${roles.replace(/\s+/g, ' ').slice(0, 120)})`,
  );
  report(!ASSISTANT.test(roles), 'o seletor de papel não tem o papel Assistente');
  await shot(page, '08-seletor-de-papel');
  await page.keyboard.press('Escape');

  await visit(page, `/t/${teamUrl}/documents/${draftId}/edit?step=addFields`);
  await page.getByTestId('envelope-editor-step-addFields').waitFor();
  report(
    (await page.locator('svg.lucide-sparkles').count()) === 0,
    'a etapa de campos não tem o botão "Detectar com IA"',
  );
  report(!AI_BUTTON.test(await page.locator('body').innerText()), 'a etapa de campos não escreve "Detectar com IA"');
  await shot(page, '09-editor-campos');

  // `?ai=true` é o que o envio de arquivo adicionava quando a IA estava ligada: não pode abrir nenhum diálogo.
  await visit(page, `/t/${teamUrl}/documents/${draftId}/edit?ai=true`);
  await page
    .getByText(/Add Myself|Adicionar a mim|Adicionar eu/i)
    .first()
    .waitFor();
  report((await page.getByRole('dialog').count()) === 0, 'o editor com ?ai=true não abre diálogo de IA');
  await context.close();
});

await finish();
