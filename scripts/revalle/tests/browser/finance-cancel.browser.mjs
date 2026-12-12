// REVALLE (v.41): chamado por `finance-cancel.test.mjs` (ver `shared.mjs`). O Financeiro cancela uma nota pelo diálogo
// (o botão só vale com o motivo de 10 a 500 caracteres), e a página mostra a faixa "Cancelada pelo Financeiro" com o
// motivo, sem as ações de aprovar e corrigir; a lista mostra a etiqueta no filtro "Canceladas".
//
// Entrada: a URL, a sessão de quem é do Financeiro, o envio (`envelopeId`) e o título da nota (`title`).
import { finish, openAs, payload, report, section, shot } from './shared.mjs';

const { baseUrl, financeCookie, envelopeId, title, reason } = payload;

await section('Financeiro cancela pelo diálogo', async () => {
  const { context, page } = await openAs(financeCookie);

  await page.goto(`${baseUrl}/notas-fiscais/${envelopeId}`, { waitUntil: 'networkidle' });
  await page.getByTestId('finance-card').waitFor();

  report((await page.getByTestId('invoice-view-cancelled').count()) === 0, 'a nota viva não tem a faixa de cancelada');

  await page.getByTestId('finance-cancel-button').click();

  const dialog = page.getByTestId('finance-cancel-dialog');

  await dialog.waitFor();

  const confirm = dialog.getByRole('button', { name: 'Cancelar nota', exact: true });

  report(await confirm.isDisabled(), 'sem motivo, o botão de cancelar está desligado');

  await dialog.getByTestId('finance-cancel-reason').fill('curto');
  report(await confirm.isDisabled(), 'com motivo curto (5 caracteres), o botão continua desligado');
  report(
    /5 de 500/.test(await dialog.getByTestId('finance-cancel-counter').innerText()),
    'o contador mostra os caracteres',
  );

  await dialog.getByTestId('finance-cancel-reason').fill(reason);
  report(await confirm.isEnabled(), 'com motivo válido, o botão liga');
  await shot(page, 'v41-cancelar-dialogo');
  await confirm.click();

  const banner = page.getByTestId('invoice-view-cancelled');

  await banner.waitFor();

  const text = await banner.innerText();

  report(text.includes('Cancelada pelo Financeiro'), 'a faixa diz "Cancelada pelo Financeiro"');
  report(text.includes(`Motivo: ${reason}`), 'a faixa traz o motivo');
  report(!text.includes('já estava aprovada'), 'a nota não aprovada não tem a marca "já estava aprovada"');
  report((await page.getByTestId('finance-cancel-button').count()) === 0, 'o botão "Cancelar nota" some');
  report(
    (await page.getByRole('button', { name: /Aprovar conta|Corrigir conta ou centro|Enviar de novo/ }).count()) === 0,
    'as ações de aprovar, corrigir e reenviar somem',
  );
  await shot(page, 'v41-cancelada-pagina');
  await context.close();
});

await section('lista: etiqueta no filtro "Canceladas"', async () => {
  const { context, page } = await openAs(financeCookie);

  await page.goto(`${baseUrl}/notas-fiscais?financeiro=canceladas`, { waitUntil: 'networkidle' });

  const row = page.getByTestId('invoice-row').filter({ hasText: title }).first();

  await row.waitFor();
  report(
    (await row.getByTestId('invoice-row-cancelled').count()) === 1,
    'a linha mostra a etiqueta "Cancelada pelo Financeiro"',
  );
  report((await row.getByTestId('invoice-row-action').count()) === 0, 'a linha não tem o botão de aprovar');
  report(!/aguardando|falta/i.test(await row.innerText()), 'a linha não diz que aguarda assinatura');
  await shot(page, 'v41-cancelada-lista');
  await context.close();
});

// Revisão final da v.41: só com `busca` na URL (o link "Ver notas deste fornecedor"), o Financeiro não cai na fila
// "Aguardando o Financeiro": vê o histórico, inclusive a nota cancelada.
await section('busca sem filtro de fila mostra a nota cancelada', async () => {
  const { context, page } = await openAs(financeCookie);

  await page.goto(`${baseUrl}/notas-fiscais?busca=${encodeURIComponent(title)}`, { waitUntil: 'networkidle' });

  const row = page.getByTestId('invoice-row').filter({ hasText: title }).first();

  await row.waitFor();
  report((await row.getByTestId('invoice-row-cancelled').count()) === 1, 'a busca acha a nota cancelada');
  await context.close();
});

await finish();
