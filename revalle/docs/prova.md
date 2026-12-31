# RevSign — prova da assinatura: carimbo, certificado e `/verificar`

Para quem: RH, jurídico, auditoria e o time de TI da Revalle. Não precisa saber programar.

Resumo: todo PDF assinado pelo RevSign sai com três provas.

1. Um **carimbo** de texto no lugar de cada assinatura.
2. Um **certificado de assinatura**: páginas anexadas no fim do PDF, com os dados de cada pessoa.
3. A página pública **`/verificar`**: qualquer pessoa digita o código do carimbo e confere o documento.

O PDF final também é **selado** com o certificado digital da Revalle. O selo é o que garante que nada foi alterado depois; ver `certificado.md`.

## 1. O carimbo

Cada campo de assinatura do documento recebe a logo do RevSign, à esquerda, e estas 5 linhas (formato da v.74):

```
Assinado eletronicamente por
FULANO DE TAL DA SILVA
CPF ***.456.789-** | 29/10/2026 14:32
Código de verificação: 7KQ2-M9XA
Confira em assinatura.revalle.com.br/verificar
```

| Linha | O que é |
|---|---|
| `Assinado eletronicamente por` | Para quem aprova, `Aprovado eletronicamente por` |
| Nome | Nome da pessoa, em maiúsculas, como está na base de colaboradores no momento da assinatura |
| `CPF ***.456.789-** …` | CPF **mascarado**: só os 6 dígitos do meio aparecem. Se a verificação de identidade estiver desligada, sai `CPF não verificado` |
| `… 29/10/2026 14:32` | Data e hora em que a pessoa concluiu a assinatura, no horário de Brasília |
| `Código de verificação` | Código único daquela assinatura (8 letras e números). É o que se digita no `/verificar` |
| `Confira em …/verificar` | Endereço da página de conferência |

- **Ninguém desenha, digita nem envia imagem (v.74).** O carimbo é a assinatura. Um desenho feito antes da v.74 e não concluído, ou enviado direto pela API, é descartado na conclusão.
- Quem concluiu antes da v.74 com desenho ou nome digitado continua com ele, também numa reselagem: a prova congelada diz o tipo. Nesse caso o carimbo sai sem a logo, ao lado do desenho.
- Documento selado antes da v.74 só ganha o formato novo se for selado de novo.
- Em campo pequeno a letra diminui, até 5 pt. Se ainda não couber, o texto quebra; depois saem a logo e, por último, o endereço. Nome, CPF, data e código ficam sempre.
- A logo é vetorial (`packages/lib/revalle/stamp-logo.ts`, igual a `revalle/brand/logo.svg`; um teste compara as duas).
- O carimbo é desenhado antes da selagem, então também fica protegido pelo selo.
- A logo é a do RevSign. Sem logo nem nome do gov.br.

## 2. O certificado de assinatura

Depois das páginas do documento vêm as páginas **"Certificado de Assinatura"** e, depois delas, o log de auditoria (a lista de eventos).

No topo de cada página do certificado:

- `Horários em horário de Brasília (UTC−3)`: todas as datas do certificado estão no horário de Brasília;
- `SHA-256 do original: <64 letras e números>`: a "impressão digital" do PDF **como foi enviado**, antes de qualquer assinatura. Se alguém tiver uma cópia do original, dá para conferir que é o mesmo arquivo.
- Só em nota fiscal aprovada pelo Financeiro (Fase 6): `Conta contábil: <código> – <nome> · aprovada pelo Financeiro (<nome>) em <dd/MM/aaaa HH:mm> (horário de Brasília)`. O nome da conta é o do momento da aprovação (se a lista de contas for reimportada com outro nome, o certificado não muda); sem o nome de quem aprovou, aparece `Financeiro`.
- Em qualquer nota fiscal que tenha centro de custo (Fase 7): `Centro de custo: <código> – <nome>`, por exemplo `Centro de custo: 101 – Puxada`. Essa linha não depende do Financeiro: sai mesmo em nota que concluiu sem aprovação (as de antes da Fase 6) e vem na linha logo abaixo da conta. O certificado só informa qual é o centro. Ele não diz que a Contabilidade validou, porque a validação pode acontecer depois que o PDF foi selado. Nota sem centro (marcada como nota fiscal depois do envio, ou enviada antes da Fase 7) não tem essa linha.
- Envio com **duas ou mais notas fiscais** (Fase 9): as duas linhas acima aparecem **uma vez por nota**, na ordem dos
  arquivos, com a nota e o arquivo na frente: `Nota 1 de 3 (nf-a.pdf): Conta contábil: 2.1.03 – Fornecedores ·
  aprovada pelo Financeiro (<nome>) em <dd/MM/aaaa HH:mm> (horário de Brasília)` e `Nota 1 de 3 (nf-a.pdf): Centro de
  custo: 101 – Puxada`. Cada nota tem a própria aprovação (quem aprovou aquela nota e quando). O certificado de **cada
  arquivo** do envio (também o do boleto ou do contrato) lista todas as notas. Boleto e outros arquivos não são notas:
  não têm linha. Com uma nota só, as linhas são as de sempre, sem o rótulo.

No rodapé: o **ID do Envelope** (identificador único do documento), um **QR code** que leva à página pública do documento (ver seção 3) e, quando o documento tem prova congelada, a atribuição "IP Geolocation by DB-IP".

Cada pessoa ocupa um bloco com três colunas. Em ordem, para cada uma:

### Coluna "Eventos do Signatário"

| O que aparece | O que significa |
|---|---|
| Nome | Nome cadastrado pelo remetente no documento |
| E-mail | E-mail para onde foi o link de assinatura |
| Papel | `Signatário`, `Aprovador`, `Visualizador` etc. |
| Nível de Autenticação | Como o acesso foi protegido (ex.: autenticação de dois fatores, que é o código por e-mail) |

### Coluna "Assinatura"

| O que aparece | O que significa |
|---|---|
| Caixa verde | `Assinado eletronicamente (carimbo)`. Em assinatura anterior à v.74, o desenho ou o nome digitado, se houver |
| ID da Assinatura | Identificador interno do campo assinado |
| Endereço IP | Endereço de internet de onde a pessoa concluiu |
| Dispositivo | Sistema e navegador usados, ex.: `Android 14 · Chrome 130` |

### Coluna "Detalhes"

| Linha | O que significa | De onde vem |
|---|---|---|
| Enviado | Quando o documento foi enviado para a pessoa | Log do documento |
| Visualizado | Quando ela abriu o documento pela primeira vez (`Desconhecido` se ela nunca abriu a tela, por exemplo quando assina por integração) | Log do documento |
| Assinou em (ou Aprovou em, Visualizou em, Preencheu em) | Quando concluiu, conforme o papel | Prova congelada |
| Motivo | `Eu sou um signatário deste documento`; para o próprio remetente, `Eu sou o proprietário deste documento` | Papel |
| CPF | CPF mascarado (`***.456.789-**`), ou `não verificado` | Portão de identidade |
| Matrícula, Cargo, Setor, Unidade, Situação | Dados do RH **no momento da assinatura**. Se o RH mudar depois, o certificado não muda. `—` quando a base não tinha o dado | Base de colaboradores, congelada |
| Verificação | Cada forma de confirmação usada, com data e hora (ver abaixo) | Portão e código por e-mail (ou app autenticador) |
| Termo aceito | Versão do termo de assinatura eletrônica e quando foi aceito, ex.: `Versão 1 em 29/10/2026 14:30` | Portão |
| Ordem de assinatura | Só em documento com ordem definida: a posição da pessoa, ex.: `2º de 3`. Pessoas de um mesmo grupo (podem assinar em qualquer ordem entre si) têm a mesma posição | Ordem do documento |
| Localização aproximada (IP) | Cidade/UF e país estimados pelo endereço IP, ex.: `Juazeiro/BA, Brasil`. A consulta é feita numa base dentro do próprio servidor; o IP não é enviado a ninguém. `não identificada` quando não dá para saber (rede interna, IP de teste) | Base DB-IP offline |
| Localização do aparelho | Latitude, longitude e precisão, ex.: `-9,4167, -40,5033 (±25 m)`, **se a pessoa autorizou** no navegador. Senão: `não autorizada` (recusou), `indisponível` (o aparelho não respondeu a tempo, ou a assinatura foi feita dentro de outro site, onde o navegador não deixa perguntar) ou `não solicitada` (nada foi pedido: quem só visualiza ou recebe cópia não passa pelo termo, então a localização do aparelho nunca é pedida a essas pessoas) | Navegador, opcional |
| Assinatura visual | `imagem (desenho/arquivo)`, `texto digitado` ou `somente carimbo` (sempre este, a partir da v.74). Só para quem assina | Prova congelada |
| Conta contábil vista ao assinar | Só em nota fiscal (Fase 6): o número da conta contábil que a pessoa viu na tela ao assinar | Prova congelada |
| Centro de custo visto ao assinar | Só em nota fiscal com centro (Fase 7): o número do centro de custo (101, 201, 301, 401 ou 501) que a pessoa viu na tela ao assinar, com ou sem conta contábil (numa nota fiscal sem conta, a tela mostra `Nota fiscal · Centro de custo: 101 – Puxada`). Vale a mesma regra da conta: só aparece se a página de assinatura mostrou esse centro. Quem assina sem abrir a página do RevSign (como pelo embed), ou com a página aberta antes de o centro ser definido, fica sem a linha | Prova congelada |
| Conta contábil vista ao assinar (nota 1 de 3) | Envio com 2+ notas (Fase 9): no lugar da linha sem rótulo, uma por nota, com a conta que a pessoa viu **naquela nota** (a tela de assinatura mostra, em cada documento de nota, a conta e o centro dele). Mesma regra: só o que a página mostrou e ainda era o atual na hora de assinar | Prova congelada |
| Centro de custo visto ao assinar (nota 1 de 3) | Envio com 2+ notas (Fase 9): uma por nota, como a linha de cima, com o centro visto naquela nota | Prova congelada |
| Código de verificação | O mesmo código do carimbo | Prova congelada |

As formas de **Verificação**:

| Texto | O que significa |
|---|---|
| Link por e-mail | Abriu o link pessoal que chegou no e-mail dele |
| Código por e-mail | Digitou o código de 6 dígitos enviado ao e-mail dele para concluir |
| Assinatura confirmada pelo app autenticador | Concluiu com o código do app autenticador da própria conta, no lugar do código por e-mail (desde a v.26, ver `unidades-e-acesso.md`, "Autenticador na assinatura") |
| Confirmação de colaborador | Digitou CPF e data de nascimento, que conferiram com a base, e confirmou "Sim, sou eu". No e-mail da empresa, só na primeira assinatura desse e-mail; no e-mail de fora da empresa (e no termo do Patrimônio), em toda assinatura |
| Vínculo de colaborador já confirmado | O e-mail já tinha sido ligado ao CPF numa assinatura anterior (ou pela base de RH), então não precisou digitar de novo |
| E-mail externo à empresa | O documento foi assinado por um e-mail de fora dos domínios da empresa (pessoal, por exemplo). Aparece sem horário, depois dos outros fatores. Quem assina assim sempre confirma CPF e data de nascimento (desde 16/11/2026) |

Destinatário de documento assinado antes da Fase 4 não tem prova congelada: o bloco dele fica igual ao do Documenso original, sem as linhas acima.

## 3. Como conferir um documento no `/verificar`

1. Abra `https://assinatura.revalle.com.br/verificar` (em homologação, o endereço de homologação).
2. Digite o **código de verificação** de qualquer carimbo do documento. Maiúsculas, minúsculas e o hífen tanto faz.
3. A página mostra:
   - o título do documento;
   - a situação: `Concluído em <data>`, `Recusado em <data>` ou `Em andamento`;
   - **Participantes**: nome (o da base de RH; sem ele, por exemplo para quem só visualiza, o nome cadastrado no documento), CPF mascarado e a data em que cada um assinou (ou aprovou, visualizou…);
   - em nota fiscal (Fase 6): a conta contábil e a aprovação do Financeiro (quem e quando), ou `Aguardando aprovação do Financeiro`. Se a conta foi trocada, a versão antiga mostra `Substituído por uma nova versão em <data> (conta contábil alterada)`; se o Financeiro corrigiu o centro de custo (Fase 7; até a v.40 era a Contabilidade), `Substituído por uma nova versão em <data> (centro de custo corrigido)`. Nada da nova versão aparece (ela tem os próprios códigos);
   - em nota fiscal com centro de custo (Fase 7): `Centro de custo: <código> – <nome>`, no mesmo quadro da nota fiscal, com ou sem passagem pelo Financeiro. É o centro daquela versão do documento; a página não diz quem conferiu o centro. Corrigir o centro cria uma nova versão que todos assinam de novo: a prova de cada versão guarda o centro que a pessoa viu naquela versão;
   - envio com **duas ou mais notas fiscais** (Fase 9): um quadro **por nota**, com o título `Nota 1 de 3 · nf-a.pdf`, a conta, a aprovação daquela nota (ou `Aguardando aprovação do Financeiro`, se ela ainda não foi aprovada) e o centro. Boleto e outros arquivos não têm quadro. Na versão substituída, a frase diz em qual nota foi a mudança: `Substituído por uma nova versão em <data> (conta contábil alterada na nota 2 de 3)` ou `(centro de custo corrigido na nota 3 de 3)`;
   - **SHA-256 do documento final** (só quando concluído). Se o documento foi **reselado** (ex.: troca do certificado da empresa), aparecem também as **versões seladas anteriores**, cada uma com a data da selagem.
4. Para saber se o PDF que você tem nas mãos é o mesmo que foi assinado, vá em **"Conferir um arquivo"** (aparece quando o documento já foi concluído) e escolha o PDF. A conta é feita no seu próprio navegador: o arquivo **não é enviado** para lugar nenhum. Resultado:
   - `Este arquivo confere com a versão selada em <data> (horário de Brasília).`: é um PDF final selado deste documento, sem nenhuma alteração;
   - se, além disso, aparecer `Existe uma versão selada mais recente deste documento, de <data>`: a cópia é legítima, mas o documento foi reselado depois (o selo digital foi refeito, por exemplo na troca do certificado da empresa). As assinaturas são as mesmas; quem precisar da versão atual pode baixá-la de novo;
   - `Este arquivo é diferente do documento assinado.`: o arquivo não confere com nenhuma versão selada: foi alterado, é uma versão de antes da conclusão ou é outro documento.

A conta e o centro de custo também são escritos, em azul, na página da nota do PDF final (acima do carimbo da primeira assinatura); isso não faz parte da prova congelada nem do `/verificar`, e o SHA-256 do original não muda (ver `notas-fiscais.md`, "A conta e o centro de custo no PDF final").

**Nota cancelada pelo Financeiro (v.41).** O cancelamento não muda a prova congelada: o certificado e as assinaturas continuam como estavam, o PDF e o histórico ficam. O `/verificar` passa a dizer "Esta nota foi cancelada pelo Financeiro em <data> (horário de Brasília).", em vermelho, e deixa de mostrar a nota como autêntica ou "em andamento"; o motivo e quem cancelou não aparecem nessa página pública (só no histórico e na página da nota, para o Financeiro). Ver `notas-fiscais.md`, "Cancelar nota".

O que **não** aparece no `/verificar`, de propósito: e-mail, IP, aparelho, localização, CPF completo e o conteúdo do documento.

- Código errado ou de documento excluído/cancelado: `Código não encontrado.` (sem dizer mais nada).
- São no máximo 30 consultas a cada 15 minutos por endereço de internet (no IPv6, por rede `/64`, que costuma ser a de uma mesma casa ou empresa).

Outras formas de conferir:

- O selo digital pode ser conferido em qualquer leitor de PDF (painel de assinaturas do Adobe Reader) e, com o e-CNPJ de produção, no verificador do ITI (`certificado.md`).
- O QR code do certificado abre a página pública do documento no RevSign: título, quantidade de participantes, data de conclusão e o botão para baixar o PDF final.

## 4. Aceite da Fase 4 (para TI)

O aceite automatizado é o teste `scripts/revalle/tests/acceptance-f4.test.mjs`. Ele faz o que a spec pede (§7.3, "Aceite"): um documento com **três signatários em ordem**, incluindo o próprio remetente, e confere no PDF final cada linha do certificado e o carimbo de cada um.

### O que o teste faz

1. O remetente (conta com e-mail `@revalle.com.br`) cria um documento com ordem de assinatura e três signatários:
   1. ele mesmo, já com e-mail vinculado ao CPF: passa pelo vínculo;
   2. um colaborador com e-mail já vinculado (o vínculo é feito antes, no próprio teste, com um documento descartável);
   3. um colaborador assinando pela primeira vez: CPF + data de nascimento e "Sim, sou eu".
2. Antes da vez dele, o 3º tenta assinar: a página manda esperar e a conclusão é recusada.
3. Cada um passa pelo portão, abre o documento e conclui com o código do e-mail (lido no Mailpit). O 2º manda um desenho pela API, que a conclusão descarta. Localização do aparelho: o 1º autoriza, o 2º recusa, o 3º não envia.
4. No PDF final:
   - o carimbo de cada um, na área do próprio campo, com as 5 linhas e o CPF mascarado;
   - no certificado, cada linha da tabela acima com o valor esperado (dados do RH da base, fatores e horários, termo, ordem `1º de 3`/`2º de 3`/`3º de 3`, local por IP, `não autorizada`, `não solicitada`, `somente carimbo`, IP e aparelho);
   - `SHA-256 do original` igual ao do banco e ao do arquivo original;
   - nenhum CPF completo, nem no PDF nem no `/verificar`.
5. No `/verificar`, com cada um dos três códigos: `Concluído em`, os três participantes e o SHA-256 final, igual ao do PDF baixado.
6. Selagem: `verify-signed-pdf.sh` (assinatura íntegra e cobrindo o documento todo) e `inspect-pdf-signature.sh` (`DocMDP: P=2` e a política PAdES AD-RB v1.3).

### Como rodar

Pré-requisitos e variáveis: `testes.md`, seção "Aceite da Fase 4". Em resumo:

1. Stack local no ar com a imagem atual e os colaboradores fictícios do aceite carregados.
2. Token de API do remetente. Desde a Fase 7, só o ADMIN cria token: em homologação o remetente é o rsadmin, que é ADMIN e cria o token em **Configurações do time → Tokens de API**. Para uma conta comum, veja `testes.md`, seção "O que precisa estar de pé", item 4.
3. Rodar a suíte inteira (o aceite faz parte dela), o smoke e o `verify-signed-pdf.sh`.

Resultado esperado: `fail 0`. Confira também que o aceite não aparece como `skipped`; sem o token do remetente ele é pulado.
