# Ajuda (manual) e servidor MCP (v.67)

O manual do RevSign é um conteúdo só, usado em dois lugares: a página **Ajuda** (`/ajuda`) e o servidor **MCP**, que deixa a
pessoa perguntar no Claude ou no ChatGPT. O servidor MCP só lê o manual e as Novidades. Ele não vê documentos, notas,
pessoas nem configurações, e não faz nada no RevSign.

## Manter o manual

**Regra: mudou uma função, atualize o artigo dela na mesma versão.** Um manual errado é pior que nenhum.

- Artigos: `packages/lib/revalle/help/articles/{basico,notas,areas,ajuda}.ts`. Campos em `help/types.ts`.
- A cada versão, junto com `release-notes.ts`:
  1. liste as telas, botões, prazos e permissões que mudaram;
  2. procure o nome antigo nos artigos (`grep -rn "nome do botão" packages/lib/revalle/help`);
  3. corrija passo, limite e pergunta; função nova ganha artigo novo;
  4. confira cada frase **na tela ou no código** (nome exato do botão, caminho do menu, quem pode). Não copie dos docs;
  5. rode `cd packages/lib && npx vitest run revalle/help`.
- Escreva para quem não é técnico: frases curtas, passos na ordem, e sempre o que **não** dá para fazer (`limits`).
- `id` é o endereço do artigo e o que a IA guarda: não mude depois de publicado.
- `adminOnly: true` esconde o artigo de quem não é administrador, na página e no MCP. Todo artigo da área `ADMIN` tem.
- `profiles` mostra o aviso do perfil necessário; o artigo continua visível.
- Fora do manual: segredo, IP, nome de servidor, variável de ambiente, dado de pessoa e detalhe que ajude a burlar regra
  (número exato de tentativas, o que não fica registrado).
- Tela nova: importe só de `help/types` e `help/search`. `help/index` traz todos os artigos, inclusive os de Admin, e só pode
  ser usado no servidor.

O teste confere ids, campos, telas que existem e se a busca acha o artigo certo para perguntas reais. Quando alguém disser
"procurei e não achei", acrescente a pergunta ao teste e as palavras em `keywords`.

## Quem pode usar no Claude ou no ChatGPT

- Administrador do sistema com a conta ativa: sempre.
- Os outros: perfil **Usar a IA de ajuda** em Admin → Pessoas → Editar, desligado por padrão, por pessoa.
- Conferido no banco a cada chamada e a cada renovação. Tirar o perfil, desativar a conta (à mão ou pela folha) ou marcar
  "E-mail mudou de dono" corta na hora. Neste último, o perfil também sai: a pessoa nova não herda.

## Conectar

Endereço: `https://<endereço do RevSign>/api/mcp` (a Ajuda mostra o certo, com **Copiar endereço**).

**Claude** ([documentação](https://claude.com/docs/connectors/custom/add-unlisted)): Customize → Connectors → Add → Add custom
connector → cole o endereço → Continue → Add → Connect → **Autorizar** na tela do RevSign. Planos Free (um conector), Pro,
Max, Ultra, Team e Enterprise. No Team e no Enterprise, o dono adiciona em Organization settings → Connectors, e cada pessoa
clica em Connect. Se a tela perguntar o tipo de login, deixe o que o Claude marcou ("Detected").

**ChatGPT** ([documentação](https://developers.openai.com/api/docs/guides/developer-mode),
[planos](https://help.openai.com/en/articles/12584461)): só no navegador. chatgpt.com/plugins → sinal de mais → Add custom MCP
server → nome, endereço e OAuth → confirme o aviso → Create as a plugin → instale → **Autorizar** na tela do RevSign. Na
conversa, `@` e o nome. A OpenAI confirma o recurso para Business, Enterprise e Edu, com liberação do administrador de lá; a
página não fala dos planos pessoais.

## Como funciona

| Peça | Onde |
|---|---|
| Ferramentas (`buscar_na_ajuda`, `abrir_artigo`, `listar_areas`, `ver_novidades`) | `apps/remix/server/api/mcp/help-server.ts` |
| Rotas `/api/mcp`, `/api/mcp/oauth/*` e `/.well-known/oauth-*` | `apps/remix/server/api/mcp/route.ts` |
| Tela de consentimento `/conectar-ia` | `apps/remix/app/routes/conectar-ia.tsx` |
| Regras do pedido (cliente, volta, PKCE) | `packages/lib/revalle/help-ai/oauth.ts` |
| Documento do cliente, acesso, códigos, tokens e conexões | `packages/lib/server-only/revalle/help-ai/` |

- **Protocolo:** MCP por Streamable HTTP, sem estado, com o SDK oficial (`@modelcontextprotocol/server`, versão fixa). Atende
  a revisão 2026-07-28 e as de 2025. Só `POST`.
- **Quem conecta:** o cliente se identifica pelo endereço do documento público dele (Client ID Metadata Document). Só
  `claude.ai`, `claude.com` e `chatgpt.com`, em `/oauth/...`. Não há registro dinâmico (DCR): a especificação o marca como
  obsoleto, e os dois clientes não precisam. Outro aplicativo entra acrescentando o host em `CLIENT_HOSTS`, depois de revisar.
- **Busca do documento:** só https nesses hosts, sem redirecionamento, 5 segundos, 32 KB, recusando host que resolva para IP
  interno. Fica 5 minutos na memória.
- **Volta:** igual à do documento, letra por letra, em https. Exceção da especificação para programa no computador (Claude
  Code): `http://localhost` ou `127.0.0.1`, só com a porta livre, com aviso na tela.
- **PKCE S256 e `resource`** obrigatórios. `state` e `iss` voltam no sucesso e no erro.
- **Prazos:** código 2 minutos e um uso; acesso 30 minutos; renovação 30 dias, trocada a cada uso; a conexão inteira 180
  dias. Código ou renovação usados duas vezes cortam a conexão. Até 10 conexões por pessoa (a mais antiga sai).
- **Tokens:** aleatórios, só o SHA-256 no banco. Valem só em `/api/mcp`; sessão, cookie e token de API não valem lá.
- **Limites:** por IP na autorização, no token e no endpoint; por pessoa no consentimento e nas perguntas (60 por minuto).
  Ajustáveis em `NEXT_PRIVATE_REVALLE_RATE_LIMITS` (`revalle.help-ai.*`).
- **CORS:** nenhum. Os dois chamam de servidor para servidor. `Origin` de outro site é recusado (403).
- **Registro:** cada conexão fica em `RevalleMcpConnection` (quem, aplicativo, quando, último uso, quando e por que acabou).
  O texto das perguntas não é gravado. O Claude e o ChatGPT guardam as conversas pelas regras deles.
- **Faxina:** toda noite às 03:40 saem códigos e tokens vencidos; a linha da conexão fica.

Não acrescente ferramenta que leia dados do RevSign ou faça ação sem um design novo: o consentimento e o escopo
(`ajuda:ler`) prometem só a leitura do manual.

## Se não conectar

| O que aparece | O que ver |
|---|---|
| "Pedido de conexão inválido" | Aplicativo fora da lista, ou o app sem saída para `claude.ai` ou `chatgpt.com` |
| "Você ainda não pode conectar" | Falta o perfil em Pessoas → Editar |
| O Claude diz que não achou o login | `curl` nos endereços `/.well-known/...` (ver `deploy.md`, v.67); proxy bloqueando |
| Erro de endereço diferente | A pessoa colou com barra no fim, ou `NEXT_PUBLIC_WEBAPP_URL` está diferente do domínio |
| Pede para conectar de novo | Passou de 30 dias sem uso ou de 180 dias, ou a renovação foi usada duas vezes |
| Foi para "Suas unidades" ou "Confirme seus dados" | Termine a tela e comece a conexão de novo no aplicativo |

## Testes

- `cd packages/lib && npx vitest run revalle/help revalle/help-ai server-only/revalle/help-ai`
- `scripts/revalle/tests/ajuda-mcp.test.mjs` (stack local, com internet): ataques ao OAuth, acesso, ferramentas e telas.
  Para incluir o cliente oficial, instale `@modelcontextprotocol/client@2.6.0` numa pasta fora do repositório e aponte
  `REVSIGN_MCP_SDK_DIR` para ela.
