// REVALLE (v.63): chamado por `forms.test.mjs` (ver `shared.mjs`). Confere no navegador, no computador e no celular
// (390 px): o campo "Times que acompanham" no construtor, a faixa dos times na página do formulário (dono) e a página de
// quem acompanha só para ler (sem Editar, Encerrar e Apagar; com Pré-visualizar, o alcance e o "Quem falta" com
// "Reenviar o link" e "Avisar quem falta").
//
// Entrada: a URL, a sessão do dono e a de quem acompanha, e o id do formulário.
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, ownerCookie, trackerCookie, formId } = payload;

const PHONE = { width: 390, height: 844 };

const fitsWidth = async (page, width) =>
  await page.evaluate((limit) => document.documentElement.scrollWidth <= limit + 1, width);

for (const [label, viewport] of [
  ['computador', undefined],
  ['celular', PHONE],
]) {
  await section(`construtor (${label})`, async () => {
    const { context, page } = await openAs(ownerCookie, viewport);

    await page.goto(`${baseUrl}/formularios/novo`, { waitUntil: 'networkidle' });

    const field = page.getByTestId('form-tracking-teams-field');

    await field.getByText('Departamento Pessoal').waitFor();
    report(true, `${label}: o construtor tem "Times que acompanham" com os times padrão`);
    report((await field.getByRole('checkbox').count()) >= 14, `${label}: os 14 times padrão para marcar`);

    await field.getByText('Departamento Pessoal').click();
    report(
      (await field.getByTestId('form-tracking-team-Departamento Pessoal').getAttribute('data-state')) === 'checked',
      `${label}: marcar um time`,
    );
    report(await fitsWidth(page, viewport?.width ?? 1280), `${label}: o construtor cabe na largura`);
    await field.scrollIntoViewIfNeeded();
    await shot(page, `v63-construtor-times-${label}`);
    await context.close();
  });

  await section(`página do dono (${label})`, async () => {
    const { context, page } = await openAs(ownerCookie, viewport);

    await page.goto(`${baseUrl}/formularios/${formId}`, { waitUntil: 'networkidle' });

    const card = page.getByTestId('form-tracking-teams');

    await card.getByTestId('form-tracking-teams-names').waitFor();
    report((await card.innerText()).includes('Departamento Pessoal'), `${label}: o dono vê o time que acompanha`);
    report(await card.getByTestId('form-tracking-teams-edit').isVisible(), `${label}: o dono tem "Escolher times"`);
    report(await page.getByTestId('form-edit').isVisible(), `${label}: o dono tem "Editar"`);
    await context.close();
  });

  await section(`página de quem acompanha (${label})`, async () => {
    const { context, page } = await openAs(trackerCookie, viewport);

    await page.goto(`${baseUrl}/formularios/${formId}`, { waitUntil: 'networkidle' });
    await page.getByTestId('form-tracking-scope').waitFor();

    report((await page.getByTestId('form-tracking-scope').innerText()).includes('Juazeiro'), `${label}: diz o alcance`);
    report((await page.getByTestId('form-edit').count()) === 0, `${label}: sem "Editar"`);
    report((await page.getByTestId('form-toggle').count()) === 0, `${label}: sem "Encerrar"`);
    report((await page.getByTestId('form-delete').count()) === 0, `${label}: sem "Apagar"`);
    report((await page.getByTestId('form-tracking-teams-edit').count()) === 0, `${label}: sem "Escolher times"`);
    report(await page.getByTestId('form-preview').isVisible(), `${label}: tem "Pré-visualizar"`);
    report(await page.getByTestId('form-csv').isVisible(), `${label}: tem "Baixar planilha"`);
    report(await fitsWidth(page, viewport?.width ?? 1280), `${label}: a página cabe na largura`);
    await shot(page, `v63-acompanha-${label}`, { fullPage: true });

    await page.getByTestId('form-tab-missing').click();
    await page.getByTestId('form-missing').waitFor();
    report(await page.getByTestId('form-link-bulk-open').isVisible(), `${label}: tem "Avisar quem falta"`);
    report((await page.getByTestId('form-link-send').count()) > 0, `${label}: cada linha tem "Reenviar o link"`);
    await shot(page, `v63-acompanha-quem-falta-${label}`, { fullPage: true });

    await page.getByTestId('form-link-bulk-open').click();
    await page.getByTestId('form-link-bulk-plan').waitFor();
    report(
      /Vai avisar|Ninguém para avisar/.test(await page.getByTestId('form-link-bulk-plan').innerText()),
      `${label}: o aviso em lote mostra o plano antes de confirmar`,
    );
    await shot(page, `v63-avisar-quem-falta-${label}`);
    await page.keyboard.press('Escape');
    await context.close();
  });
}

await finish();
