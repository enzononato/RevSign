# Admin → Documentos e o conteúdo dos documentos (v.33)

Para quem: TI e administradores do RevSign. O deploy está em `deploy.md`, seção "Antes de atualizar (documentos para o
admin, v.33)".

São duas coisas separadas:

- **A lista e a situação** de todos os documentos: todo administrador do sistema vê.
- **O conteúdo (PDF)** dos documentos dos outros: só quem tem a permissão **Ver o conteúdo de todos os documentos**.

## A lista (todo admin)

**Admin → Documentos** mostra todos os documentos, do mais recente para o mais antigo. A data é a do envio; no rascunho, a
da criação. Rascunhos e excluídos ficam fora até você escolher em **Situação**.

- Cada linha: data e hora, título, tipo, quem enviou, unidade · time, situação e as assinaturas ("2 de 3, falta Maria").
  Cópia e visualizador não contam nas assinaturas.
- Tipo: Nota fiscal, Apenas assinar, Contrato para colaboradores ou Patrimônio.
- Filtros: período, **Revenda** (a unidade do envio; também **Espaço pessoal**), time, situação e tipo. A busca acha
  título, nome ou e-mail de quem enviou ou assina. Tudo fica no endereço da página: dá para guardar ou mandar o link.
- **Revenda** (v.60, antes "Unidade"): "Todas as revendas" ou uma unidade pelo nome. No endereço, `?revenda=` com o id ou o
  endereço da organização (o mesmo de `/o/…`); o `?unidade=` antigo ainda vale. Vale para a lista, a contagem e a
  planilha. É a unidade do time do envio (a coluna "Unidade · time"), não a revenda de cada nota, que fica nas Notas fiscais.
- A busca por código continua: `user:123`, `team:123`, `recipient:123`, `envelope_…`, `document_…` ou só o número. Por
  código, o documento aparece em qualquer situação, menos na busca só pelo número, que segue o filtro.
- **Assinado e excluído (antes da trava)** (v.69), em **Situação**: os documentos com assinatura que alguém excluiu antes da
  v.69. Só leitura: não restaura nada. As versões de nota substituídas ficam fora, porque saíram pela troca de versão.
- O que uma pessoa arquiva continua aqui: arquivar vale só para a lista dela.
- A primeira página se atualiza a cada 30 segundos, com a aba visível.
- **Baixar a lista** gera a planilha `.csv` com os filtros da tela (até 10.000 documentos).

## Excluir (v.69)

- **Documento assinado não é excluído por ninguém**, nem pelo administrador do sistema, por tela, lote ou API. Conta como
  assinado o concluído e o que tem alguém que já assinou, aprovou ou marcou como visto (a cópia não conta), em qualquer
  situação. Na página do documento, um aviso fica no lugar do botão.
- **Sem assinatura:** exclui quem enviou, o Gerente ou Administrador do time do documento e, por **Admin → Documentos**, o
  administrador do sistema. Quem só recebeu não exclui, mesmo sendo Membro do time: arquiva para si.
- **Conta, time e organização:** a exclusão que levaria um documento assinado é recusada, com a quantidade na mensagem. Na
  conta, o que a pessoa enviou pelos times passa para quem criou a organização. No time, dá para transferir os documentos para
  outro time.
- O banco repete a trava (gatilho `revalle_protect_signed`). Para um caso legal, veja `deploy.md`, "Caso legal".

## O conteúdo (PDF): quem tem a permissão

A permissão só existe com a variável `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS` preenchida no servidor.

- **Donos:** os e-mails da variável (separados por vírgula, ponto e vírgula ou espaço; `Nome <e-mail>` também vale), com a conta ativa e o papel de administrador do sistema. O dono
  já tem a permissão.
- **Dar e tirar:** só um dono, em **Admin → Pessoas → Editar**, na conta de outro administrador. Vale na hora e fica
  registrado. Quem deixa de ser administrador perde a permissão, e voltar a ser não a devolve.
- **Com a permissão:** na página do documento, cada arquivo tem **Ver o PDF** e **Baixar** (a versão assinada, quando houver).
  É só leitura: não mostra o link de assinatura de ninguém e não grava nada no documento.
- **Na tela do time e na API também é só leitura.** Quem é só Membro do time e alcança o documento só pela
  permissão abre, baixa e duplica, com registro. Editar, reenviar, cancelar, excluir, mexer em
  destinatários, abrir o editor, ver anexos, o link de compartilhar e o detalhe pela API v1 respondem "não encontrado", mesmo
  que o botão apareça. As respostas vão sem o link de assinatura dos outros, sem o token do QR e sem os valores dos campos.
  Para agir num documento, a pessoa precisa ser Gerente do time.
- **Sem a permissão:** a página mostra os dados, os destinatários, a situação e o histórico, e diz que o conteúdo só abre para
  quem tem a permissão. O que cada um escreveu ou desenhou nos campos também não aparece.

### Variável mal escrita: continua protegido

Qualquer coisa escrita na variável liga a proteção. O pedaço que não é um e-mail é ignorado e não é dono de nada. Se nenhum
dono tem conta ativa de administrador, ninguém dá a permissão nem vê os acessos, até corrigir. O painel do admin mostra um
aviso (sem o valor da variável), e o início do app escreve um aviso no log. Só a variável vazia volta ao acesso da v.32.

### O que muda com a variável e sem ela

| | Variável vazia | Variável preenchida |
|---|---|---|
| Ver o conteúdo em Admin → Documentos | Ninguém | Donos e quem eles escolheram |
| Admin que é só Membro de um time | Vê o time inteiro (como na v.27) | Segue o papel: só o que enviou ou recebeu. Com a permissão, vê o time inteiro, com registro |
| Admin que é Gerente ou Administrador do time, ou administra a unidade | Vê o time | Vê o time (pelo papel) |
| Notas fiscais | Admin vê todas | Admin vê todas |
| Contratos para colaboradores | Igual | Igual |
| Marcar como nota fiscal o documento de outra pessoa | Qualquer admin | Só pelo papel no time, também para quem tem a permissão (marcar abriria o PDF a todo admin, sem registro) |
| Trocar o e-mail de um destinatário em Admin → Documentos | Livre | Registrado, e nunca para o e-mail de um admin sem a permissão |
| Acessos ao conteúdo | Nada é registrado | Registrado |

Vale nos dois casos, também com a variável vazia:

- a página do documento e a lista não mandam mais ao navegador os tokens de assinatura, o do QR nem os valores de formulário;
- o rascunho de contrato para colaboradores não aceita o arquivo de um documento;
- o painel não recebe mais o desenho da assinatura salva da pessoa;
- a conta desativada não abre o painel do admin nem a planilha, mesmo com a sessão aberta;
- a comparação de e-mail é literal: `_` e `%` não valem como coringa;
- a organização pessoal aberta pelo endereço (`/o/...`) leva ao time da unidade, e some de **Configurações → Organizações** (o
  admin do sistema continua vendo);
- se sobrou uma permissão gravada de quando a variável estava preenchida, excluir a conta ou tirar o papel de admin registra a
  saída dela.

## Acessos ao conteúdo (só os donos)

**Admin → Acessos ao conteúdo**, do mais recente para o mais antigo, com filtro por pessoa. Registra:

- quem abriu, baixou ou copiou um documento pela permissão, com o arquivo, a hora e o IP. Pela tela do time, pela API e pela
  página do admin. O que a pessoa vê pelo papel no time, enviou ou recebeu não entra quando ela abre pela tela do time;
- quem deu e quem tirou a permissão;
- o administrador que passou a ver um time inteiro (Gerente ou Administrador), quando a mudança foi pedida por um admin, ele
  aceitou um convite, ou uma conta que já era Gerente virou administradora;
- a troca do e-mail de um destinatário ou de uma conta, pelo painel do admin.

**Se o registro falhar, o arquivo não abre.** O registro não entra no histórico do documento nem no PDF. Nenhuma tela apaga
ou altera o registro, e ele fica mesmo se a conta ou o documento forem excluídos.

A conta de um dono é protegida: só outro dono troca o e-mail dela, tira o papel de administrador, desativa, reativa ou exclui.
O e-mail de quem tem a permissão também só muda por um dono. **Zerar autenticador** do dono continua com qualquer admin (senão
o único dono ficaria trancado para fora): fica registrado na conta, e ainda falta a senha para entrar.

## Limites conhecidos

A proteção real é ter **poucos administradores**.

- **Um admin pode se colocar como Gerente de um time** em Pessoas e ver os documentos dele. A mudança fica registrada, e os
  donos veem em "Acessos ao conteúdo". A abertura dos documentos, depois disso, é pelo papel e não é registrada.
- **Quem já administra uma unidade continua vendo os times dela.** O admin que criou a unidade, ou que tem papel de gerente ou
  administrador nela, é Administrador dos times. Confira em Pessoas ("criou a unidade", "administra a unidade") antes de
  ligar a variável.
- **Um admin troca o e-mail de uma conta comum** e pode entrar como ela. Fica registrado.
- **Uma conta comum que vira Gerente não é registrada**, só a de um administrador. Um admin que controle uma segunda conta
  pode usá-la assim.
- **Excluir uma conta** passa os documentos dela para quem criou a unidade, e **Juntar em…** leva os documentos de um time
  para outro. Trocar o time de uma pessoa, ou **Levar os documentos**, também leva os documentos dela para o time novo, onde o
  Gerente vê. Não entram em "Acessos ao conteúdo".
- **E-mail e webhooks:** um admin muda o servidor de e-mail das organizações (Transportes de e-mail), por onde passam links de
  assinatura e cópias assinadas.
- **Quem tem acesso ao servidor, ao banco ou ao backup** alcança os arquivos, e quem muda as variáveis no EasyPanel muda os
  donos.
- **O vigia dos papéis** compara os papéis dos administradores antes e depois de cada gravação pedida por um admin. Se a leitura
  de antes falhar, a gravação não acontece; se o registro falhar depois, a mudança vale e o erro vai para o log. A ligação de
  conta por SSO (que a Revalle não usa) não passa por ele.
- **O IP do registro** vem do cabeçalho `X-Forwarded-For`. Confira se o proxy do EasyPanel sobrescreve esse cabeçalho.
- **Lista muito grande:** cada atualização lê as datas de envio de todos os documentos do filtro. Com dezenas de milhares de
  documentos, acrescente um índice em `DocumentAuditLog (envelopeId, type, createdAt)`.
- **Cópia no computador:** o PDF aberto antes pela tela do time pode estar no cache do navegador da pessoa.

## Onde fica no código

- Regras: `packages/lib/revalle/content-access/rules.ts`; permissão, registro e página do documento:
  `packages/lib/server-only/revalle/content/`; a exceção do admin no time: `server-only/revalle/visibility/own-only.ts`.
- Lista: `packages/lib/revalle/admin-documents/` e `packages/lib/server-only/revalle/admin-documents/find.ts`.
- Rotas: `/admin/documents/:id/conteudo/:arquivo` e `/admin/documents/csv` (fora do layout do painel, para dar 403);
  `revalle.adminDocuments.*` e `revalle.content.*`.
- Tabelas: `RevalleContentGrant` e `RevalleContentAccessLog`.
- Testes: `scripts/revalle/tests/admin-documents.test.mjs`. Ele vê se a variável está ligada no app e roda os testes daquele
  modo. Rode uma vez sem ela e uma vez com o e-mail de `REVSIGN_ADMIN_EMAIL`
  (`NEXT_PRIVATE_REVALLE_CONTENT_OWNERS=… docker compose -f revalle/deploy/compose.hml.yml -f revalle/deploy/compose.test.yml … up -d documenso`).
