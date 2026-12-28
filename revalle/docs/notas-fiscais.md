# RevSign — notas fiscais, conta contábil e centro de custo (Fases 5 a 9)

Guia para o Enzo e para a TI. Explica como configurar a sugestão de conta contábil, o que o remetente vê, a página
**Notas fiscais**, a planilha exportada e o trabalho do **Financeiro** (seção 9).

## Como funciona, em uma frase

Quando alguém envia uma nota fiscal (NF) para assinatura, o RevSign percebe que é uma NF, pede ao Gemini (Google) uma
sugestão de conta contábil e obriga o remetente a escolher a conta e o centro de custo antes de enviar. O RevSign não manda e-mail da nota
para a contabilidade nem para o Financeiro: tudo o que precisa de ação fica na página **Notas fiscais** (seção 5).

- Desde a Fase 6, a conta **faz parte do que é assinado**: quem assina vê "Nota fiscal · Conta contábil: {código} – {nome}",
  ela fica na prova de cada signatário e no certificado (com a aprovação do Financeiro). Ver `prova.md`. O carimbo não
  muda. Trocar a conta depois do envio cria uma nova versão, que todos assinam de novo.
- A sugestão é só uma sugestão: o RevSign nunca escolhe a conta sozinho.
- Desde a Fase 7, toda NF leva também um **centro de custo**, de uma lista fixa: 101 Puxada, 201 Armazém, 301
  Administrativo, 401 Vendas e 501 Entrega. Quem envia escolhe; a IA não participa. A NF só é enviada com a conta **e**
  o centro. Depois do envio, o centro já escolhido não muda pela página do documento: a correção é do Financeiro (sozinha ou junto com a
  conta) e gera uma nova versão que todos assinam de novo (seção 9, "Corrigir conta ou centro").
- O centro de custo também **faz parte do que é assinado**: quem assina vê "Nota fiscal · Conta contábil: {código} – {nome}
  · Centro de custo: 101 – Puxada" (numa NF sem centro, a frase de antes; numa NF sem conta, marcada depois do envio,
  "Nota fiscal · Centro de custo: 101 – Puxada"), a prova de cada signatário guarda o centro que a pessoa viu, com ou sem
  conta, e o certificado ganha a linha "Centro de custo visto ao assinar" em cada signatário e a linha
  "Centro de custo: 101 – Puxada" no topo. O certificado e o `/verificar` só informam o centro: não dizem quem
  conferiu o centro. Ver `prova.md`.
- Sem a chave do Gemini, tudo funciona do mesmo jeito, só que sem sugestão: o remetente escolhe na lista.
- Desde a Fase 9, um envio pode ter **várias notas fiscais e boletos**: cada nota tem a sua conta, o seu centro, a sua
  aprovação do Financeiro e a sua linha na lista, e o boleto é conferido com as notas (seção 10).
- Desde a v.29, cada nota é **conferida** (chave de acesso, número, CNPJ do emitente na Receita, fornecedor e Revalle como
  destinatária), e o Financeiro registra a conferência no portal oficial (seção 11).
- Desde a v.41, o **Financeiro** confere a conta e o centro, pode corrigir um deles (ou os dois) numa nova versão e aprova
  para encerrar a nota. A **Contabilidade** só consulta (lista, página da nota, PDF e planilha). O Financeiro também
  pode **cancelar** uma nota, com motivo, sem apagá-la (seção 9, "Cancelar nota"), e a lista tem **busca** por
  fornecedor, número da nota, remetente ou CNPJ (seção 5).

## 1. Importar a lista de contas

No site, entre com uma conta de administrador e abra **Admin → Contas contábeis**.

O arquivo é um CSV separado por **ponto e vírgula**, com estas colunas, nesta ordem e com esta primeira linha:

```
numero;nome;descricao;tipo
2.1.03;Fornecedores;Compra de mercadorias e insumos a prazo;pagar
3.1.01;Serviços de terceiros;Serviços tomados de pessoa jurídica;pagar
1.1.02;Clientes;Vendas a prazo;receber
4.9.99;Outras despesas;;
```

- `numero`: o número da conta, do jeito que a contabilidade usa (ex.: `2.1.03`). Não pode repetir.
- `nome`: o nome curto da conta.
- `descricao`: quando usar a conta. É o que mais ajuda a IA a acertar; escreva em frases simples. Pode ficar vazia.
- `tipo`: `pagar`, `receber` ou vazio.
- Até 5.000 contas e 1 MB.

**Salvando no Excel:** **Arquivo → Salvar como → "CSV UTF-8 (delimitado por vírgulas)"**. Apesar do nome, o Excel em
português grava com ponto e vírgula. Se o arquivo vier em outro formato (o "CSV" comum do Excel), o RevSign tenta ler
como Windows-1252 e avisa na prévia. Se aparecer o erro "Salve o arquivo como CSV UTF-8", salve de novo com essa opção.

Passo a passo:

1. Envie o arquivo (ou cole o texto) e clique em **Ver prévia** (no arquivo, a prévia sai sozinha).
2. Confira o número de contas válidas. Se houver erro, a tela mostra a linha; corrija e envie de novo. Nada é gravado
   enquanto houver erro.
3. Clique em **Aplicar**.

**A lista nova substitui a atual.** Conta que sumiu da lista fica **inativa**: documentos antigos continuam mostrando
número e nome, mas ela não aparece mais para documentos novos. Nada é apagado. Se a conta voltar numa importação
futura, ela é reativada.

## 2. Editar o prompt

Na mesma tela, campo **Prompt**. É a instrução para a IA, em português, com as regras da empresa. Exemplo:

> Somos uma distribuidora. Compra de mercadoria para revenda vai em Fornecedores (2.1.03). Manutenção de veículos e
> empilhadeiras vai em Serviços de terceiros (3.1.01). Energia, água e telefone vão em Despesas gerais.

O RevSign acrescenta sozinho, depois do seu texto, a lista de contas ativas (número, nome, tipo e descrição) e o
formato da resposta. Você não precisa colar a lista no prompt.

A IA só pode responder um código da lista: o RevSign manda os códigos das contas ativas como opções fechadas, e ela não
consegue inventar conta. Isso não garante a conta certa, por isso a sugestão continua sendo só uma sugestão. Se os
códigos somarem mais de 30 mil caracteres, essa trava sai sozinha, porque o Gemini recusa listas muito grandes; a
sugestão continua funcionando, e o RevSign descarta a resposta se a conta não existir. A lista real, de 138 contas,
soma menos de mil.

**Cache por arquivo.** Cada arquivo (pelo seu SHA-256, uma "impressão digital" do PDF) vai ao Gemini **uma vez só**. Se
o mesmo PDF for enviado de novo, a sugestão vem do cache, sem nova chamada. Por isso:

- **Trocar o prompt ou a lista não refaz as sugestões já feitas.** Elas continuam como estavam.
- Exceção: se a conta sugerida ficou inativa, a sugestão guardada não é usada e a IA é chamada de novo.
- O botão **"Sugerir de novo"** (no diálogo de envio) ignora o cache e chama a IA com o prompt e a lista atuais.

## 3. Chave do Gemini

- **Sem e-mail para a contabilidade.** A tela de admin não tem mais o campo **E-mail da contabilidade**, e o PDF
  assinado não é mais enviado por e-mail. A conta atual de cada nota está sempre na página **Notas fiscais** e na
  planilha; quem lança as notas confere por elas.
- **Chave do Gemini:** no EasyPanel, serviço `revsign` → **Environment**, defina `GEMINI_API_KEY` com a chave do
  [Google AI Studio](https://aistudio.google.com/apikey) e faça o **Deploy**. A chave fica só no servidor; nunca vai para
  o navegador nem para o repositório.
- A tela de admin mostra o estado: "Gemini configurado (modelo …)", "sem chave do Gemini" ou "desligada".
- Para desligar a IA sem apagar a chave: `NEXT_PRIVATE_REVALLE_INVOICE_AI=disabled`.
- Modelo: `NEXT_PRIVATE_REVALLE_GEMINI_MODEL` (padrão `gemini-3.6-flash`). Precisa ser Gemini 2.5 ou mais novo.

## 4. O que o remetente vê

1. Ele sobe o PDF e clica em **Enviar documento**. Se for NF, o diálogo mostra o bloco **Nota fiscal · Conta contábil**.
   Desde a v.27, uma linha em destaque mostra de que unidade é a nota ("Nota da unidade **Juazeiro**"), com
   **Trocar a unidade** para quem está em mais de uma unidade (`unidades-e-acesso.md`).
2. Enquanto a IA pensa, aparece "Buscando sugestão…" (até uns 20 segundos). Depois, a sugestão com o motivo e o
   botão **Usar sugestão**. Ele também pode buscar outra conta na lista (por número ou nome). Sem a sugestão (IA fora do
   ar, por exemplo), ele escolhe na lista do mesmo jeito. Se a lista de contas estiver vazia, o bloco diz "Nenhuma
   conta contábil cadastrada. Fale com o administrador." (mesmo que já houvesse uma conta escolhida) e nenhuma NF pode
   ser enviada.
   Logo abaixo da conta fica o **Centro de custo**: uma lista com os cinco centros, "Selecione o centro de custo".
   Na mesma chamada, a IA lê da nota o **fornecedor**, o **número** e o **valor total**, e o bloco os mostra abaixo da
   sugestão: "Lido pela IA: ACME Ltda · Nº 12345 · R$ 1.234,56" (só o que ela conseguiu ler). Veja a seção "Dados da
   nota lidos pela IA" mais abaixo.
   Cada nota também mostra a linha "No PDF: …", que diz se a conta e o centro serão impressos e onde (seção "A conta e o
   centro de custo no PDF final"); ela não trava o envio.
3. O botão **Enviar** só libera depois das duas escolhas, a conta e o centro de custo. Com as duas, o documento sai e a
   NF fica aguardando a aprovação do Financeiro. Se a conta escolhida saiu da lista antes do envio (ficou inativa), o
   envio é recusado do mesmo jeito e a pessoa escolhe outra. A nova versão criada pelo Financeiro numa troca de conta
   leva o centro da versão anterior e não pede o centro de novo.
4. Se o RevSign não tiver certeza (PDF escaneado, sem texto), pergunta "Este documento é uma nota fiscal?" e o botão
   **Enviar** fica bloqueado até a resposta ("Responda para enviar"). Com "Sim", o PDF vai para a IA e a conta é
   escolhida como numa NF comum; com "Não", o documento segue como um documento comum. Se o RevSign errou e não é NF,
   há o botão **Não é nota fiscal**.
5. Depois do envio, a página do documento mostra ao dono e ao admin:
   - numa NF, o cartão **Conta contábil**, só de leitura: a conta, o centro de custo ("Centro de custo: 101 – Puxada")
     e a situação no Financeiro ("Aguardando aprovação do Financeiro", "Aprovada pelo Financeiro" ou, se o Financeiro
     corrigiu a conta ou o centro, "Substituída…" com o botão **Abrir a nova versão**; se cancelou, "Cancelada pelo
     Financeiro"). Depois do envio, quem corrige a conta ou o centro é o Financeiro. Numa NF que ainda não tem centro (marcada depois do envio ou
     enviada antes da Fase 7), o dono ou o admin escolhe o primeiro no próprio cartão, sem nova versão, desde que a NF esteja enviada ou
     concluída (numa NF recusada, cancelada ou excluída o servidor recusa). Essas NFs
     continuam sendo aprovadas e concluídas normalmente sem o centro;
   - num PDF escaneado enviado sem a resposta (pela API), o cartão **Conta contábil** com a pergunta "Este documento é
     uma nota fiscal?" e o botão **Marcar como nota fiscal**;
   - num documento comum (ou numa NF enviada antes desta versão), só uma linha discreta: "É uma nota fiscal?
     **Marcar como nota fiscal**". Nada de cartão, para não pesar na página de cada contrato.

   Marcar coloca o documento no fluxo, sem chamar a IA, aguardando a aprovação do Financeiro; em seguida o cartão pede
   a conta e o centro de custo (só a primeira escolha; depois, quem corrige a conta ou o centro é o Financeiro).
6. **Conclusão retida.** Quando todos assinam uma NF que ainda aguarda a aprovação do Financeiro, ela **não é
   concluída**: o documento continua pendente e o PDF não é selado. Nenhum e-mail é enviado: o Financeiro encontra a NF
   em **Notas fiscais**, no filtro **Aguardando o Financeiro**. Quando alguém do Financeiro aprova a conta, o documento
   é selado na hora. Se o Financeiro aprovar antes de todos assinarem, a
   NF é concluída normalmente quando o último assinar. A retenção vale em todos os caminhos que selam (conclusão,
   varredura automática, remoção de destinatário pelo admin, reselagem pelo admin). NF recusada não é retida, e as NFs
   de antes da Fase 6 (`LEGACY`) concluem como antes. Uma versão **substituída** (conta ou centro corrigido pelo Financeiro) e ainda não concluída nunca é selada. Se a selagem disparada pela aprovação se perder, a varredura automática a refaz
   (de 15 minutos a 6 horas depois da aprovação). A aprovação fica no log de auditoria do documento (também no PDF).
   Pela API: `revalle.finance.approve({ envelopeId })`, só para membros do Financeiro; repetir não faz nada.
7. No menu, **Notas fiscais** lista as NFs que ele enviou ou que chegaram para ele assinar (inclusive as versões
   substituídas).

**Descrição da nota (v.50).** Abaixo do centro de custo, cada nota (e cada boleto) tem o campo **Descrição (opcional)**:
quem envia explica do que se trata ("Do que se trata? Ex.: conserto do ar-condicionado do armazém"), porque às vezes o
fornecedor não descreve na nota. É texto livre, de uma ou mais linhas, até **500 caracteres** (o contador "123/500" fica
embaixo da caixa); a caixa quebra a linha sozinha e cresce um pouco com o texto. Não é obrigatória e não trava o
**Enviar**. Ela é gravada sozinha quando a pessoa para de digitar (e ao sair da caixa); ao clicar em **Enviar**, o
RevSign espera a última gravação antes de enviar. Espaços nas pontas são tirados e a caixa vazia apaga a descrição.

- Só muda no rascunho, por quem pode abrir o documento (a mesma regra da conta). Depois do envio, ninguém troca a
  descrição. Na nova versão criada pelo Financeiro (correção da conta ou do centro), ela vem copiada da versão anterior e
  aparece só para leitura no diálogo ("Descrição: …"). Duplicar o documento não copia a descrição (como a conta e o
  centro).
- Quem vê: o Financeiro e todos que abrem a página da NF ("Descrição de quem enviou", seção 9), o dono e o admin no
  cartão **Nota fiscal**/**Notas fiscais** da página do documento, a lista e a planilha (seção 5).
- Trocar o tipo do arquivo para "Outro documento" esconde o campo; trocar o arquivo do rascunho começa sem descrição.
- Pela API: `revalle.invoice.setDescription({ envelopeId, envelopeItemId, description })` (sessão; `description` vazia
  ou `null` apaga). Depois do envio: 400 "Depois do envio, a descrição da nota não muda."; mais de 500 caracteres: 400;
  arquivo que não é nota nem boleto: 404. O estado da nota (`revalle.invoice.get`) traz `description` em cada arquivo.

**Várias notas e boletos no mesmo envio (Fase 9).** Com duas ou mais notas, ou com um boleto ou um arquivo sem texto
junto da nota, o diálogo de envio mostra um bloco por arquivo, na ordem dos arquivos:

- **nota:** "Nota 2 de 3 · nf-b.pdf", com a sugestão, "Lido pela IA", **Sugerir de novo**, a conta e o centro de custo
  daquela nota, a **Descrição (opcional)** dela (v.50), e o botão **Não é nota fiscal** (o arquivo vira documento comum).
  Se a nota parece já ter sido enviada,
  o aviso dela tem a própria caixa "Sei disso e quero enviar mesmo assim". Se é a mesma de outra nota do envio: "Esta
  nota parece ser a mesma da nota 1 deste envio." (só aviso);
- **boleto:** "Boleto · boleto.pdf", com "Lido: Fornecedor · R$ 1.500,00 · vence 01/12/2026" e, em âmbar, os avisos da
  conferência com as notas (seção 10), e a **Descrição (opcional)** do boleto (v.50). Os avisos não impedem o envio;
- **sem texto (escaneado):** "Este arquivo é:" com **Nota fiscal**, **Boleto** e **Outro documento**;
- **documento comum** (contrato): uma linha "contrato.pdf · documento comum", com o mesmo seletor para corrigir o tipo.

**Enviar** só libera com a conta e o centro em todas as notas e com o tipo de todo arquivo sem texto respondido (a recusa
do servidor diz em qual falta: "Falta em: nf-c.pdf."). Trocar ou remover qualquer arquivo do rascunho apaga a escolha de
todas as notas, como antes (a sugestão de cada arquivo volta do cache, sem nova chamada). Com uma nota só (e um contrato
ao lado), o bloco continua o de sempre. Depois do envio, o cartão **Notas fiscais** da página do documento mostra a
conta, o centro e a situação no Financeiro de cada nota.

**NF enviada pela API ou por modelo:** o documento é criado, mas o envio é recusado (`INVOICE_ACCOUNT_REQUIRED`) até a
conta e o centro de custo serem escolhidos na tela. O documento fica como rascunho: abra-o no site, escolha a conta e o
centro e envie. Documento na versão antiga
(criado por um modelo antigo ou pela API v2-beta de documento) abre no editor antigo, que mostra o bloco **Nota fiscal · Conta contábil** no topo. Usar
modelo com "enviar" e envio em lote fazem o mesmo. Detalhes em `revalle/docs/deploy.md`, seção "Notas fiscais enviadas
pela API ou por modelo".

**PDF escaneado pela API:** o servidor não exige a resposta a "É nota fiscal?" (só a tela exige). Pela API, o PDF sem
texto é enviado como documento comum: fica fora da lista e da planilha. Se era NF, use **Marcar como
nota fiscal** na página do documento (item 5).

**NFs enviadas antes desta atualização** não têm classificação: não aparecem em **Notas fiscais** nem na planilha. Para
colocar uma delas no fluxo, use **Marcar como nota fiscal** (item 5).

### Nota fiscal só para e-mails da empresa (16/11/2026)

Desde 16/11/2026 um documento comum pode ir para qualquer e-mail (`verificacao.md`, "E-mail de fora da empresa"). A
**nota fiscal não**: todos os destinatários de uma NF precisam ter e-mail da empresa (`@revalle.com.br`,
`@revallenordeste.com.br` ou `@revallepe.com.br`). A regra vale em todos os caminhos:

- **Envio** (tela, API v1/v2, modelo, envio em lote e a nova versão do Financeiro): o servidor
  recusa com `400 INVOICE_EXTERNAL_RECIPIENT` e a mensagem "Nota fiscal só pode ser enviada para e-mails da empresa
  (@revalle.com.br, @revallenordeste.com.br ou @revallepe.com.br). Troque o e-mail de fulano@gmail.com." O documento
  continua rascunho. A recusa vem antes da conferência da conta e do centro de custo. Na nova versão do Financeiro, o
  motivo aparece no erro `FINANCE_NEW_VERSION_NOT_SENT`, e a versão fica parada em rascunho como em qualquer envio que
  falha.
- **Diálogo de envio** (e o bloco da NF no editor antigo): o bloco **Nota fiscal · Conta contábil** mostra a mesma
  mensagem em vermelho e o botão **Enviar** fica bloqueado até o e-mail ser trocado. Vale também quando a NF foi
  detectada no upload, quando a pessoa responde "Sim" a "Este documento é uma nota fiscal?" e na nova versão parada.
- **Rascunho**: pôr um e-mail de fora num rascunho de NF é aceito (o editor salva sozinho enquanto a pessoa digita); a
  recusa é no envio, e o editor já avisa abaixo do e-mail ("Nota fiscal só vai para e-mails da empresa").
- **NF já enviada**: acrescentar ou trocar destinatário por um e-mail de fora, ditar um próximo assinante de fora ou
  informar um e-mail de fora ao assinar é recusado com a mesma mensagem.
- **Marcar como nota fiscal** (documento já enviado): com algum destinatário de fora, é recusado com a mesma mensagem
  (aparece num aviso na página do documento) e o documento continua comum.
- A **sugestão da IA** não muda: ela olha o arquivo, não os destinatários.
- **Não é nota fiscal**: quem envia pode desmarcar a NF (como antes). Aí o documento segue como documento comum e pode
  ir para o e-mail de fora; a troca fica registrada (quem e quando), como toda marcação.

### Dados da nota lidos pela IA (Fase 8)

Junto com a conta, a IA copia do documento o **fornecedor** (razão social de quem emitiu), o **número da nota**, o
**valor total** e a **chave de acesso** (44 números). Eles servem para quem trabalha com as notas achar e conferir cada
uma sem abrir o PDF. **Podem estar errados**: a IA lê o documento como uma pessoa com pressa. Por isso a tela sempre diz
"Lido pela IA" e, na página da nota, "Lidos pela IA, confira no PDF".

- **Onde aparecem:** no bloco da nota, no diálogo de envio ("Lido pela IA: …"); na lista **Notas fiscais**, numa linha
  menor abaixo do título (com a legenda "Fornecedor, número e valor: lidos pela IA, confira no PDF." acima da tabela, que
  só aparece quando alguma nota da página tem esses dados: no celular não há como passar o mouse); na página da nota, no
  bloco **Informações** (Fornecedor, Número, Valor); e na planilha, nas colunas `fornecedor`, `numero_nf` e `valor`. Quem
  vê a lista ou a página vê os dados.
- **Onde não aparecem:** na tela de assinatura, na prova de quem assinou, no certificado do PDF selado e no
  `/verificar`. Eles não fazem parte do que é assinado.
- **Ninguém edita** esses dados. Para mudar, o jeito é pedir outra sugestão (**Sugerir de novo**), que lê a nota de novo.
- **Quando a IA não lê ou lê algo sem sentido,** o campo fica vazio e a sugestão de conta continua valendo. Isso vale
  para texto no lugar do valor, valor zero ou negativo (ou maior que R$ 21.474.836,47), chave de acesso que não passa na
  conferência do dígito, a palavra `null`, `N/A` ou `Não informado` escrita no lugar do dado (maiúsculas e minúsculas
  valem igual) e resposta sem os campos. Sem a IA ligada, ou com a sugestão falhando, os campos ficam vazios e
  tudo funciona como antes. O fornecedor é cortado em 200 caracteres e o número em 60; quebras de linha viram espaço.
- **Notas que já tinham sugestão antes da Fase 8** não têm esses dados. A sugestão guardada daquele arquivo deixa de ser
  reaproveitada, e a próxima vez que ele passar por uma sugestão (um documento novo com o mesmo arquivo, ou **Sugerir de
  novo**) a IA é chamada uma vez e os dados passam a existir. Nota já enviada não é lida de novo sozinha.
- A **nova versão** de uma nota (correção da conta ou do centro pelo Financeiro) leva os
  mesmos dados. **Trocar o arquivo** do rascunho, ou marcar **Não é nota fiscal**, apaga os dados.
- A **chave de acesso** lida fica guardada junto da sugestão e entra no alerta de nota duplicada (próxima seção). O
  **fornecedor** sai com os números de CPF escondidos (`***.***.***-**`): o nome de um MEI costuma terminar no CPF do
  dono, e uma nota escaneada chega à IA sem máscara.

### Alerta de nota duplicada (Fase 8)

O RevSign avisa quando uma nota **parece já ter sido enviada**, para ninguém pagar a mesma nota duas vezes. O aviso é um
alerta: **ninguém é impedido**. Quem decide é a pessoa (e, depois do envio, o Financeiro).

**Quando uma nota é "possível duplicada".** Quando **outra nota** tem **uma chave de acesso em comum** ou **o mesmo
arquivo**, e essa outra nota:

- já foi enviada (pendente ou concluída);
- não foi recusada, cancelada nem excluída;
- não é uma versão substituída (a troca de conta e a correção do centro criam uma nova versão: a nova nunca acusa a
  anterior, mas continua acusando uma terceira nota).

A própria nota também precisa estar "viva" para mostrar o alerta: uma nota substituída, recusada, cancelada ou excluída
não mostra. Rascunho de outra pessoa não conta.

**De onde vêm as chaves.** Só a chave **própria** da nota conta. O RevSign olha cada página dos arquivos detectados como
nota fiscal e para na **primeira** chave de acesso estruturalmente válida (44 números, com UF, mês, CNPJ e dígito
verificador certos, de **qualquer** modelo): se ela for dos modelos 55 NF-e, 57 CT-e, 65 NFC-e ou 67 CT-e OS, é guardada, sem
repetir. Um DANFE ou um DACTE imprime a chave dele no cabeçalho e a repete em cada página; as que vêm depois são de notas
citadas. Parar em qualquer modelo evita que um DAMDFE (modelo 58) adote a chave que cita, e a **página de NFS-e sem DANFE
não fornece chave** (a NFS-e não tem chave de 44 números, então a que aparece nela é de uma nota citada). A chave que a IA
leu só é somada quando o **texto dos arquivos não trouxe nenhuma chave** (em geral o PDF escaneado): num PDF com texto e
com a chave própria, uma citação devolvida pela IA não entra. A IA é instruída a copiar a chave **desta nota**, não as de notas citadas. Só a nota nova (ou
que teve o arquivo trocado) guarda chaves, e trocar o arquivo refaz a lista; **as notas que já existiam são achadas pelo
mesmo arquivo**, não pela chave. Uma nova versão leva as chaves da anterior.

**O que o alerta não pega.**
- Uma NFS-e (nota de serviço) com **arquivo diferente** não é achada: ela não tem chave de 44 números, e o número lido
  pela IA não é confiável o bastante para acusar.
- Uma nota **sem chave** (por exemplo, uma NFS-e) com **arquivo diferente** continua não sendo achada. Desde a Fase 9 o
  arquivo comparado é o **da nota**, não o conjunto do envio: a mesma NFS-e reenviada com um anexo a mais **é** achada.
- Uma nota que **cita** a chave de outra (uma devolução que traz a chave da nota original, um CT-e que lista as NF-e
  transportadas) normalmente **não acusa a original, nem é acusada por ela**: a chave citada não entra. O limite está nos
  layouts fora do comum: um que imprime uma chave citada **antes** da própria pode tanto **não achar** uma duplicada quanto
  **acusar por engano**, e uma página de continuação **sem chave própria** pode trazer a citada. (O mesmo arquivo ainda
  acusa.)
- Quando o texto não trouxe chave nenhuma (um escaneado, ou uma NFS-e com texto) e a IA devolve a chave de uma nota
  **citada** em vez de deixar vazio, ela entra e pode acusar por engano. O prompt pede só a chave desta nota, mas a IA pode
  errar.

**Onde aparece, e para quem.**

| Onde | Quem vê | O que mostra |
|---|---|---|
| Diálogo de envio, no bloco da nota | Quem está enviando | Alerta âmbar "Esta nota parece já ter sido enviada", uma linha por nota ("Enviada em 05/11/2026 10:00 por Maria · Pendente"; até 5, da mais antiga para a mais nova) e a caixa **Sei disso e quero enviar mesmo assim**. O botão **Enviar** só libera depois de marcar. **Sem título e sem link**, porque a pessoa pode não ter acesso à outra nota. |
| Cartão "Conta contábil" do documento já enviado | O dono e o admin | O mesmo aviso, sem a caixa e sem link |
| Lista **Notas fiscais** | Só Financeiro, Contabilidade e admin | O selo **Possível duplicada** abaixo do título. O colaborador comum não recebe a marca (a consulta nem roda para ele) |
| Página da nota | Financeiro, Contabilidade e admin | O alerta com o **título**, a data, o remetente, a situação e o **link** de cada outra nota. O dono vê o alerta **sem título e sem link**. Quem só assina não vê |
| Planilha | Quem exporta | Colunas `chave_acesso` e `possivel_duplicada` (`sim` ou vazio; o `sim` só para Financeiro, Contabilidade e admin) |

- Se a chave da IA chegar **com o diálogo de envio aberto** (nota escaneada), o alerta aparece na hora e o botão
  **Enviar** volta a ficar travado até a confirmação.
- No **editor antigo** (documento criado pela API v1 ou por modelo antigo) o alerta aparece, mas **sem a caixa de
  confirmação**: o botão de enviar daquele editor não espera pelo bloco, então a caixa não destravaria nada.
- O alerta **some** quando a outra nota é recusada, cancelada, excluída ou substituída.
- **Pela API o envio não é bloqueado**: a confirmação existe só na tela. Aprovar continua possível; o
  Financeiro e a Contabilidade decidem olhando o alerta.
- Os dados do alerta (chaves, nomes e datas) **não vão para o log**.

**Por nota (Fase 9).** Num envio com várias notas, o alerta é de cada nota: compara as chaves e o arquivo **daquela
nota** com as notas de outros envios. O diálogo, o cartão, a página da NF (na seção da nota), a lista e a planilha
(`possivel_duplicada`) marcam só a nota repetida. **A mesma nota duas vezes no mesmo envio** (mesmo arquivo ou chave em
comum) mostra no diálogo "Esta nota parece ser a mesma da nota 1 deste envio." Não trava o envio e não conta como
duplicada de outro envio.

### A conta e o centro de custo no PDF final

O texto da conta e do centro no PDF final da nota é **opcional** e sai **onde o remetente colocar o bloco**. No PDF final
(depois que todos assinam e o Financeiro aprova), a selagem escreve, **em azul**, dentro do bloco:

```
Conta: 342401 - Manutenção Predial
CC: 201 - Armazém
```

**O bloco "Conta e centro de custo".** No editor, no passo **Adicionar campos**, há o botão **Conta e centro de custo**
abaixo de **Assinatura**. Arraste-o para a página da nota: o bloco aparece com o texto de exemplo ("Conta: (conta
aprovada)" e "CC: (centro de custo)"). Dá para mover, redimensionar (o tamanho mínimo é 6% da altura da página) e tirar.

- **Um bloco por arquivo.** Arrastar de novo no mesmo arquivo move o bloco que já existe (mantém o tamanho); trocar de
  arquivo mostra o bloco daquele arquivo. O bloco não é campo de assinatura: não tem destinatário, não conta em "cada
  signatário precisa de assinatura em cada documento" e nunca trava o envio. Só se edita enquanto o documento é
  rascunho, por quem pode editar os campos. Trocar o arquivo do rascunho apaga o bloco dele.
- **Também em modelo.** O bloco pode ser posto num modelo e vai para o documento criado a partir dele. Ele também é
  copiado ao duplicar o documento e na nova versão (troca de conta, correção do centro, "Enviar de novo").
- **Sem bloco, sem texto.** Só sai texto em arquivo que é **nota fiscal**, e só com conta aprovada ou centro escolhido:
  a nota sem centro sai só com a linha da conta; a sem conta aprovada (de antes da Fase 6, ou marcada como nota depois do
  envio) sai só com a do centro; sem nenhum dos dois, nada. Bloco em contrato, boleto ou outro arquivo, e em nota
  recusada, não imprime nada.
- **Várias notas (Fase 9):** cada arquivo de nota recebe o texto com a conta aprovada **dessa nota** e o centro dela, no
  bloco dela. Nota sem bloco fica sem texto.
- **O texto:** formato e azul de sempre, alinhado ao canto de cima, à esquerda. **Encolhe** (da fonte 10 até 6 pt) para
  caber e, se ainda não couber, **quebra** a linha, por palavra (uma palavra maior que o bloco quebra por letra).
  **Nunca é cortado**: no pé da página, o texto sobe para não sair. A conta é a que o Financeiro aprovou, com o nome da
  hora da aprovação (se a lista for reimportada com outro nome, o PDF continua com o nome aprovado); sem nome, só o
  código. O centro vem da lista fixa de centros.
- **Nunca no certificado.** O texto só entra nas páginas do arquivo da nota, nunca nas páginas do certificado. Vale em
  página com rotação e nos documentos das duas versões do editor. Se o bloco ficou numa página que não existe mais, a
  nota é selada sem o texto, e o log do servidor diz qual envio e `AnnotationPageMissing`.
- **Só no PDF final.** O arquivo original e a prévia da assinatura e da espera pelo Financeiro não mudam, e o SHA-256 do
  original continua o mesmo: o texto entra só na selagem. O certificado e o `/verificar` seguem como estavam.
- **No diálogo de envio**, cada nota mostra uma linha:
  - "No PDF: conta e centro na página 2." (há bloco naquele arquivo);
  - "No PDF: sem conta e centro (opcional — coloque o bloco no passo Adicionar campos)." (não há);
  - em âmbar, para bloco num arquivo que não é nota: "O bloco de conta e centro em contrato.pdf não será impresso: só
    sai em nota fiscal." O aviso não trava o **Enviar**.
- **Envios de antes da atualização** (já enviados quando o bloco passou a existir, as novas versões deles e os que
  estavam em rascunho de nova versão) mantêm o texto **automático** de antes, logo acima do carimbo da primeira
  assinatura **de cada nota**: a primeira de cada arquivo de nota, por página, de cima para baixo, da esquerda para a
  direita (não é a ordem dos destinatários); sem espaço acima, vai logo abaixo do campo e, se também não houver, acima
  encostado na margem de 18 pt; nota sem campo de assinatura leva o texto no alto da primeira página. Nesses envios o
  diálogo diz "No PDF: conta e centro acima da assinatura (envio de antes da atualização)." e o botão do bloco não
  aparece. Um envio de antes da atualização marcado como NF depois também fica no modo automático. Um documento
  duplicado pelo usuário **não** herda o modo automático (só o bloco, se houver).
- **Sem o editor novo, sem texto.** No editor antigo (documentos V1) não há o bloco, e na API o bloco não é posto: o
  envio sai sem o texto.
- **Nova versão** (troca de conta, correção do centro): sai do PDF original, então o texto antigo nunca fica por baixo; a
  versão anterior, já concluída, continua como foi selada. **Reselagem pelo admin** também parte do PDF original e
  escreve o mesmo texto, sem duplicar.
- **Se o texto não puder ser escrito** (por exemplo, a fonte não carregou), a nota é selada normalmente, sem ele, e o
  motivo vai para o log do servidor (`revalle invoice annotation`), sem dados da nota. Nesse caso, resselar o documento
  depois que o problema passar escreve o texto.

### Caixa de texto (v.50)

Além do bloco de conta e centro, quem envia pode pôr **caixas de texto** com o que quiser escrever (até 96 letras por
caixa, várias por arquivo), com o botão **Texto** logo abaixo de **Conta e centro de custo**. Diferente do bloco, a
caixa vale em **qualquer documento** (nota, boleto, contrato), o texto sai em **preto** e quem assina já o vê na tela de
assinatura. Tudo sobre ela está em `caixa-de-texto.md`.

## 5. Página "Notas fiscais" e planilha

No menu do site, **Notas fiscais**. Cada pessoa vê as NFs já enviadas em que está envolvida: as que enviou e as que
chegaram para ela assinar. O **administrador** vê todas. Quem é do **Financeiro** ou da **Contabilidade** vê as das
unidades que acompanha (v.26/v.27; veja `unidades-e-acesso.md`). Desde a v.50 vale a **revenda de cada nota** (seção 10,
"Notas de várias revendas no mesmo envio").

Desde a Fase 6 também aparecem:

- o **rascunho de uma nova versão** (de uma correção da conta ou do centro, aprovada ou aguardando
  aprovação, com o envio que ainda não saiu), para o Financeiro, a Contabilidade (só para ver) e quem enviou. A coluna de envio diz
  "não enviada". Outros rascunhos continuam fora: o rascunho comum de outra pessoa não aparece nem abre pelo endereço,
  para o Financeiro e para a Contabilidade. Esse rascunho também está na fila **Aguardando o Financeiro** e no contador do
  Financeiro (veja abaixo): o link antigo já está bloqueado e não há e-mail de
  aviso, então a nota só sai dali quando alguém usa **Enviar de novo**;
- a **versão substituída** (o Financeiro corrigiu a conta ou o centro), para quem enviou, quem
  assina, o Financeiro e a Contabilidade, mesmo que o documento tenha sumido das listas comuns do RevSign.

**NF com assinatura não é excluída** (v.69): o caminho é **Cancelar nota**, com o Financeiro. O que segue vale para a NF
excluída sem assinatura, ou antes da v.69.

**NF excluída pelo remetente:** some para quem enviou e para quem assinou, mas o administrador continua vendo (a
contabilidade pode já ter lançado a nota). Na tela ela aparece com a marca **excluído pelo remetente**; na planilha, a
coluna `status` diz `excluído pelo remetente`.

A lista vem da mais recente para a mais antiga pela **data de envio**.

**Várias notas no mesmo envio (Fase 9).** A lista tem **uma linha por nota**: um envio com 3 notas aparece 3 vezes, com a
conta, o centro, a situação no Financeiro de cada nota, e uma linha menor "Nota 2 de 3 · nf-b.pdf". O
título abre a página da NF já na seção daquela nota. Dentro do envio, as notas seguem a ordem dos arquivos. O filtro de
conta e as filas valem por nota (uma nota já aprovada sai de **Aguardando o Financeiro** mesmo que as outras ainda
esperem). Os **contadores do menu contam notas**. Na lista de **Documentos**, um envio com várias notas mostra só a
etiqueta "3 notas fiscais". Envios de uma nota ficam exatamente como antes.

**Descrição (v.50).** Quando quem enviou escreveu a descrição da nota, o cartão da lista mostra uma linha pequena com ela,
logo abaixo do título, cortada numa linha (o texto inteiro aparece ao passar o mouse). Sem descrição, nada muda.

Colunas: título, remetente, data de envio, status, conta (número · nome; um traço quando a NF não tem conta, como a de
antes da Fase 6), **Centro de custo** ("101 – Puxada"; um traço quando a NF ainda não tem centro), "Sugestão aceita?"
(Sim, Não ou "sem sugestão", quando não havia sugestão na hora da escolha), **Situação no Financeiro** (Aguardando
aprovação, Aprovada, Substituída, **Cancelada pelo Financeiro** ou "Antiga, sem aprovação", para NF de antes da Fase 6)
e **Versão** (v1, v2…). Desde a v.50, cada linha mostra também a **Revenda** da nota (Juazeiro, Bonfim…: a unidade
achada pelo CNPJ na nota ou, sem ela, a do time por onde o envio saiu; nada na nota de fora das unidades). Desde a v.41
não há mais a coluna da Contabilidade: ela só consulta. Uma nota cancelada mostra,
no cartão, "Cancelada pelo Financeiro" (o motivo aparece ao passar o mouse) e, se já tinha sido aprovada, um discreto
"· já aprovada".

O título abre o documento: quem enviou vai para a página do documento; o admin, para o painel do admin; quem é do
Financeiro, a Contabilidade e quem assina, para a **página da NF** (seção 9).

Filtros: **busca**, período de envio (dias no horário de Brasília), status, **Situação no Financeiro** (inclui
**Canceladas**), número da conta (uma caixa pequena, ao lado dos filtros) e **Revenda** (v.50). A página abre na fila de
cada perfil:

- **Revenda (v.50).** Escolha uma ou várias unidades; vale a revenda de cada nota. As opções: o **administrador** vê
  todas as unidades; quem é do **Financeiro** ou da **Contabilidade**, só as que acompanha; os demais não veem o filtro.
  O servidor confere: uma unidade que a pessoa não acompanha é ignorada (o filtro só restringe, nunca mostra mais). O
  endereço guarda a escolha (`?revenda=<id>,<id>`), **Limpar** zera e a planilha respeita o filtro.

- **Busca (v.41).** O campo no alto procura por **fornecedor**, **número da nota**, **remetente**, **descrição de quem
  enviou** (v.50) ou **CNPJ** (de 2 a 100
  caracteres; sem acento e sem diferença entre maiúscula e minúscula). Digitar uma chave de acesso ou um número de nota com 6
  dígitos ou mais, mesmo com pontos, traços e barras, também acha a nota. A lista atualiza sozinha pouco depois de parar de
  digitar, o endereço guarda a busca (`?busca=…`) e **Limpar** zera a busca e os filtros. A planilha respeita a busca. Na
  página da nota, o link **Ver notas deste fornecedor** abre a lista já buscando por ele.

- quem é do **Financeiro** abre em **Aguardando o Financeiro** (NFs esperando a aprovação e novas versões que ficaram
  sem enviar). O filtro **Aguardando aprovação**, da **Situação no Financeiro**, traz só as
  que esperam a aprovação;
- as outras pessoas, inclusive a **Contabilidade**, abrem sem filtro: ela só consulta e não tem fila nem contador.

Escolha **Todas** no filtro para ver o resto. O endereço `/notas-fiscais?financeiro=pendentes` abre direto na fila do
Financeiro; `?financeiro=canceladas` mostra as canceladas. O parâmetro antigo `contabilidade` foi desligado: se vier num
link velho, é ignorado. **Aguardando o Financeiro** não inclui NF excluída pelo remetente, nem cancelada, nem para o
administrador que é do Financeiro. Se a data
inicial for depois da final, a tela avisa "A data inicial é depois da data final." e nada é listado nem exportado.

**Contador no menu.** Quem é do Financeiro vê um número ao lado de **Notas fiscais**, no menu do computador e no do
celular: quantas notas esperam a aprovação, o mesmo número que a página mostra ao abrir na fila. Ele atualiza a cada
minuto e some quando não há nada esperando. Quem não é do Financeiro (a Contabilidade inclusive) não vê contador. Não
há e-mail de aviso.

**Exportar planilha** baixa `notas-fiscais-AAAA-MM-DD.csv` (data de hoje em Brasília) com os **mesmos filtros** da tela.
O arquivo abre direto no Excel (separador `;`, UTF-8 com BOM). Colunas:

| Coluna | O que é |
|---|---|
| `id` | Identificador do documento no RevSign |
| `titulo` | Título do documento |
| `remetente` | Nome de quem enviou (ou o e-mail, se não tiver nome) |
| `enviado_em` | Data e hora do envio (Brasília, `dd/mm/aaaa hh:mm`) |
| `concluido_em` | Data e hora em que todos assinaram (vazio se ainda não concluiu) |
| `status` | Pendente, Concluído, Recusado, Cancelado (também a nota cancelada pelo Financeiro), ou `excluído pelo remetente` (só na planilha do admin) |
| `conta` | Número da conta; vazio quando a NF não tem conta (NF de antes da Fase 6) |
| `nome_conta` | Nome da conta (vazio quando a NF não tem conta) |
| `tipo` | `pagar`, `receber` ou vazio |
| `sugestao_ia` | Número da conta que a IA sugeriu (vazio se não houve sugestão) |
| `confianca` | Confiança da IA: `alta`, `media` ou `baixa` (vazio sem sugestão) |
| `aceitou_sugestao` | `sim`, `não`, ou vazio quando não havia sugestão |
| `link` | Endereço do documento no RevSign para quem exportou (dono: página do documento; admin: painel do admin; Financeiro, Contabilidade e quem assina: página da NF) |
| `financeiro` | Situação no Financeiro, como na tela (ex.: `Aguardando aprovação`, `Aprovada`, `Substituída`, `Cancelada pelo Financeiro`) |
| `aprovado_por` | Quem do Financeiro aprovou (ou definiu) a conta; vazio se ainda não foi aprovada |
| `centro_custo` | Código do centro de custo (101, 201…); vazio quando a NF ainda não tem centro |
| `nome_centro_custo` | Nome do centro de custo (Puxada, Armazém…); vazio quando a NF ainda não tem centro |
| `fornecedor` | Fornecedor lido da nota pela IA (pode estar errado); vazio quando a IA não leu |
| `numero_nf` | Número da nota lido pela IA; vazio quando a IA não leu |
| `valor` | Valor total lido pela IA, com vírgula nos centavos e sem símbolo nem ponto (`1234,56`); vazio quando a IA não leu |
| `chave_acesso` | Chaves de acesso guardadas da nota (a própria de cada página do arquivo e, no escaneado, a que a IA leu), escritas **como no DANFE, em grupos de 4 números separados por espaço** (`2924 1012 …`): 44 números seguidos o Excel lê como número (`2,92E+43`) e perde o final. Várias chaves ficam separadas por ` / `; vazio quando não há |
| `possivel_duplicada` | `sim` quando outra nota viva tem uma chave em comum ou o mesmo arquivo; vazio nos demais. Só vem preenchida na planilha do Financeiro, da Contabilidade e do admin |
| `conferencia` | A marca da conferência da nota (v.29, seção 11), como na tela; vazio sem conferência pronta |
| `cancelada_em` | Data e hora em que o Financeiro cancelou a nota (Brasília); vazio nas outras (v.41) |
| `cancelada_por` | Quem do Financeiro cancelou; vazio nas outras (v.41) |
| `motivo_cancelamento` | O motivo escrito no cancelamento; vazio nas outras (v.41) |
| `revenda` | A revenda da nota (v.50): o nome da unidade achada pelo CNPJ na nota ou, sem ela, a do time por onde o envio saiu; vazio na nota de fora das unidades (espaço pessoal antigo) |
| `descricao` | A descrição que quem enviou escreveu sobre a nota (v.50), numa linha só: as quebras de linha viram ` / `; vazio sem descrição |

As colunas `financeiro` e `aprovado_por` (Fase 6), as do centro de custo (Fase 7), as três lidas pela IA, `chave_acesso`
e `possivel_duplicada` (Fase 8), `conferencia` (v.29), as três do cancelamento (v.41) e, por último, `revenda` e
`descricao` (v.50) ficam **no fim**, nesta ordem. **Desde a
v.41 a planilha não tem mais `validacao_contabilidade` nem `validado_por`**, porque a Contabilidade não valida mais: quem
lê as colunas pelo nome não perde nada, quem lê pela posição precisa conferir as colunas depois de `aprovado_por`.
A planilha tem 28 colunas.

**Uma linha por nota (Fase 9).** O cabeçalho não muda. Num envio com várias notas, cada nota tem a sua linha, com `id` e
`link` do envio, e o `titulo` ganha a posição: `Compra de peças · nota 2 de 3`. Com uma nota, o título é o de sempre. O
limite de 10.000 conta linhas de nota. Boletos e outros arquivos não têm linha.

**Para a contabilidade: não lance as linhas com `financeiro` = `Substituída`.** Elas são versões que o Financeiro
substituiu ao corrigir a conta ou o centro de custo (a mesma nota aparece de novo na linha da nova versão, com a conta
ou o centro certo). Uma versão substituída pode aparecer como `Concluído` quando a correção foi feita depois da
conclusão; mesmo assim, vale a linha da nova versão. **Também não lance as linhas `Cancelada pelo Financeiro`**: a nota
foi cancelada (veja `cancelada_em` e `motivo_cancelamento`), mesmo que já tivesse sido aprovada.

**Nova versão recusada.** Se alguém que assina recusa a nova versão, não há uma terceira: a versão anterior continua
substituída e o link dela, bloqueado. Quem enviou sobe a NF de novo, como um documento novo (escolhe a conta e o centro
de novo). A contabilidade não lança a versão recusada nem a substituída: só a nota que concluir.

Limite: **10.000 linhas** por planilha. Acima disso, a tela avisa "Filtre por período para exportar menos de 10.000
notas." e a planilha não é gerada. Textos que começam com `=`, `+`, `-` ou `@` ganham um `'` na frente, para o Excel não
tratar como fórmula. Isso vale para **todas** as colunas de texto (título, remetente, fornecedor, número da nota…), porque
agora há texto lido de um documento qualquer na planilha.

## 6. Limites

- Só documento detectado (ou confirmado pelo remetente) como NF vai para a IA. Num documento com vários arquivos, só os
  arquivos que são NF vão (e, desde a Fase 9, os boletos que vêm com elas); um contrato junto fica de fora.
- Até 20.000 caracteres de texto por arquivo; PDF escaneado vai cortado nas 5 primeiras páginas (como imagem).
- A IA tem 20 segundos para responder. Se demorar, errar o formato ou sugerir uma conta que não existe (ou está
  inativa), fica "sem sugestão" e o remetente escolhe na lista. Nada trava. Um dado da nota (fornecedor, número, valor
  ou chave) em formato errado só fica vazio: não custa a sugestão da conta.
- Fase 9: a IA lê **cada arquivo** de nota ou de boleto numa chamada só dele (o texto daquele arquivo, ou o PDF dele se
  for escaneado). Limites:
  - **6 chamadas por arquivo** (a automática + 5 "Sugerir de novo" ou "Sim"/"Não");
  - **120 por usuário por hora** e **1.440 por usuário em 24 horas** (o mesmo teto diário de antes, 60 × 24);
  - **20 arquivos por envio** (notas e boletos, pela ordem dos arquivos); os seguintes ficam "sem sugestão" e o remetente
    escolhe a conta na lista.

  Os dois limites por usuário mudam pela variável `NEXT_PRIVATE_REVALLE_RATE_LIMITS`, com as ações
  `revalle.invoice-suggest` (por hora) e `revalle.invoice-suggest-daily` (24 h), no mesmo formato dos outros limites
  (`verificacao.md`). O mesmo arquivo em outro envio não chama a IA de novo (a leitura é guardada por arquivo).
- Até **10 arquivos por envio** (o plano do Documenso deixava 5). Um limite maior posto pelo admin continua valendo.

## 7. Privacidade

- A política de privacidade (`/privacidade`, versão 1, de 16/11/2026) diz: "As notas fiscais enviadas para assinatura,
  e os boletos que vierem junto com elas, são analisados por um serviço de inteligência artificial (Google Gemini) para
  sugerir a conta contábil, ler da nota o fornecedor, o número, o valor e a chave de acesso, e ler do boleto o
  beneficiário, o CNPJ, o valor, o vencimento e a linha digitável."
- E também: "Vai para essa análise apenas o conteúdo da nota fiscal e do boleto que veio com ela (um boleto enviado sem
  nota não é analisado). No texto da nota, números de CPF são mascarados antes do envio; uma nota digitalizada (imagem)
  é enviada como está. Nunca enviamos a data de nascimento nem os dados da verificação de quem assina."
- Na prática: no texto (da nota e do boleto), `123.456.789-09`, `123456789-09` e 11 dígitos logo depois de "CPF",
  "CPF nº" ou "CPF/CNPJ" viram `***.***.***-**`; CNPJ (14 dígitos), a chave de acesso (44) e a linha digitável ficam. Um
  arquivo escaneado (foto ou digitalização) vai como imagem, e o CPF que estiver nele vai junto: não há texto para
  mascarar. Contrato e outros arquivos não vão para a IA.
- O log do servidor registra só o modelo, os tokens, a duração, o resultado, o tipo da leitura (`kind`: nota ou boleto)
  e, quando o Google recusa, o código HTTP (ex.: 429 = cota, 403 = chave, 404 = modelo retirado); nunca o texto da NF ou
  do boleto nem a resposta do Google. Os dados lidos (fornecedor, número, valor, chave, beneficiário, CNPJ, vencimento,
  linha digitável) também não vão para o log.
- A frase de antes ("…apenas para sugerir a conta contábil") ficou curta quando a IA passou a ler também o fornecedor, o
  número, o valor e a chave. O texto foi corrigido (05/11/2026) e ganhou os boletos na Fase 9 (16/11/2026); a **versão
  do termo continua a mesma** (`1`): quem já aceitou não precisa aceitar de novo. O jurídico ainda precisa validar a
  página.
- **Cache das sugestões:** a tabela `RevalleInvoiceSuggestionCache` guarda, por SHA-256 do arquivo, a conta sugerida,
  a confiança, o modelo, o motivo escrito pela IA (que pode citar o nome do fornecedor ou do tomador) e, desde a Fase 8,
  o fornecedor (com o CPF escondido), o número, o valor e a chave de acesso lidos da nota. Não tem prazo
  e não é apagada quando o documento é excluído. Para limpar (as NFs seguintes voltam a chamar a IA):
  `delete from "RevalleInvoiceSuggestionCache";` no banco.
- **Cache dos boletos (Fase 9):** a tabela `RevalleBoletoCache` guarda, por SHA-256 do arquivo, o que a IA leu do boleto
  (beneficiário, CNPJ, valor, vencimento e linha digitável) e o modelo. Mesmas regras: sem prazo, não é apagada com o
  documento; para limpar, `delete from "RevalleBoletoCache";`.
- A chave fica só no servidor (EasyPanel).

## 8. Problemas comuns

- **"Sem sugestão" sempre:** confira na tela de admin se aparece "Gemini configurado". Se aparecer "sem chave", defina
  `GEMINI_API_KEY`. Se a lista de contas estiver vazia, não há o que sugerir.
- **A NF não foi reconhecida:** o RevSign procura sinais de NF no texto (DANFE, chave de acesso, NFS-e etc.). PDF
  escaneado sem texto gera a pergunta "Este documento é uma nota fiscal?"; num documento escaneado comum, basta
  responder "Não" para enviar. Um documento comum com texto nunca é bloqueado.
- **A contabilidade não recebeu o PDF por e-mail:** o RevSign não manda esse e-mail. A nota está em **Notas fiscais**
  (e na planilha) assim que é enviada; confira se a situação é **Concluída** (todos assinaram e o Financeiro aprovou).

## 9. Financeiro (Fase 6)

Toda nota fiscal passa pelo **Financeiro** antes de ser concluída: alguém do Financeiro **confere** a conta e o centro de custo, **corrige** um deles (ou os dois), com o motivo, e **aprova** para encerrar a nota. NFs concluídas antes da Fase 6 ficam como estão.

### Quem é do Financeiro

O administrador marca em **Admin → Pessoas** (v.27; antes, Admin → Perfis e, na Fase 6, Admin → Financeiro; os
endereços antigos levam para lá): busque a pessoa pelo nome ou e-mail, abra **Editar**, ligue **Financeiro** e marque
as unidades em **Notas fiscais que acompanha** (vale ao salvar; desligar tira o acesso na hora). Não há e-mail para o Financeiro: as notas aguardando aprovação ficam em **Notas fiscais**, no filtro
**Aguardando o Financeiro**, e o menu mostra o contador delas (seção 5). Se não houver ninguém marcado e houver NF
esperando, a tela do admin mostra um alerta.

### O que o Financeiro vê

- Em **Notas fiscais**, as NFs **das unidades que a pessoa acompanha**, marcadas em Admin → Pessoas ou pela própria
  pessoa na tela "Suas unidades" (v.26/v.27; veja `unidades-e-acesso.md`), começando pelo filtro **Aguardando o
  Financeiro**.
- Nos documentos comuns dos times, o Financeiro é como qualquer Membro: vê só o que enviou ou recebeu para assinar.
- Clicando no título, a **página da NF**: no alto, o título (numa linha só; o nome inteiro aparece ao
  passar o mouse), a situação, a versão e "Enviada por {nome} em {data}"; o PDF (com o botão **Baixar PDF**, que baixa o
  arquivo, ou **Baixar**, com a lista dos arquivos, quando o envio tem mais de um; depois de concluída, com `_signed` no
  nome), quem assina e a situação de cada um, as versões (link
  para a anterior e a nova, quando houver) e o cartão **Financeiro**, com:
  - a conta atual e a situação;
  - o centro de custo (quem corrige é o Financeiro, em **Corrigir conta ou centro**);
  - quem escolheu a conta e quando;
  - a sugestão da IA (com a confiança e o motivo);
  - quem aprovou, quando já foi aprovada.
- **Descrição de quem enviou (v.50).** Quando quem enviou escreveu a descrição, ela aparece no cartão de cada nota, logo
  abaixo do centro de custo (com as quebras de linha que a pessoa digitou), e no cartão **Boletos do envio**, em cada
  boleto descrito. Quem abre a página da NF vê.
- Quem não é do Financeiro nem da Contabilidade também abre a página da NF em que está envolvido (enviou ou assina),
  sem o cartão, e vê a conta e o centro de custo. Quem não é de nenhum dos dois perfis e não está na NF recebe "Nota
  fiscal não encontrada".

### Contabilidade (Fase 7; só consulta desde a v.41)

Terceiro perfil, ao lado do Financeiro. Todo mundo é **colaborador** (envia e assina); **Financeiro** e
**Contabilidade** são colaborador mais as funções próprias. O administrador liga **Contabilidade** no mesmo lugar, **Admin
→ Pessoas → Editar**, com um interruptor por perfil. A mesma pessoa pode ter os dois, e cada interruptor vale ao salvar.

**Desde a v.41 a Contabilidade saiu do fluxo da nota.** Quem confere a conta e o centro de custo, corrige um deles e
aprova é o Financeiro. A Contabilidade **só consulta**: lista **Notas fiscais**, página da nota, PDF e planilha, das
unidades que acompanha, como antes. Desligada, perde tudo na hora (a página da NF volta a dar "Nota fiscal não
encontrada"). Ela não vê o rascunho comum de outra pessoa.

- Não há mais **Validar centro de custo**, **Corrigir centro de custo** nem **Definir centro de custo** para a
  Contabilidade, nem o cartão **Contabilidade**, a fila **Aguardando a Contabilidade**, o contador no menu ou o aviso no
  admin de "ninguém na Contabilidade". A pessoa continua com o perfil, só que sem botões.
- Todas as ações da nota (`finance.approve`, `finance.correct`, `finance.cancel`, `finance.resendVersion`,
  `invoice.recheck`, `invoice.markReceita`) respondem **403** à Contabilidade. O administrador age como Financeiro só se
  também estiver marcado como Financeiro.
- Ela continua enviando e assinando como qualquer colaborador.
- Notas antigas que já tinham o centro "validado" seguem iguais: a validação antiga fica no histórico do documento
  ("Centro de custo validado: …"), mas não aparece mais na lista nem na planilha.

**Quem mudou o quê na nova versão:**

| Quem mudou | Conta | Situação no Financeiro | Centro |
|---|---|---|---|
| Financeiro corrigiu a conta, o centro ou os dois (uma nota no envio) | a nova, se mudou | aprovada por quem corrigiu | o novo, se mudou |
| Envio com 2+ notas (conta ou centro de uma nota) | a nova só na nota que mudou | **todas as notas aguardam o Financeiro** | o novo só na nota corrigida |

Dois do Financeiro agindo ao mesmo tempo: um vence, nunca há duas novas versões, e o outro recebe "A situação desta nota
mudou. Atualize a página e tente de novo." (ou "Esta versão da nota fiscal já foi substituída", se a nova versão já
saiu).

- Pela API: `revalle.accounting.me` devolve `{ isMember }`; `revalle.accounting.adminSetMember({ userId, isMember })` é só
  do administrador (sem sessão **401**, usuário comum **403**). `revalle.finance.adminListUsers` devolve, por pessoa,
  `isFinanceMember` e `isAccountingMember`. `revalle.invoice.pendingCounts` (sessão) devolve `{ finance }`: o número da fila
  do Financeiro, ou `null` para quem não é do Financeiro; é o que o contador do menu lê.

**Botão View.** Depois que a pessoa assina, o botão **View** das listas deixa de ficar inativo (a nota fiscal pode esperar
dias o Financeiro). Em **Documentos**, quem enviou (ou o Gerente do time) abre a página do documento; quem só recebeu
abre a página de conclusão. Na **Caixa de entrada**, abre sempre a página de conclusão. Enquanto o documento não
conclui, essa página tem o botão **Ver documento**, que abre o PDF de cada arquivo em nova aba (com o link do próprio
destinatário). Numa versão substituída, o PDF não abre e a página mostra o aviso da nova versão. Quem é só copiado (CC)
continua sem o botão até o documento concluir.

### Aprovar

Botão **Aprovar conta** (pede confirmação). O Financeiro confere a conta **e o centro de custo** antes: o cartão diz "O
Financeiro confere a conta e o centro de custo da nota antes de aprovar." Aprovar **encerra** a nota (não há mais passo da
Contabilidade). A NF fica aprovada e:

- se todos já assinaram, o documento é selado na hora;
- se ainda falta alguém, ele é concluído normalmente quando o último assinar;
- se a NF foi marcada como nota fiscal depois de concluída, só a aprovação é gravada: não há o que selar.

Quem é do Financeiro pode aprovar uma NF que ele mesmo enviou ou assina; o log de auditoria e o certificado registram
quem aprovou.

**Nota sem centro de custo.** O Financeiro não aprova uma nota que não tem centro: o diálogo de **Aprovar conta** (e o de
**Definir e aprovar**) mostra a lista de centros, obrigatória, e o centro escolhido é gravado junto com a aprovação, no
mesmo ato e sem nova versão (ninguém viu centro ao assinar). Sem escolher, o servidor recusa com "Escolha o centro de
custo antes de aprovar." Numa nota que já tem centro, o diálogo só o mostra, sem mudar. O histórico registra "Centro de
custo corrigido para …" nesse caso.

**Seletor de notas (v.31).** Num envio com várias notas, o alto da página tem uma aba por nota: "Nota 2", o nome curto do
arquivo (sem o começo que todos repetem) e a situação, com ícone e texto: **Aguardando o Financeiro**, **Aprovada** (nada mais falta nela) ou **Cancelada pelo Financeiro**; embaixo, quando houver, **Atenção na
conferência** ou **Problema na conferência**. Escolher uma aba mostra só o PDF daquela nota (à esquerda) e só os cartões
dela (à direita). Os cartões do envio (Destinatários, Boletos, Versões, Informações) ficam sempre, e o PDF do boleto fica
embaixo do PDF da nota. A nota escolhida vai para a URL (`#nota-…`): dá para copiar o link, e os links da lista (inclusive
**Corrigir conta ou centro**) abrem já nela. No teclado: setas, Home e End. Depois de
corrigir a conta ou o centro de uma nota, a nova versão abre na mesma nota. No celular, a faixa das abas rola de lado e os
cartões ficam depois do PDF (o botão **Ir para os dados da nota** leva direto a eles). Com uma nota só, não há seletor.

**Envio com várias notas (Fase 9).** A página da NF mostra uma seção por nota ("Nota 2 de 3 · nf-b.pdf"; a lista leva
até ela por `#nota-…`), com a conta, o centro, o que a IA leu, as duplicadas daquela nota e o cartão do Financeiro dela.
O Financeiro aprova nota a nota; o envio só é concluído (e selado) quando a última nota for
aprovada e todos tiverem assinado. Aprovar de novo a mesma nota não faz nada. Corrigir a conta ou o centro de UMA nota cria a nova
versão do envio inteiro (todos assinam de novo) e **todas as notas voltam a aguardar o Financeiro** (seção 10). O aviso
diz a nota ("A conta contábil da nota fiscal {título} (nota 2 de 3: nf-b.pdf) foi alterada pelo Financeiro de … para
….", "O centro de custo da nota 3 de 3 (nf-c.pdf) foi corrigido de … para …."). O cartão "Boletos do envio" mostra o
que foi lido de cada boleto e os avisos da conferência (Financeiro, admin e dono; a Contabilidade vê, sem botões; quem só assina não vê
os avisos).

**NF marcada depois do envio, ainda sem conta.** O cartão mostra a lista de contas e o botão **Definir e aprovar**
(pede confirmação): a conta escolhida fica aprovada na hora, sem nova versão e sem ninguém assinar de novo (ninguém viu
conta ao assinar). Depois segue como na aprovação acima.

### Corrigir conta ou centro

Botão **Corrigir conta ou centro** (com a NF aguardando aprovação, aprovada ou já concluída; na lista **Notas fiscais**, ele também aparece abaixo de **Aprovar conta** e abre a página da NF já com este diálogo aberto): o diálogo já vem com a conta e o centro atuais. Escolha a nova conta, o novo centro **ou os dois**, numa
**só nova versão**, e escreva o **motivo** (de 10 a 500 caracteres; o contador mostra quantos já foram). O botão só libera quando algo muda (conta diferente, centro diferente ou os dois). Numa nota que ainda não tem conta
ou centro, a tela exige escolher o que falta. Antes de corrigir, a tela confirma, com "Conta: de X para Y" e "Centro de
custo: de A para B": "Todos vão assinar de novo uma nova versão."

- A versão atual vira **Substituída** e não pode mais ser assinada: quem abrir o link antigo vê "Este documento foi
  substituído por uma nova versão.". Se ela já estava concluída, continua concluída.
- O RevSign cria uma **nova versão** (mesmo PDF, mesmas pessoas e campos, título com " (v2)", " (v3)"…), já com a
  conta e o centro corrigidos, aprovada por quem corrigiu (se a nota tem 2 ou mais notas fiscais, todas voltam a aguardar o Financeiro), e envia na hora. A tela abre a página da nova versão. A descrição de cada nota e de cada boleto (v.50) vai junto, igual.
- Quando a nova versão é enviada, o remetente e todos que assinam (das duas versões) recebem o aviso "Conta contábil da
  nota fiscal alterada pelo Financeiro: {título}" (ou "Centro de custo da nota fiscal corrigido pelo Financeiro: {título}",
  ou "Conta contábil e centro de custo da nota fiscal corrigidos pelo Financeiro: {título}", conforme o que mudou), com o
  texto "A conta contábil da nota fiscal {título} foi alterada pelo Financeiro de {antiga} para {nova}. Motivo: {motivo}."
  (para o centro, "O centro de custo … foi corrigido pelo Financeiro de {A} para {B}."). O botão leva cada um aonde ele entra: quem assina a nova
  versão, ao próprio link de assinatura (**Assinar a nova versão**); o remetente, à página da NF (**Abrir a nova
  versão**); quem não está na nova versão (ou só recebe cópia), ao **/verificar**.
- Se a nova versão foi criada mas o envio dela falhou (ex.: e-mail de um destinatário fora da empresa), a tela avisa
  "Correção feita, mas a nova versão não foi enviada" com o motivo. O remetente pode corrigir o rascunho e enviar, ou o
  Financeiro, depois da correção, usa **Enviar de novo** no cartão da nova versão (mesma conta, pede confirmação). O
  aviso da correção só sai quando a nova versão é enviada.
- Se a nova versão foi apagada pelo remetente (ou a troca parou no meio e passaram 5 minutos), o cartão da versão
  substituída diz "A nova versão não existe mais: corrija de novo." e volta a mostrar **Corrigir conta ou centro**; o link
  **Abrir a nova versão** só aparece enquanto a nova versão existe.
- Se outra pessoa do Financeiro aprovou ou corrigiu a nota no mesmo instante, a tela avisa "A situação desta nota mudou.
  Atualize a página e tente de novo."; a conta e o motivo digitados continuam no diálogo.

### Cancelar nota (v.41)

Botão discreto **Cancelar nota**, na parte de baixo do cartão do Financeiro (só para o Financeiro das unidades da nota; a
Contabilidade e o dono não veem). O Financeiro **nunca apaga** uma nota: cancela.

- O **motivo é obrigatório** (de 10 a 500 caracteres; o contador mostra quantos já foram) e o botão só libera com o
  motivo válido. Num envio com 2 ou mais notas, o diálogo avisa "Cancela o envio inteiro (todas as notas deste envio).".
- Funciona **antes ou depois da aprovação**, e também com a nota já concluída. Só não vale para rascunho, versão
  substituída (cancele a versão atual), nota recusada e nota já cancelada.
- **As assinaturas pendentes param:** o link de assinatura deixa de funcionar e a página diz "Esta nota fiscal foi
  cancelada pelo Financeiro. Não é mais preciso assinar." Quem já assinou continua com o seu comprovante.
- **Nada é apagado:** o PDF, as assinaturas e o histórico ficam. O histórico ganha "Nota cancelada pelo Financeiro.
  Motivo: …" (ou "… depois de aprovada. Motivo: …").
- A nota fica marcada **Cancelada pelo Financeiro**, com data, quem cancelou e o motivo, na página da nota (faixa vermelha
  no alto) e na lista. Se já tinha sido aprovada, aparece também um discreto "Esta nota já estava aprovada." / "· já
  aprovada". Sai da fila **Aguardando o Financeiro** e do contador.
- O filtro **Canceladas** (`?financeiro=canceladas`) encontra a nota; a busca também.
- O **/verificar** mostra "Esta nota foi cancelada pelo Financeiro em {data} (horário de Brasília).", em vermelho, e não a
  dá como autêntica nem como "em andamento". O motivo e quem cancelou **não** aparecem nessa página pública.
- A planilha traz `cancelada_em`, `cancelada_por` e `motivo_cancelamento` (seção 5) e, se a nota ainda não tinha concluído, `status` = `Cancelado`.
- **Quem enviou recebe um e-mail (v.50)**: "Nota cancelada pelo Financeiro: {título}", com o documento, as notas
  canceladas (o nome do arquivo; com várias, "Nota 2 de 3 · nf-b.pdf" em cada linha), o motivo, quem cancelou e quando
  (horário de Brasília), e o botão **Abrir o documento** (a página do documento, no time). Sai uma vez só (o segundo
  cancelamento é recusado), depois que o cancelamento foi gravado; se o envio do e-mail falhar, o cancelamento continua
  valendo (fica só um aviso no log, sem dados pessoais). Não sai quando a conta de quem enviou está desativada (inclusive
  pela folha) nem quando quem cancelou é a própria pessoa que enviou. Quem assina não recebe e-mail. O e-mail não fica no
  histórico do documento.
- Não há "descancelar": se foi engano, quem enviou sobe a nota de novo.
- Dois cancelamentos ao mesmo tempo gravam um só; o segundo recebe "Essa nota já foi cancelada.". Se a nota mudou no meio:
  "A nota mudou enquanto você cancelava. Abra de novo."
- Pela API: `revalle.finance.cancel({ envelopeId, reason })`, só do Financeiro (403 para os outros), devolve
  `{ cancelled: true }`. Duas migrações só acrescentam: o valor `CANCELLED` na situação do Financeiro e cinco colunas
  vazias na classificação da nota.

### Enviar de novo

Quando a correção da conta ou do centro criou a nova versão mas o envio dela falhou, a nova versão fica como
rascunho, e o cartão do Financeiro mostra o botão **Enviar de novo** (pede confirmação): o RevSign
envia o documento em nome do dono, com a mesma conta e o mesmo centro. Numa correção feita antes da v.41 pela Contabilidade, o
rascunho fica como foi criado, aprovado ou aguardando aprovação, e o reenvio não mexe na aprovação copiada. O remetente não troca a conta nem o
centro desse rascunho: ele corrige o que impediu o envio e envia, ou troca o arquivo, e aí a nota volta a ser um rascunho
comum dele, que escolhe a conta e o centro de novo (a aprovação cai). Só a nova versão tem esse botão; uma
NF comum em rascunho é do remetente. Se aparecer "Envio em andamento. Aguarde um instante.", outra pessoa do Financeiro acabou de enviar: espere e atualize (um
envio que parou no meio pode ser retomado depois de 5 minutos). Se aparecer "O remetente trocou o arquivo; a nota voltou
para ele.", o remetente substituiu o PDF do rascunho enquanto isso: a NF voltou a ser um rascunho dele, que escolhe a
conta de novo.

### E-mail da nova versão

| E-mail | Quando sai | Para quem | Botão |
|---|---|---|---|
| "Conta contábil da nota fiscal alterada pelo Financeiro: {título}" | A nova versão de uma correção da conta foi enviada | O remetente e quem assina, das duas versões | **Assinar a nova versão** (quem assina), **Abrir a nova versão** (remetente) ou **Verificar um documento** (os demais) |
| "Centro de custo da nota fiscal corrigido pelo Financeiro: {título}" | A nova versão de uma correção do centro foi enviada | Os mesmos | Os mesmos |
| "Conta contábil e centro de custo da nota fiscal corrigidos pelo Financeiro: {título}" | A nova versão corrigiu os dois | Os mesmos | Os mesmos |

Ele sai uma vez por pessoa, porque quem assina pode não ter conta no RevSign. O RevSign não manda e-mail pedindo a
aprovação do Financeiro nem avisando a contabilidade: as notas ficam em **Notas fiscais**. O cancelamento avisa só quem
enviou (v.50, seção "Cancelar nota").

### Documentos não selados (admin)

Em **Admin → Documentos não selados**, uma NF com todos assinados que espera a aprovação aparece com a marca
**Aguardando o Financeiro**, e uma versão substituída com **Versão substituída**. Não estão travadas: não precisa
resselar. A coluna **Parado há** fica vazia para elas.

Resselar (no painel do admin) uma NF **já concluída** que ainda espera a aprovação (marcada como NF depois da conclusão)
refaz o PDF selado normalmente; a aprovação continua pendente. Uma NF ainda pendente que espera a aprovação não é selada pela reselagem: quem a libera é a aprovação.


## 10. Várias notas e boletos no mesmo envio (Fase 9)

Um envio pode ter várias notas fiscais, boletos e outros arquivos (um contrato, um relatório), até 10 arquivos (seção 6).
Cada nota é tratada como uma nota; envios de uma nota só continuam **exatamente como antes**.

**O que cada arquivo é.** O RevSign lê o texto de cada arquivo (sem IA) e o classifica:

- **nota fiscal** (NF-e, NFS-e, CT-e e similares), pelos mesmos sinais de sempre (DANFE, chave de acesso, NFS-e etc.);
- **boleto**, por uma linha digitável válida (os 47 números, com os dígitos conferidos) ou por pelo menos três marcas de
  boleto, uma delas exclusiva de boleto ("linha digitável", "ficha de compensação", "recibo do pagador/sacado", "nosso
  número"). Um contrato que só fala de vencimento, beneficiário e local de pagamento **não** é boleto;
- **outro** (documento comum): não vai para a IA, não tem conta nem linha na lista;
- **sem texto** (escaneado): o remetente responde "Este arquivo é:" **Nota fiscal**, **Boleto** ou **Outro documento**
  (seção 4). O remetente também corrige o tipo de qualquer arquivo pelo mesmo seletor, e **Não é nota fiscal** num bloco
  de nota faz dele documento comum. "É nota fiscal" num boleto não o transforma em nota.

**Uma chamada à IA por arquivo.** Cada nota vai sozinha para a IA (só o texto dela), com a sugestão de conta e os dados
lidos daquela nota; cada boleto também, para ler o beneficiário e o CNPJ. Custo: cerca de US$ 0,004 por nota e por
boleto. Os limites estão na seção 6.

**Cada nota é uma nota.** Conta e centro de custo (seção 4) e aprovação do Financeiro
(seção 9), linha na lista e na planilha (seção 5), alerta de duplicada ("Alerta de nota duplicada"), texto azul no PDF
final, no bloco dela ("A conta e o centro de custo no PDF final") e, na prova, no certificado e no `/verificar`, uma linha ou um quadro
por nota (`prova.md`). O envio só sai com conta e centro em todas as notas e só conclui quando todas forem aprovadas.

### Boleto junto com as notas

- **Só é lido quando o envio tem pelo menos uma nota.** Um boleto sozinho segue como documento comum, sem IA e sem custo.
- **O que é lido:** o valor e o vencimento saem primeiro da linha digitável, no próprio RevSign, sem IA (quando a linha
  existe, ela vale mais que a IA); a IA completa o beneficiário e o CNPJ. O CNPJ do emitente de cada nota sai da chave de
  acesso dela. A leitura é guardada por arquivo (`RevalleBoletoCache`): o mesmo boleto em outro envio não chama a IA.
- **A conferência com as notas é só aviso** (como a nota duplicada): nunca trava o envio, a aprovação nem a conclusão.
  Os três avisos:
  - "O valor do boleto (R$ 1.499,00) não bate com nenhuma nota do envio." O valor bate quando o boleto é igual ao de
    alguma nota ou à soma das notas, ou quando a soma dos boletos do envio (parcelas) é igual a uma nota ou à soma;
  - "O beneficiário do boleto é diferente do emitente das notas." Compara a raiz do CNPJ (os 8 primeiros números, a
    filial é a mesma empresa) quando os dois lados têm CNPJ; senão, o nome (um contém o outro). Sem dado dos dois lados,
    não avisa;
  - "Boleto vencido em 01/11/2026." (vencimento antes de hoje, no horário de Brasília).
- **Onde aparece:** no diálogo de envio (seção 4) e, depois do envio, no cartão "Boletos do envio" da página da NF
  (seção 9).
- **Limite: um PDF com o DANFE e o boleto juntos é nota.** É comum o fornecedor mandar assim: o arquivo vai para a IA
  como nota (uma chamada) e o boleto dentro dele **não** é lido nem conferido. Para conferir o boleto, envie-o como um
  arquivo separado.

### Notas de várias revendas no mesmo envio (v.50)

**Cada nota é da revenda dela.** Quem enviou pode juntar num envio só notas de revendas diferentes (uma de Juazeiro,
outra de Alagoinhas...). O RevSign procura, no texto de cada nota, o **CNPJ da Revalle que aparece como tomadora ou
destinatária** (os CNPJs das 7 revendas estão em `packages/lib/revalle/unit-companies.ts`, ligados a cada unidade como no
contrato em Word: pelo código ou nome da unidade no RH, depois pelo nome da unidade):

- o CNPJ é comparado inteiro, com ou sem pontuação (Juazeiro e Bonfim têm a mesma raiz: filiais 0001 e 0003);
- o CNPJ do emitente (o da chave de acesso) não conta: numa nota que a própria Revalle emitiu, ele aparece sem ela ser a
  destinatária;
- achou **exatamente uma** revenda: a nota é dela. Nenhuma, mais de uma, ou nota escaneada (sem texto): a nota fica com a
  unidade do time por onde o envio saiu, como antes. Não há escolha manual (decisão).

A unidade é achada quando o rascunho é lido (a classificação, que já lê o texto de cada arquivo), na nota marcada como
nota depois do envio e na nota refeita de um envio de antes da Fase 9. A **nova versão** do Financeiro e o "Enviar de
novo" levam a unidade da versão anterior. Coluna `RevalleInvoiceFile.unitOrganisationId` (vazia = a unidade do envio).

**Quem vê e quem aprova.** O Financeiro e a Contabilidade de cada revenda veem, na lista, nas filas, no contador do menu e
na planilha, **só as notas da revenda que acompanham**, mesmo que o envio tenha notas de outras. A página da nota abre
quando pelo menos uma nota do envio é das unidades da pessoa; a nota de outra revenda aparece só para ver, sem o cartão
do Financeiro e sem as ações da conferência, com a linha "Nota da unidade Alagoinhas: quem aprova é o Financeiro de lá."
No servidor, aprovar, corrigir a conta ou o centro, "Conferir de novo" e a marcação da Receita conferem a unidade
**daquela nota** (`envelopeItemId`): fora dela, **404 "Nota fiscal não encontrada."**, mesmo para quem é destinatário do
documento. O admin continua sem escopo.

Duas ações são do **envio inteiro**:

- **Cancelar nota** cancela o envio com todas as notas. Por isso, quem não é admin precisa cobrir a revenda de **todas**
  as notas do envio. Num envio com notas de outras revendas, o Financeiro recebe "Este envio tem notas de outras revendas.
  Para cancelar o envio inteiro, fale com o administrador." (403), e o admin cancela.
- **Enviar de novo** (a nova versão parada leva todas as notas) exige só que **uma** nota do envio seja das unidades da
  pessoa: ele não muda nenhuma nota, só manda de novo a versão já corrigida.

A revenda achada pelo CNPJ só vale em envio feito por um **time de unidade**: a nota enviada pelo espaço pessoal antigo
continua fora do Financeiro e da Contabilidade (regra da v.26), mesmo com o CNPJ de uma revenda.

**No envio.** No diálogo de envio, a nota cuja revenda (pelo CNPJ) é outra que a do envio ganha a linha "Unidade desta
nota: Alagoinhas (pelo CNPJ na nota)". Na página da nota, cada nota de um envio com várias mostra a linha **Revenda**.

**Notas já enviadas.** Na subida do app, as notas dos envios com 2 ou mais notas, ainda sem unidade, são lidas (só o
texto do PDF, como a classificação; sem IA) e ganham a unidade quando o CNPJ casa. No máximo 300 envios por subida, os
mais novos primeiro; uma nota que não casou volta a ser lida na próxima subida (são poucas). O log diz só as contagens:
`[RevSign] bootstrap: unidade das notas: N envio(s), N nota(s) lida(s), N com unidade, N falha(s)`. Envios de uma nota
só não são relidos (ficam na unidade do envio; o admin usa **Mudar de unidade** se precisar).

**Mudar de unidade (admin) vence.** Ao mudar a nota de unidade (seção 12), a unidade achada pelo CNPJ é apagada de todas
as notas do envio e de todas as versões: todas passam a ser da unidade escolhida.

Suíte: `scripts/revalle/tests/invoice-unit-per-note.test.mjs`.

### Nova versão com várias notas

Corrigir a conta ou o centro (Financeiro) de **uma** nota cria a nova versão do **envio inteiro**,
que todos assinam de novo, e **todas as notas voltam a aguardar o Financeiro**, inclusive a que mudou. As contas e os
centros das outras notas ficam; só a aprovação reabre ("Quem mudou o quê", seção 9). Decisão do Enzo
(16/11/2026). Com **uma nota só**, a correção sai aprovada por quem corrigiu.

### Pela API

- As rotas da nota recebem o arquivo da nota, `envelopeItemId` (opcional): `revalle.invoice.{setChoice,setCostCenter,
  resuggest,markAsInvoice}`, `revalle.finance.{approve,changeAccount,get}` e `revalle.accounting.{validate,defineCostCenter,
  changeCostCenter,get}`. Sem ele, valem quando o envio tem uma nota só; com duas ou mais notas, respondem
  `400 INVOICE_FILE_REQUIRED`. Um arquivo que não é nota do envio (um boleto, ou arquivo de outro envio) dá **404**.
- Rota nova `revalle.invoice.setFileKind({ envelopeId, envelopeItemId, kind })`, com `kind` `NF`, `BOLETO` ou `OTHER`:
  o tipo do arquivo dito pelo remetente.
- As respostas só ganham campos: `documents` (um por arquivo, com `kind`, `position` "nota 2 de 3", a sugestão, os
  dados lidos, a conta, o centro, a situação no Financeiro, `boleto` com os dados e os avisos, duplicadas) e, na lista,
  `envelopeItemId`, `position` e `documentTitle`. Com uma nota, os campos de cima são os de hoje; com duas ou mais, os
  de cima que são de uma nota (conta, sugestão, dados lidos) vêm vazios.
- Envios de nota de antes da Fase 9 com vários arquivos são refeitos sozinhos (na subida do app e na primeira leitura),
  com a nota no primeiro arquivo que o texto reconhece como NF (`deploy.md`, "Antes de atualizar (Fase 9)").

## 11. Conferência da nota (v.29)

Pedido do Enzo (01/12/2026): "tem alguma forma de eu conferir se cada nota fiscal é válida?". São dois níveis: as
conferências automáticas (sem custo) e o botão **Conferir na Receita**, com o registro de quem conferiu. A consulta
automática na SEFAZ (precisa do e-CNPJ A1) fica para quando a Revalle tiver o certificado.

### Nível 1: conferências automáticas

Cada nota (cada arquivo de nota do envio) ganha o bloco **"Conferência da nota"** na página da nota, com ✓ (confere),
⚠ (atenção) ou — (não deu para conferir) e uma frase:

| Conferência | ✓ | ⚠ | — |
|---|---|---|---|
| Chave de acesso | "Chave de acesso válida (NF-e, modelo 55)" (ou CT-e 57, NFC-e 65, CT-e OS 67) | — | "Nota sem chave de acesso no PDF (NFS-e municipal ou imagem): confira na prefeitura" |
| Número × chave | "Número confere com a chave" | "O número lido (123) não é o da chave (456)" | sem número lido pela IA, ou sem chave |
| CNPJ do emitente na Receita | "Fornecedor ativo na Receita: {razão social}" | "CNPJ {situação} na Receita" (baixada, suspensa, inapta, nula) ou "CNPJ … não encontrado na consulta pública da Receita" | "Não foi possível consultar agora" (sem resposta em 5 s, erro), consulta desligada, sem chave, ou "Emitente pessoa física: sem consulta na Receita" |
| Fornecedor × razão social | o fornecedor lido confere com a razão social ou com o nome fantasia | "O fornecedor lido não parece ser o dono do CNPJ da chave" | sem fornecedor lido ou sem resposta da Receita |
| Revalle como destinatária | "Destinatária: Revalle ({cnpj})" | "Nenhum CNPJ da Revalle aparece na nota" | "Configure os CNPJs da Revalle" (lista vazia), ou nota sem texto (escaneada) |

**O que a página mostra (v.31).** A tabela é o que fica gravado e o que decide o resultado da nota; a página esconde o que
não se aplica. **Sem chave de acesso**: uma frase só ("Sem chave de acesso: confira no site da prefeitura"), o botão
**Conferir na Receita**, a marcação e, se houver, só as linhas com ⚠ (ex.: "Nenhum CNPJ da Revalle aparece na nota") e,
na nota escaneada, "Nota sem texto: confira o destinatário no PDF".
**Com chave**: as conferências da tabela, menos o "—" de fornecedor × razão social quando a linha do CNPJ já diz o porquê
(sem resposta, desligada, não encontrado, pessoa física).

- **Chave de acesso**: a que o RevSign já lê do texto do PDF (a primeira chave válida de cada página, Fase 8) ou, na nota
  escaneada, a que a IA leu. O número da nota fica nas posições 26 a 34 da chave (sem os zeros à esquerda).
- **CNPJ do emitente**: o da chave (posições 7 a 20), sempre de empresa. A consulta é a pública e gratuita da BrasilAPI
  (`https://brasilapi.com.br/api/cnpj/v1/{cnpj}`), feita pelo servidor, com 5 segundos de limite, no máximo 2 consultas
  ao mesmo tempo, guardada por **7 dias** por CNPJ (o "não encontrado", por 1 dia: a base aberta demora a trazer empresa
  recém-aberta; tabela `RevalleCnpjCache`). Falha não trava nada: a conferência fica "—" (incompleta) e a consulta é
  **tentada de novo sozinha** na primeira vez que a nota é vista depois de 1 hora, até 5 vezes (depois, só o "Conferir de
  novo"). Nunca é consultado CPF nem dado de pessoa: a chave de nota de produtor rural traz "000" + CPF no lugar do CNPJ,
  e essa não é consultada ("Emitente pessoa física: sem consulta na Receita"); o CPF que a Receita põe no fim da razão
  social do MEI é tirado antes de gravar e mostrar. O log só registra o resultado e o código HTTP (nunca o CNPJ).
- **Fornecedor × razão social**: compara sem acento, sem maiúsculas e sem LTDA/ME/EPP/EIRELI/S.A., palavra inteira; bate
  quando metade das palavras do nome mais curto está no outro. Palavras comuns a muitas empresas (comercial, serviços,
  transportes, distribuidora, posto, auto, indústria, brasil…) só contam quando o nome não tem outra: "Comercial Silva" ×
  "Comercial Souza" não bate. Só a diferença forte vira ⚠.
- **Revalle como destinatária**: procura no texto da nota qualquer CNPJ da lista `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS`
  (com ou sem pontuação). Não lê a posição do tomador no DANFE: qualquer CNPJ da Revalle no texto conta, menos o do
  emitente (numa nota que a própria Revalle emitiu, o CNPJ dela no texto não a faz destinatária).
- **Quando roda**: quando a nota é classificada e quando a leitura da IA termina (num job, `internal.revalle-invoice-check`,
  sem chamada nova ao Gemini). Fica gravada (tabela `RevalleInvoiceCheck`) e é refeita sozinha quando muda o arquivo, o
  que a IA leu ou a lista de CNPJs da Revalle. As notas de antes da v.29 são conferidas na primeira vez que alguém abre a
  página delas. Enquanto roda, o bloco mostra "Conferindo a nota…" e a página se atualiza sozinha. Se o job não termina
  (arquivo ilegível, fila fora do ar), ele é disparado de novo a cada 2 minutos em que a nota é vista, até 6 vezes; depois
  a conferência fica incompleta, com "Não foi possível fazer a conferência agora. Use "Conferir de novo"".
- **Resultado da nota**: **atenção** quando alguma conferência deu ⚠; **incompleta** quando nenhuma deu ⚠ mas alguma não
  pôde ser feita (—); **ok** só quando as cinco deram ✓.
- **"Conferir de novo"** (Financeiro ou admin; a Contabilidade só vê, desde a v.41): refaz agora, consultando o CNPJ de novo (sem o cache).
  Limite de 60 por pessoa por hora.

### Nível 2: "Conferir na Receita"

- O botão **Conferir na Receita** abre o portal oficial numa nova aba e copia a chave (é só colar):
  - NF-e (55): Portal da NF-e, consulta resumo;
  - CT-e (57) e CT-e OS (67): Portal do CT-e;
  - NFC-e (65): a página mostra a chave e "Consulte no site da SEFAZ do estado {UF}";
  - sem chave (NFS-e): Portal Nacional da NFS-e, consulta pública, e "NFS-e municipal: confira no site da prefeitura do
    emitente".
  Os endereços ficam numa constante só (`RECEITA_PORTAL_LINKS`, em `packages/lib/revalle/invoice/invoice-check.ts`).
- Depois de consultar, quem é do **Financeiro** (das unidades da nota) ou o **admin** marca
  **"Conferida: nota válida"** ou **"Conferida: problema"**, com o motivo obrigatório: cancelada, não encontrada, dados
  diferentes ou outro (com "outro", o detalhe é obrigatório; até 200 caracteres). Fica gravado quem, quando e o
  resultado. Pode refazer: a última vale, e o histórico guarda todas (tabela `RevalleInvoiceReceitaCheck`, "Histórico
  da conferência na Receita" no bloco).
- **"Conferida: problema"** mostra um alerta vermelho na página e na lista e **não bloqueia** a aprovação: ao aprovar, o
  Financeiro vê "Esta nota foi marcada com problema na conferência: {motivo}. Aprovar mesmo assim?".
- Cada marcação vira o evento **REVALLE_INVOICE_RECEITA_CHECKED** no histórico do documento ("Nota conferida na Receita:
  nota válida" / "… problema (cancelada)"), **fora** do PDF do histórico e do PDF assinado.

### Quem vê o quê

- Financeiro (das unidades da nota) e admin: tudo, com os botões. A Contabilidade vê tudo, sem os botões.
- Dono (quem enviou): as conferências, a marcação, o histórico e "Conferir na Receita", sem marcar nem refazer.
- Quem só assina: só a marca resumida ("Conferência: ok", "Conferência: incompleta", "Conferência: atenção", "Conferida
  na Receita" ou "Conferida: problema"), sem botões.
- Marcar ou refazer sem ser do Financeiro nem admin (a Contabilidade inclusive): **403**. Nota fora das unidades da pessoa: **404**
  (a mesma regra das outras ações da nota).

### Na lista e na planilha

- Cada nota ganha uma marca curta: "Conferência: ok", "Conferência: incompleta" (cinza: alguma conferência não pôde ser
  feita), "Conferência: atenção" (âmbar), "Conferida na Receita" (verde) ou "Conferida: problema" (vermelho). A marcação
  na Receita vence a conferência automática.
- Filtro **Conferência → Com atenção na conferência** (`?conferencia=atencao`): notas marcadas com problema, ou com ⚠ na
  conferência automática sem a marcação "nota válida" (a incompleta não entra). A planilha segue o filtro.
- Planilha: coluna nova `conferencia`, **a última** (as anteriores não mudam de lugar), com o mesmo texto da marca.

### Configuração

| Variável | O que faz |
|---|---|
| `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS` | Os CNPJs da Revalle, separados por vírgula, com ou sem pontuação. **O Enzo preenche** com os CNPJs de todas as empresas da Revalle. Vazio: "Configure os CNPJs da Revalle" |
| `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP` | `disabled` desliga a consulta do CNPJ do emitente (a conferência fica "—"). Padrão: ligada |
| `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL` | Endereço da consulta. **Não defina** em produção (vale a BrasilAPI). Só os testes apontam para o servidor falso |

### Testes

A consulta de CNPJ nunca vai à BrasilAPI nos testes: o servidor falso do Gemini (`scripts/revalle/tests/fake-gemini.mjs`)
também responde `GET /cnpj/v1/{cnpj}` no formato da BrasilAPI (programável por `POST /__cnpj`). O app da stack de teste
precisa de `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL=http://fake-gemini:8787/cnpj/v1` (no `compose.test.yml`, junto do
`NEXT_PRIVATE_REVALLE_GEMINI_BASE_URL`) ou de `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP=disabled`. Sem isso, a guarda de
`helpers.mjs` (`assertNoPaidGeminiCalls`) para toda suíte que cria nota fiscal antes do primeiro documento. Para o caso
"Revalle ausente", defina também `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS` com um CNPJ válido de teste (ex.:
`11.222.333/0001-81`). Suíte: `scripts/revalle/tests/invoice-check.test.mjs`.

## 12. Mudar de unidade (v.30)

A nota é da unidade do time por onde saiu. Quando a pessoa muda de unidade, ou a nota é de outra unidade, o **admin do
sistema** muda a nota de lugar na página da nota: botão **Mudar de unidade** (só ele vê).

- O diálogo mostra onde a nota está ("Unidade: Juazeiro · time Compras", ou "Espaço pessoal · time …") e quantas versões
  vão juntas. Escolha a **unidade**, o **time** dela e, se quiser, o **motivo** (fica no histórico).
- A nota e **todas as versões** (também a substituída e escondida) vão para o time escolhido, saem da pasta e ganham a
  linha "Mudado da unidade A (time X) para a unidade B (time Y). Motivo: …" no histórico, com quem mudou. A linha não
  entra no PDF do histórico nem no PDF assinado.
- O Financeiro e a Contabilidade da unidade nova passam a ver a nota na hora (lista, fila, contador do Financeiro, planilha e página);
  os da unidade antiga deixam de ver (a página dá 404). Assinaturas, comprovantes, o link de assinatura e o /verificar
  não mudam.
- v.50: a decisão do admin vence a revenda achada pelo CNPJ de cada nota (seção 10, "Notas de várias revendas no mesmo
  envio"): ao mudar, **todas as notas do envio** (e das versões) passam a ser da unidade escolhida (gravada em cada
  nota, para a leitura da subida não desfazer a mudança).
- Recusado: time pessoal ou de organização que não é unidade, modelo, e documento do Patrimônio ou do contrato para
  colaboradores. A mesma nota mudada ao mesmo tempo em outra aba (ou ganhando uma nova versão no meio): "A nota mudou
  agora. Tente de novo."
- Rotas: `revalle.invoice.moveUnitOptions` e `revalle.invoice.moveUnit` (só o admin: 401 sem sessão, 403 sem ADMIN).
  No log, só a contagem e o código do erro.
- Resolve também o caso "versões em times diferentes" do **Organizar pelo RH**: mude a nota para o time certo e todas as
  versões vão juntas.

Para levar de uma vez as notas que uma pessoa enviou pela unidade antiga, use **Pessoas → Editar** ("Levar também as
notas", ver `unidades-e-acesso.md`). Suíte: `scripts/revalle/tests/invoice-move-unit.test.mjs`.

## 13. Forma de pagamento e lançamento (v.61)

Pedido do Financeiro (24/12/2026): cada nota diz como vai ser paga, e o Financeiro acompanha o que já entrou no sistema
dele. Regras puras em `packages/lib/revalle/invoice/{pix-key,payment,launch}.ts`; servidor em
`packages/lib/server-only/revalle/invoice/payment.ts` e `.../finance/{launch,launch-backfill}.ts`.

### No envio

- Cada nota tem **Forma de pagamento**: **Boleto** ou **PIX**. Com 2 ou mais notas, "Forma de pagamento de todas as
  notas" marca a mesma em todas; a chave e o vencimento continuam de cada nota.
- **PIX:** a chave é conferida na tela e no servidor e a tela diz o tipo (CPF, CNPJ, e-mail, telefone ou chave
  aleatória). Onze números que podem ser CPF ou celular mostram a caixa "Estes números são um celular, não um CPF". Chave
  inválida grava vazia, para o envio não sair com a anterior.
- **Boleto:** cada nota precisa do **boleto dela** no envio **ou** da caixa **O boleto está no mesmo PDF da nota** (quando
  o boleto vem na página 2 da DANFE, por exemplo). v.62: não basta um boleto qualquer no envio. O boleto é da nota cujo
  valor ele cobra (o líquido, o total ou o bruto); com uma nota só, todo boleto é dela. Quando o valor não bate com
  nenhuma nota, cada nota com Boleto mostra **Boleto desta nota** para quem envia escolher (e o Financeiro, em **Mudar
  forma de pagamento** na página da nota). Fica gravado no boleto
  (`paysInvoiceItemId`), vale antes do valor e a nova versão leva a escolha. A mensagem de cada nota é "Anexe o boleto
  desta nota ou marque que ele está no PDF da nota". O vencimento já vem preenchido: o do boleto anexado (pela linha
  digitável) ou, com a caixa marcada, o da linha digitável no texto da própria nota. A pessoa confere e corrige.
- O **Enviar** só libera com a forma completa. A recusa no servidor é `INVOICE_PAYMENT_REQUIRED` (400) e diz o que falta
  em cada nota.
- **Pela API pública com token** (`/api/v1` ou `/api/v2` com o token de API): a nota sai **sem** exigir a forma e chega
  "Não informada". v.62: quem chama `/api/v2` com a sessão do navegador (cookie) é tratado como a tela e precisa da forma
  (a regra olha só a forma de entrar, `auth === 'session'`). O
  Financeiro (ou o admin) preenche na página da nota (**Preencher forma de pagamento**), pela mesma rota
  `revalle.invoice.setPayment`. Para gravar a forma antes do envio pela integração, chame `revalle.invoice.setPayment`
  (sessão do dono) como a tela faz.

### Depois do envio

- Só o Financeiro e o admin mudam a forma (o dono leva 403; Financeiro de outra revenda, 404). Cada mudança fica no
  histórico (`REVALLE_INVOICE_PAYMENT_CHANGED`, fora do PDF). Nota cancelada ou substituída não muda.
- A chave PIX aparece inteira só para o admin, para o Financeiro cujas revendas cobrem **aquela nota** e para quem está
  enviando a nota enquanto ela é rascunho; mascarada para os demais (ex.: `11.***.***/****-81`), inclusive o remetente
  depois do envio, a Contabilidade e o Financeiro de outra revenda num envio com várias notas (v.62). Vale no estado da
  nota (`revalle.invoice.get` e as rotas que o devolvem), na página, na lista e na planilha (`pix-visibility.ts`,
  `canSeeFullPixKey`). Na lista, a etapa do lançamento também só aparece nas notas da revenda do perfil.
- Na página da nota, a forma, a chave, o vencimento, "Boleto no PDF da nota" e o botão de mudar ficam no cartão
  **Pagamento** (v.62), fora do "O que foi assinado".
- O valor da nota mostrado é o **líquido**; sem ele, o total; o bruto só quando é o único. Quando a nota traz mais de um
  valor, a página mostra "Valores na nota: Bruto · Líquido · Total". O boleto é conferido contra o líquido, depois o total
  e por último o bruto, e a página diz com qual bateu. v.62: se bateu com o bruto ou com o total e a nota tem o líquido
  menor (retenção de ISS, IRRF, INSS, PIS/COFINS/CSLL), aparece o aviso "O boleto cobra o valor bruto; a nota tem retenção
  de impostos (líquido R$ X)" (`GROSS_WITH_WITHHOLDING`, só aviso) no diálogo de envio e na página da nota.

### Lançamento ("A lançar → Lançadas")

- Nota aprovada entra em **A lançar** (fila com o número). **Marcar como lançada** (uma nota na página dela, ou várias pela
  lista, até 50) pede a prova **opcional**: um texto (até 500 letras) e/ou um print ou PDF (PNG, JPG ou PDF, até 5 MB,
  conferido pelos bytes). A nota vai para **Lançadas** com quem e quando. **Desfazer lançamento** a devolve (a prova fica
  guardada). Eventos `REVALLE_INVOICE_LAUNCHED` e `REVALLE_INVOICE_LAUNCH_UNDONE`, fora do PDF.
- A prova abre em `/notas-fiscais/<id>/prova/<proofId>`, com o mesmo acesso da página da nota.
- O Financeiro lança só as notas das revendas dele. A Contabilidade vê as filas e o lançamento, sem ações. Para os
  demais, os filtros do lançamento são ignorados e a etapa não aparece.
- **Boletos por vencimento:** notas com a forma Boleto, enviadas e vivas, com o vencimento a partir de 30 dias atrás (ou
  sem vencimento), do mais próximo ao mais distante. Vencido em vermelho, até 3 dias em âmbar.
- A nova versão (Corrigir conta ou centro) herda a forma e o vencimento, mas não o lançamento: volta para "A lançar".
- **Notas de antes da v.61:** na primeira subida, toda nota já aprovada vira "Lançada (antes da v.61)", com a data do
  corte e sem "lançada por". O admin pode voltá-las para "A lançar" em Admin → Contas contábeis (ver `deploy.md`).

### Na planilha

34 colunas. As 6 últimas: `forma_pagamento`, `chave_pix` (mascarada para quem não é do Financeiro nem admin),
`vencimento`, `lancamento`, `lancada_em` e `lancada_por`.

### Testes

`invoice-payment-launch.test.mjs` (API e navegador) e os testes Vitest de `pix-key`, `payment`, `launch`,
`invoice-data`, `boleto-match` e `export-csv`. v.62: `pix-visibility.test.ts` (chave por perfil e por nota) e, em
`invoice-unit-per-note.test.mjs`, a chave por revenda no envio com duas revendas.

## 14. Titular da chave PIX e chave por fornecedor (v.65)

O fornecedor da nota é o CNPJ do emitente lido da chave de acesso (a do texto do PDF ou a lida pela IA). Emitente pessoa
física (`000` + CPF) ou nota sem chave de acesso de 44 dígitos (como a NFS-e) ficam **sem CNPJ lido**. As regras estão em
`packages/lib/revalle/invoice/pix-holder.ts`; a conferência no servidor, em
`packages/lib/server-only/revalle/invoice/supplier-pix.ts`.

### O alerta

| Chave PIX | Resultado | Nível |
|---|---|---|
| CNPJ igual ao do fornecedor | (sem alerta) | — |
| CNPJ com a mesma raiz (8 primeiros dígitos) | "Chave de outra filial do mesmo fornecedor (CNPJ …)." | leve |
| CNPJ de outra raiz | "A chave PIX é de outro CNPJ (…) e a nota é do fornecedor …" | **forte** |
| CPF | "Chave de pessoa física (CPF …) numa nota de empresa (fornecedor …)." | **forte** |
| E-mail, telefone ou aleatória | "O sistema não consegue conferir o titular desta chave (…)." | informa |
| Fornecedor sem CNPJ lido | "Fornecedor sem CNPJ lido; confira o titular da chave PIX." | informa |

- Aparece para quem envia, no diálogo de envio (sem barrar o envio), e para o Financeiro na página da nota e nos diálogos
  de aprovação e correção.
- A mensagem é montada com a chave que a pessoa pode ver: para quem vê a chave mascarada (v.62), o CNPJ da chave sai
  mascarado também.
- **Alerta forte:** aprovar (e "Definir e aprovar", e a correção de conta ou centro de uma nota só) exige a caixa
  **Conferi o titular da chave PIX** (`pixHolderChecked`; sem ela, 400 `PIX_HOLDER_CHECK_REQUIRED`). A conferência fica
  na nota (`pixHolderChecked{At,ById,ByName,Key}`) e no histórico (`REVALLE_INVOICE_PIX_HOLDER_CHECKED`, fora do PDF). Ela
  vale para a chave conferida: se a chave mudar, a próxima aprovação pede de novo. Se a forma ou a chave mudar no meio
  da aprovação, ela é recusada e a página pede para atualizar.

### A chave guardada por fornecedor

- Guardada **só quando o Financeiro aprova** uma nota PIX com CNPJ lido, e só se o alerta não for forte ou se a
  conferência foi marcada. Uma chave por CNPJ (`RevalleSupplierPixKey`): a mais recente aprovada vale. O envio nunca
  guarda nada; a correção de conta ou centro também não.
- No rascunho de uma nota desse fornecedor, o diálogo de envio oferece **Usar a chave PIX já aprovada deste fornecedor
  (CNPJ ••••0181, aprovada em dd/mm)**. O servidor copia a chave (`useSupplierPixKey`); quem envia vê a chave mascarada,
  mesmo no rascunho (`pixKeyFromSupplier`). O admin e o Financeiro da revenda veem inteira. **Digitar outra chave** desfaz
  a cópia.
- Com uma chave diferente da guardada, o Financeiro vê "Chave diferente da última aprovada para este fornecedor".
- **Admin → Contas contábeis → Chaves PIX por fornecedor:** a lista (até 500, da aprovação mais recente), com a chave
  inteira, a nota de origem e quem aprovou, e **Apagar**.

### Troca da chave depois da aprovação (v.66)

- No editor da forma de pagamento (Financeiro, nota já enviada), o alerta do titular aparece para a chave digitada.
- Na nota **já aprovada** (`approvedAt`), se a chave gravada fica com alerta forte sem conferência desta chave, salvar
  exige **Conferi o titular da chave PIX** (`pixHolderChecked`; sem ela, 400 `PIX_HOLDER_CHECK_REQUIRED` e nada muda).
  A conferência é gravada na nota e no histórico na mesma transação da troca, com o envio travado (a aprovação trava a
  mesma linha e só grava se a chave for a que ela leu). Trocar a chave digitada desmarca a caixa.
- Na nota ainda não aprovada, a troca é livre; a aprovação pede a conferência.
- A troca nunca guarda a chave do fornecedor. "Usar a chave PIX já aprovada" depois do envio é recusado.

### Limites conhecidos

- NFS-e sem chave de acesso não tem CNPJ lido: só o aviso "confira o titular", sem exigir a conferência.

### Testes

`invoice-pix-holder.test.mjs` (os quatro casos no rascunho, a recusa sem a conferência, o histórico, a chave guardada,
"usar a chave aprovada" mascarada, a filial, o admin e as Novidades) e o Vitest de `pix-holder.test.ts`,
`pix-visibility.test.ts` e `release-notes.test.ts`. O `trpcAs` dos testes manda `pixHolderChecked: true` na aprovação e na
correção quando o teste não diz nada (o `TEST_PIX_KEY` é de outro CNPJ que os emitentes sorteados).
