# Ajuda (manual) e servidor MCP (v.67, manual completo na v.68)

O manual do RevSign é um conteúdo só, usado em dois lugares: a página **Ajuda** (`/ajuda`) e o servidor **MCP**, que deixa a
pessoa perguntar no Claude ou no ChatGPT. O servidor MCP só lê o manual e as Novidades. Ele não vê documentos, notas,
pessoas nem configurações, e não faz nada no RevSign.

## Manter o manual

**Regra: mudou uma função, atualize o artigo dela na mesma versão.** Um manual errado é pior que nenhum.

- Artigos: `packages/lib/revalle/help/articles/{basico,conta,documentos,notas,areas,admin,ajuda}.ts`. Campos em `help/types.ts`.
- A cada versão, junto com `release-notes.ts`:
  1. liste as telas, botões, prazos e permissões que mudaram;
  2. procure o nome antigo nos artigos (`grep -rn "nome do botão" packages/lib/revalle/help`);
  3. corrija passo, limite e pergunta; função nova ganha artigo novo;
  4. confira cada frase **na tela ou no código** (nome exato do botão, caminho do menu, quem pode). Não copie dos docs;
  5. declare em `help`, na entrada da versão em `release-notes.ts`, os artigos criados ou alterados. Se nenhum mudou, escreva
     por quê: `help: { none: 'Só correção interna: nenhuma tela mudou.' }`;
  6. rota nova de quem está logado entra em `help/coverage.ts`, com os artigos ou o motivo de não ter;
  7. atualize a tabela de cobertura abaixo e rode `cd packages/lib && npx vitest run revalle/help`.

**O teste falha** se a versão (da v.68 em diante) não declarar `help`, se um id não existir, ou se surgir rota logada fora de
`coverage.ts`. Não contorne com um motivo vago: o Enzo quer o manual completo e atualizado em toda alteração.

- **Confira no código antes de escrever.** O manual só afirma o que o sistema faz naquela versão. "Só X pode" e "não dá para"
  se conferem na checagem do **servidor** (a rota ou o `server-only`), não só no botão da tela.
- **Nome de botão:** o texto final é o de `packages/lib/translations/revalle/pt-BR.po`; o `pt-BR/web.po` só vale quando o termo
  não está lá (o build aplica o primeiro por cima). Ex.: "Team Settings" aparece como "Time".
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

## Cobertura do manual (v.68)

Função que a pessoa vê → artigo. Mudou, criou ou tirou função? Atualize o artigo, esta tabela e, se for rota,
`packages/lib/revalle/help/coverage.ts` (o teste confere as rotas).

### Conta, menu e times

| Função | Onde | Artigo |
|---|---|---|
| Criar conta, confirmar e-mail | Cadastro | `criar-conta` |
| Entrar, esqueci a senha | Entrada | `entrar-e-esqueci-a-senha` |
| Trocar a senha | Configurações → Segurança | `trocar-senha` |
| App autenticador, códigos de recuperação | Configurações → Segurança | `app-autenticador` |
| Passkeys | Configurações → Segurança | `passkeys` |
| Sessões, atividade, contas vinculadas | Configurações → Segurança | `sessoes-e-atividade` |
| Nome, foto, assinatura | Configurações → Perfil | `meu-perfil` |
| Sair da unidade, excluir a conta | Configurações → Organizações e Perfil | `sair-da-unidade-ou-excluir-conta` |
| Convite para organização | Caixa de entrada, e-mail | `aceitar-convite` |
| Telas do primeiro acesso | Depois de entrar | `suas-unidades`, `confirme-seus-dados` |
| Menu, página inicial, sair | Menu | `menu-e-pagina-inicial` |
| Pesquisar (Ctrl K) | Menu | `pesquisar-no-revsign`, `admin-pesquisa-geral` |
| Tema claro e escuro | Pesquisar, menu do celular | `tema-claro-ou-escuro` |
| Novidades, Ajuda, IA | Menu | `novidades`, `usar-a-ajuda`, `ajuda-no-claude-ou-chatgpt` |
| Trocar de revenda ou time, papéis | Menu, Documentos | `revendas-e-times`, `quem-ve-o-que`, `gerente-do-time` |
| Validade e lembretes do time | Configurações → Time | `prazo-e-lembretes-do-time` |
| Análises do time | Menu do nome | `analises-do-time` |
| Configurações da unidade, membros, grupos | Configurações → Unidade | `admin-configuracoes-da-unidade` |
| Tokens de API e webhooks | Configurações → Time | `admin-tokens-e-webhooks` |

### Assinar, enviar e acompanhar

| Função | Onde | Artigo |
|---|---|---|
| Ver o que falta assinar | Caixa de entrada | `caixa-de-entrada` |
| Assinar, aprovar | Tela de assinatura | `assinar-documento`, `desenhar-ou-digitar-assinatura` |
| Recusar | Tela de assinatura | `recusar-documento` |
| Avisos de prazo, vez, conta errada, bloqueio | Ao abrir o link | `avisos-ao-abrir-para-assinar` |
| Assinar sendo de fora | Link do e-mail | `pessoa-de-fora-assina` |
| Política de privacidade | `/privacidade` | `dados-guardados-na-assinatura` |
| Verificar documento | `/verificar` | `verificar-documento` |
| Busca, filtros, menu de três pontos | Documentos | `lista-de-documentos` |
| Enviar Documento, arrastar, tipos e limites | Documentos, editor | `enviar-documento`, `arquivos-aceitos` |
| "Apenas assinar" ou "Nota fiscal" | Janela de envio | `apenas-assinar-ou-nota-fiscal` |
| Caixa de texto | Editor | `caixa-de-texto` |
| Papel, ordem, grupo, próximo signatário | Editor | `papeis-e-ordem-de-assinatura` |
| Trocar pessoa depois do envio | Página do documento | `mudar-destinatario-depois-do-envio` |
| Validade, lembretes, e-mails, visibilidade | Configurações do Documento | `configuracoes-do-documento` |
| Anexos (links) | Editor | `anexos-do-documento` |
| Pastas | Documentos | `pastas-de-documentos` |
| Ações em lote | Barra da lista | `acoes-em-varios-documentos` |
| Duplicar, renomear | Menu do documento | `duplicar-ou-renomear-documento` |
| Situação, comprovante de envio | Página do documento | `acompanhar-documento` |
| Reenviar, copiar link | Página do documento | `reenviar-e-lembretes` |
| Cancelar, excluir | Menu do documento | `cancelar-ou-excluir-documento` |
| Arquivar, desarquivar, filtro Arquivados | Documentos, Caixa de entrada | `arquivar-documento` |
| Baixar | Lista, página, assinatura | `baixar-documento-assinado` |
| Certificado e Logs de Auditoria | Logs de Auditoria | `certificado-e-historico-do-documento` |
| E-mails do documento | Caixa de e-mail | `emails-do-documento` |

### Notas fiscais

| Função | Onde | Artigo |
|---|---|---|
| Situações da nota | Lista e página da nota | `caminho-da-nota-fiscal` |
| Enviar nota, conta, centro, descrição | Janela de envio | `enviar-nota-fiscal`, `varias-notas-no-mesmo-envio` |
| Sugestão da IA | Janela de envio | `leitura-automatica-da-nota` |
| Unidade da nota no envio | Janela de envio | `escolher-unidade-da-nota` |
| Boleto, PIX, chave, titular | Janela de envio | `pagar-nota-com-boleto`, `pagar-nota-com-pix` |
| Conta e centro no PDF | Editor | `caixa-conta-e-centro-no-pdf` |
| Marcar como nota fiscal | Página do documento | `marcar-documento-como-nota` |
| Quadros, PDF, versões | Página da nota | `pagina-da-nota-fiscal` |
| Aprovar; corrigir; cancelar | Página da nota | `aprovar-nota-fiscal`, `corrigir-conta-ou-centro`, `cancelar-nota-fiscal` |
| Mudar o pagamento | Página da nota | `mudar-forma-de-pagamento` |
| Nota repetida, Receita | Envio e página da nota | `avisos-da-nota-fiscal` |
| Lançar, lote, prova, desfazer | Fila A lançar, página da nota | `lancar-nota-fiscal` |
| Filas e número no menu | Notas fiscais | `filas-do-financeiro`, `boletos-por-vencimento` |
| Busca, filtros, planilha | Notas fiscais | `buscar-e-exportar-notas` |
| Recusada, duplicar | Página do documento | `nota-fiscal-recusada` |
| Quem vê, chave PIX | Geral | `quem-ve-as-notas-fiscais` |
| E-mails da nota | Geral | `emails-da-nota-fiscal` |
| Mudar de unidade (admin) | Página da nota | `admin-mudar-unidade-da-nota` |
| Contas, Prompt, chaves guardadas | Admin → Contas contábeis | `admin-contas-contabeis` |
| Voltar notas antigas para "A lançar" | Admin → Contas contábeis | `admin-notas-antigas-a-lancar` |

### Contratos, termos de equipamento e formulários

| Função | Onde | Artigo |
|---|---|---|
| Criar contrato, representante, quadros | Novo contrato | `criar-contrato-colaboradores` |
| Lista de pessoas e erros | Novo contrato | `lista-do-contrato-colaboradores` |
| Campos do Word, exemplo | Novo contrato | `contrato-em-word` |
| Situações, busca, Baixar situação | Página do contrato | `acompanhar-contrato-colaboradores` |
| Ver histórico (cada linha) | Página do contrato | `historico-da-pessoa-no-contrato` |
| Reenviar, trocar e-mail | Página do contrato | `reenviar-contrato-ou-trocar-email` |
| Pausar e retomar | Página do contrato | `pausar-envio-contrato` |
| Assinados, .zip | Página do contrato | `baixar-contratos-assinados` |
| Escolher times | Página do contrato | `times-que-acompanham-contrato` |
| Encerrar | Página do contrato | `encerrar-contrato-colaboradores` |
| Lado do colaborador | Link do e-mail | `assinar-contrato-colaborador` |
| Termos, filtros, planilha | Termos de equipamento | `termos-de-equipamento` |
| Criar formulário ou termo | Formulários | `criar-formulario`, `tipos-de-pergunta-formulario` |
| Quem responde | Criar e editar | `quem-pode-responder-formulario` |
| Termo com assinatura | Criar | `termo-com-assinatura-formulario` |
| Código por e-mail | Criar e editar | `codigo-por-email-formulario` |
| Pré-visualizar | Criar, editar, página | `pre-visualizar-formulario` |
| Link e QR code | Página do formulário | `divulgar-formulario` |
| Respostas, planilha, assinado | Página do formulário | `acompanhar-respostas-formulario` |
| Quem falta, avisar | Página do formulário | `avisar-quem-falta-formulario` |
| Times que acompanham | Página do formulário | `times-que-acompanham-formulario` |
| Editar, encerrar, reabrir, apagar | Página do formulário | `editar-encerrar-formulario` |
| Página pública | Link `/f/...` | `responder-formulario` |

### Administração

| Função | Onde | Artigo |
|---|---|---|
| Editar pessoa, time na linha | Pessoas | `admin-pessoas` |
| Filtros, selos, avisos | Pessoas | `admin-filtros-de-pessoas` |
| Perfis; IA de ajuda | Pessoas → Editar | `admin-perfis`, `admin-ia-de-ajuda` |
| Trocar de unidade, levar as notas | Pessoas → Editar | `admin-pessoa-trocou-de-unidade` |
| E-mail mudou de dono | Pessoas → Editar | `admin-email-mudou-de-dono` |
| Contas sem confirmar; base do RH | Pessoas | `admin-contas-sem-confirmar`, `admin-base-do-rh` |
| Botões do topo de Pessoas | Pessoas | `admin-organizar-pelo-rh`, `admin-levar-documentos`, `admin-reparar-mudanca` |
| Unidades e times | Unidades e times | `admin-unidades-e-times`, `admin-criar-times-padrao`, `admin-juntar-time-antigo` |
| Usuários | Usuários | `admin-criar-usuario`, `admin-corrigir-conta`, `admin-desativar-reativar-conta`, `admin-excluir-conta` |
| Lista de documentos | Documentos | `admin-documentos` |
| Destinatário, exclusão pelo Admin | Documento | `admin-corrigir-destinatario`, `admin-excluir-documento` |
| Selar novamente | Documentos não selados | `admin-documentos-nao-selados` |
| Ver o conteúdo, acessos | Pessoas, Acessos ao conteúdo | `admin-conteudo-dos-documentos` |
| Aviso no topo; bloqueio de domínio | Configurações do Site | `admin-aviso-no-topo`, `admin-bloquear-dominio` |
| Servidores de e-mail | Menu do Admin | `admin-servidores-de-email` |
| Aviso "envio de e-mails fora do ar", Testar agora, fila e resumo | Topo de todas as telas | `admin-email-fora-do-ar` |
| Organizações, Reivindicações | Menu do Admin | `admin-organizacoes` |
| Estatísticas e insights | Menu do Admin | `admin-estatisticas` |
| Farol mensal; Verificações | Menu do Admin | `admin-farol-mensal`, `admin-verificacoes` |

### Fora do manual, e por quê

| O que | Motivo |
|---|---|
| Modelos, link direto, envio em massa por modelo, "Salvar como modelo" | Escondidos no RevSign. O manual ensina "Duplicar" |
| Marca, e-mail, preferências, certificados, perfil público, suporte | Escondidos: o servidor manda para outra página |
| SSO, domínios de e-mail da organização, faturamento | Dependem da cobrança ou da nuvem do Documenso |
| Admin → Domínios de E-mail | Está no menu, mas depende de recurso de pacote; uso não confirmado |
| Entrada com Google ou Microsoft | Depende da configuração do servidor |
| Editor antigo ("Documento (Legado)") | Só para documentos criados nele |
| "ID Externo", "URL de Redirecionamento", "Acesso ao documento", passo "Visualizar" do editor | Opções técnicas, sem uso no dia a dia |
| Denunciar remetente | A página existe, mas nenhum e-mail leva a ela |
| Tamanho máximo, arquivos por envio, aceitar Word, prazo e ritmo padrão dos lembretes | Configuráveis: o manual fala do limite, sem número |
| Quem tem a permissão de ver o conteúdo, e se está em uso | Não dá para saber pelo código |
| Número de tentativas, limites por hora | Detalhe de segurança |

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
