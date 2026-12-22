// REVALLE (v.54): chamado por `finance-approve.test.mjs` (ver `shared.mjs`). Confere o cabeçalho da página do documento
// de uma NF retida (todos assinaram, esperando o Financeiro): "Todos assinaram · Aguardando aprovação do Financeiro" e
// nunca "Aguardando 1 destinatário" (o plural do pt-BR punha 0 em "one").
//
// Entrada: a URL, o time (url), a sessão do dono e o id do envelope.
import { finish, openAs, payload, report, section } from './shared.mjs';

const { baseUrl, teamUrl, ownerCookie, envelopeId } = payload;

await section('cabeçalho da NF retida', async () => {
  const { context, page } = await openAs(ownerCookie);

  await page.goto(`${baseUrl}/t/${teamUrl}/documents/${envelopeId}`, { waitUntil: 'networkidle' });
  await page.getByText('Todos assinaram · Aguardando aprovação do Financeiro').first().waitFor({ timeout: 20_000 });
  report(true, 'o cabeçalho diz "Todos assinaram · Aguardando aprovação do Financeiro"');

  const body = await page.locator('body').innerText();

  report(!/Aguardando 1 destinat|Waiting on 1 recipient/i.test(body), 'ninguém aparece como pendente');
  report(!/\bago\b/.test(body), 'a atividade recente não tem tempo em inglês ("ago")');
  await context.close();
});

await finish();
