// REVALLE (v.70): chamado por `document-permissions.test.mjs` (ver `shared.mjs`). O que cada um vê na lista, na página do
// documento, no endereço do editor, nas pastas, em "sair da unidade" e no Admin, no computador (1280) e no celular (390).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, teamUrl, teamId, organisationId, run, cookies, titles, ids, folderName, unitName, commonName } =
  payload;

const list = `${baseUrl}/t/${teamUrl}/documents?query=${encodeURIComponent(run)}`;
const documentUrl = `${baseUrl}/t/${teamUrl}/documents/${ids.sent}`;
const CHANGES = ['Editar', 'Renomear', 'Mover para Pasta', 'Cancelar', 'Reenviar'];

const rowOf = (page, title) => page.getByTestId('document-row-card').filter({ hasText: title });
const item = (page, name) => page.getByRole('menuitem', { name, exact: true });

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

const fits = async (page, what) => {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  report(extra <= 0, `${what}: sem rolagem lateral (${extra})`);
};

const menuNames = async (page) =>
  (await page.getByRole('menuitem').allInnerTexts()).map((text) => text.split('\n')[0].trim());

for (const width of [1280, 390]) {
  const viewport = { width, height: 900 };

  await section(`${width}: lista, quem só recebeu`, async () => {
    const { context, page } = await openAs(cookies.member, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await openMenu(page, rowOf(page, titles.sent).getByTestId('document-table-action-btn'));

    const names = await menuNames(page);

    report(!CHANGES.some((name) => names.includes(name)), `${width}: sem alterar no menu (${names.join(', ')})`);
    report(names.includes('Baixar') && names.includes('Duplicar'), `${width}: Baixar e Duplicar continuam`);
    await shot(page, `v70-${width}-menu-recebido`);
    await context.close();
  });

  await section(`${width}: lista, quem enviou`, async () => {
    const { context, page } = await openAs(cookies.owner, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await openMenu(page, rowOf(page, titles.sent).getByTestId('document-table-action-btn'));

    const names = await menuNames(page);

    report(
      CHANGES.every((name) => names.includes(name)),
      `${width}: quem enviou tem tudo (${names.join(', ')})`,
    );
    await shot(page, `v70-${width}-menu-enviado`);
    await context.close();
  });

  await section(`${width}: página do documento`, async () => {
    const member = await openAs(cookies.member, viewport);

    await member.page.goto(documentUrl, { waitUntil: 'networkidle' });
    report(
      (await member.page.getByRole('link', { name: 'Modificar destinatários' }).count()) === 0,
      `${width}: quem recebeu não tem o lápis dos destinatários`,
    );
    await fits(member.page, `${width}: página do documento`);
    await openMenu(
      member.page,
      member.page.getByTestId('document-page-view-action-btn').filter({ visible: true }).first(),
    );
    const names = await menuNames(member.page);

    report(!CHANGES.some((name) => names.includes(name)), `${width}: página sem alterar (${names.join(', ')})`);
    await shot(member.page, `v70-${width}-pagina-recebido`);
    await member.context.close();

    const manager = await openAs(cookies.manager, viewport);

    await manager.page.goto(documentUrl, { waitUntil: 'networkidle' });
    report(
      (await manager.page.locator(`a[href*="/documents/${ids.sent}/edit?step=signers"]`).count()) === 1,
      `${width}: o Gerente tem o lápis dos destinatários`,
    );
    await manager.context.close();
  });

  await section(`${width}: editor de documento alheio pelo endereço`, async () => {
    const { context, page } = await openAs(cookies.member, viewport);

    for (const path of ['edit', 'legacy_editor']) {
      await page.goto(`${documentUrl}/${path}`, { waitUntil: 'networkidle' });
      await page.getByText('Você não pode alterar este documento').waitFor();
      report(true, `${width}: /${path} mostra o aviso`);
    }

    await fits(page, `${width}: aviso do editor`);
    await shot(page, `v70-${width}-editor-alheio`);
    await page.getByRole('link', { name: 'Ver o documento' }).click();
    await page.getByRole('heading', { name: titles.sent }).waitFor();
    report(true, `${width}: o botão leva ao documento`);
    await context.close();

    const owner = await openAs(cookies.owner, viewport);

    await owner.page.goto(`${documentUrl}/edit`, { waitUntil: 'networkidle' });
    report(
      (await owner.page.getByText('Você não pode alterar este documento').count()) === 0,
      `${width}: quem enviou abre o editor`,
    );
    await owner.context.close();
  });

  await section(`${width}: pastas`, async () => {
    for (const [who, cookie, expected] of [
      ['Membro', cookies.member, 0],
      ['quem criou', cookies.owner, 1],
      ['Gerente', cookies.manager, 1],
    ]) {
      const { context, page } = await openAs(cookie, viewport);

      await page.goto(`${baseUrl}/t/${teamUrl}/documents`, { waitUntil: 'networkidle' });

      const card = page.locator(`[data-folder-name="${folderName}"]`);

      await card.waitFor();
      await card.scrollIntoViewIfNeeded();
      report(
        (await card.getByTestId('folder-card-more-button').count()) === expected,
        `${width}: pasta, ${who}: ${expected ? 'com' : 'sem'} menu`,
      );
      await shot(page, `v70-${width}-pasta-${who.replace(' ', '-').toLowerCase()}`);
      await context.close();
    }
  });

  await section(`${width}: lote, mover o que não é seu`, async () => {
    const { context, page } = await openAs(cookies.member, viewport);

    await page.goto(list, { waitUntil: 'networkidle' });
    await page.getByRole('checkbox', { name: 'Selecionar tudo' }).click();
    await page
      .getByRole('button', { name: 'Limpar seleção' })
      .locator('xpath=..')
      .getByRole('button', { name: 'Mover' })
      .click();

    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: folderName }).click();
    await dialog.getByRole('button', { name: 'Mover', exact: true }).click();
    await page
      .getByText(/ficaram onde estavam/)
      .first()
      .waitFor();
    report((await page.getByText('Nada foi movido').count()) > 0, `${width}: o aviso diz que nada foi movido`);
    await shot(page, `v70-${width}-lote-mover`);
    await context.close();
  });

  await section(`${width}: sair da unidade e excluir a conta`, async () => {
    const { context, page } = await openAs(cookies.member, viewport);

    await page.goto(`${baseUrl}/settings/organisations`, { waitUntil: 'networkidle' });

    const unit = page.getByRole('row').filter({ hasText: unitName });
    const common = page.getByRole('row').filter({ hasText: commonName });

    report(
      await page.getByText('Ninguém sai sozinho de uma unidade da Revalle').isVisible(),
      `${width}: a página explica`,
    );
    await fits(page, `${width}: organizações`);
    report((await unit.getByRole('button', { name: 'Sair' }).count()) === 0, `${width}: a unidade não tem Sair`);
    report((await common.getByRole('button', { name: 'Sair' }).count()) === 1, `${width}: a comum tem Sair`);
    await shot(page, `v70-${width}-organizacoes`);

    await page.goto(`${baseUrl}/settings/profile`, { waitUntil: 'networkidle' });

    const notice = page.getByText('só é excluída pelo TI');

    await notice.scrollIntoViewIfNeeded();
    report(
      (await page.getByRole('button', { name: 'Excluir conta' }).filter({ visible: true }).count()) === 0,
      `${width}: sem Excluir conta`,
    );
    await shot(page, `v70-${width}-conta`);
    await context.close();
  });

  await section(`${width}: Admin, antes de tirar`, async () => {
    const { context, page } = await openAs(cookies.admin, viewport);

    for (const [name, url] of [
      ['organizacao', `${baseUrl}/admin/organisations/${organisationId}`],
      ['time', `${baseUrl}/admin/teams/${teamId}`],
    ]) {
      await page.goto(url, { waitUntil: 'networkidle' });
      await page
        .getByRole('row')
        .filter({ hasText: payload.memberEmail })
        .getByRole('button', { name: 'Remover' })
        .first()
        .click();

      const dialog = page.getByRole('dialog');

      await dialog.waitFor();

      const text = await dialog.innerText();

      report(/passam para\s+\S+.*dono da organização/s.test(text), `${width}: Admin, ${name}: diz para quem passam`);
      await shot(page, `v70-${width}-admin-${name}`);
    }

    await context.close();
  });
}

await finish();
