# Contratos para colaboradores (v.22)

Para quem: administradores do RevSign. Serve quando a empresa tem **um contrato que todos os colaboradores precisam
assinar**. O representante da empresa assina primeiro; depois cada colaborador recebe por e-mail o seu próprio
documento, já com a assinatura do representante, e assina **sem precisar de conta**.

**Administradores do sistema** veem e usam a página. No menu lateral, o item é **Contratos para colaboradores**
(logo abaixo de Notas fiscais). Desde a v.40, o admin também pode liberar um contrato para **times** (veja "Times que
acompanham"): quem está num desses times vê o item **Contratos**, só com os contratos liberados. Os outros não veem o
item, e o endereço da página manda de volta para o início.

A página substituiu as telas da v.21 (modelo, envio em massa por planilha e quadro "Envio para colaboradores"), que
foram removidas. Contratos criados na v.21 continuam funcionando: aparecem na lista com a marca "versão anterior" e só
permitem **Baixar situação**.

## Criar um contrato (assistente)

Clique em **Novo contrato**. A tela tem 3 passos e, no fim, **Revisar e enviar**.

### 1. Contrato
- **Título**, por exemplo "Termo de confidencialidade 2026".
- **PDF** (até **10 MB**) ou, desde a v.37, **Word** (`.docx`, até **5 MB**): veja "Contrato em Word (v.37)" abaixo.
- Dois quadros para arrastar até o lugar certo no PDF: **Assinatura do representante** (azul) e **Assinatura do
  colaborador** (verde). Cada um começa na última página e pode mudar de página. **Os dois são obrigatórios.**
- Pelo teclado: setas movem o quadro, Shift + setas mudam o tamanho. O quadro nunca sai da página.
- No celular a tela pede uma tela maior para posicionar os quadros.
- Desde a v.36, um terceiro quadro, **opcional**: **Nome do colaborador** (roxo). Começa desligado; o botão **Adicionar o
  nome do colaborador** põe o quadro logo abaixo do verde e **Tirar** o remove. Ele se move, muda de tamanho e de página
  como os outros (mouse e teclado) e pode ser mais baixo que os de assinatura, para cobrir só a linha do nome.
  - Para que serve: quando o PDF já traz um nome impresso embaixo da linha de assinatura do colaborador (por exemplo, o
    de quem serviu de modelo). Ponha o quadro em cima desse nome.
  - No **documento de cada colaborador**, um retângulo **branco** cobre tudo o que estiver dentro do quadro e o nome
    dele é escrito ali em **maiúsculas**, preto, centralizado, numa linha só, com a maior letra que couber (nome comprido
    fica com a letra menor). Vale o **nome do RH**, o mesmo da prévia; se ele estiver vazio, o da planilha. Se os dois
    estiverem vazios, o quadro fica só com o fundo branco (sem nome). A letra é a Inter em negrito (com acentos), como o nome impresso costuma ser, de no máximo 12 pt: o quadro alto não vira manchete.
  - O quadro cai no mesmo lugar que aparece na tela, também em PDF com margem de página deslocada ou recortada (a área
    visível é a que a prévia mostra).
  - Antes de criar os documentos, o sistema testa o nome no PDF uma vez: se a fonte não carregar, nenhum documento é
    marcado como "Falhou"; a criação tenta de novo sozinha.
  - **O texto impresso continua no arquivo**, por baixo do retângulo: some da tela e da impressão, mas ainda aparece se
    alguém selecionar e copiar o texto do PDF. Se o resto do contrato traz dados de outra pessoa (num parágrafo, por
    exemplo), eles continuam lá: o quadro só troca o nome.
  - O **documento do representante não muda** (ele assina o PDF original). Contratos já enviados e os da v.21 também não.

### Contrato em Word (v.37)
- Escreva no Word os campos entre chaves duplas, onde os dados de cada pessoa entram: `{{NOME}}`, `{{CPF}}`, `{{RG}}`,
  `{{ENDEREÇO}}`, `{{NÚMERO}}`, `{{BAIRRO}}`, `{{CIDADE}}`, `{{UF}}`, `{{CEP}}`... O texto se ajusta sozinho (nada de
  quadro de tamanho fixo). A formatação do campo (negrito, fonte) é a da primeira letra dele.
- De onde vem cada campo:
  - `{{NOME}}`: o **nome do RH** (o mesmo da prévia).
  - `{{CPF}}`: o CPF da lista, no formato `000.000.000-00`. `{{EMAIL}}`: o e-mail da lista.
  - Os outros: das **planilhas de dados** do passo 3. O nome do campo é o **título da coluna**, sem diferença de
    maiúsculas, acentos, espaços, `_`, `-` e `.` (`{{NÚMERO}}` acha a coluna "Numero"; `{{UF END}}` acha "UF End").
  - Campo que pode ficar vazio leva `?` no fim: `{{COMPLEMENTO?}}`. Sem `?`, a pessoa com o campo vazio fica com erro
    ("Falta COMPLEMENTO") e não recebe o contrato.
- Ao subir, o sistema converte o Word em PDF (serviço **Gotenberg**) e mostra a prévia com os campos à mostra e a lista
  **Campos do Word**. É **esse PDF, com os campos**, que o representante assina: ele assina o modelo uma vez.
- Os quadros **azul** e **verde** são desenhados como no PDF. **Desenhe-os fora do texto que muda** de pessoa para pessoa
  (por exemplo, acima da linha de assinatura, e não em cima do `{{NOME}}` impresso embaixo dela). O quadro roxo do nome
  não aparece: o nome vem do `{{NOME}}`.
- Deixe **espaço livre antes das assinaturas** no Word: um endereço longo empurra o texto para baixo.
- **Fontes:** Arial, Times New Roman, Calibri e Cambria saem com as mesmas medidas. Outras saem com uma parecida.
- `.doc` antigo não é aceito: no Word, **Salvar como → .docx**.

### Dados da empresa (v.42)
- Quatro campos vêm do sistema, pela **revenda do colaborador na base do RH** (a unidade dele, achada pelo CPF), e não
  das planilhas de dados nem de quem envia:
  - `{{EMPRESA}}`: a razão social.
  - `{{CNPJ EMPRESA}}`: o CNPJ.
  - `{{ENDEREÇO EMPRESA}}`: o endereço da sede, com cidade e CEP.
  - `{{CIDADE EMPRESA}}`: a cidade/UF (para o local e a data).
- Os dados das 7 revendas estão no código (`packages/lib/revalle/unit-companies.ts`), copiados dos termos do DP. Não há
  tela para mudar: endereço novo é uma nova versão do RevSign. A razão social de Ribeira do Pombal e Paulo Afonso segue
  a da Receita ("...DA BAHIA LTDA", v.43): os termos do DP traziam "LTD", cortado em 40 letras. Onde os termos
  traziam o número "0", a tabela usa "S/N" (sem número, v.44); o resto dos endereços fica como nos termos do DP.

  | Unidade | Código no RH | Empresa | CNPJ | Endereço da sede | Cidade |
  |---|---|---|---|---|---|
  | Juazeiro | RV-JZ | REVENDA VALLE DA INTEGRAÇÃO LTDA | 04.690.106/0001-15 | 01, S/N, DISTRITO INDUSTRIAL, JUAZEIRO/BA, CEP: 48909-733 | JUAZEIRO/BA |
  | Bonfim | RV-BF | REVENDA VALLE DA INTEGRAÇÃO LTDA | 04.690.106/0003-87 | LOMANTO JUNIOR, 230, BR 407, SENHOR DO BONFIM/BA, CEP: 48970-000 | SENHOR DO BONFIM/BA |
  | Alagoinhas | RV-AL | REVENDA REVALLE AGRESTE DA BAHIA LTDA | 54.677.520/0001-62 | GOVERNADOR MARIO COVAS, 21, DISTRITO INDUSTRIAL, ALAGOINHAS/BA, CEP: 48008-280 | ALAGOINHAS/BA |
  | Serrinha | RV-SE | REVENDA REVALLE AGRESTE DA BAHIA LTDA | 54.677.520/0002-43 | LOMANTO JUNIOR VARGENS, S/N, VAQUEJADA, SERRINHA/BA, CEP: 48700-000 | SERRINHA/BA |
  | Ribeira do Pombal | RV-RP | REVENDA REVALLE DO NORDESTE DA BAHIA LTDA | 28.098.474/0001-37 | EDVAL CALAZANS DE MACEDO, 363, ZONA NORTE, RIBEIRA DO POMBAL/BA, CEP: 48400-000 | RIBEIRA DO POMBAL/BA |
  | Paulo Afonso | RV-PA | REVENDA REVALLE DO NORDESTE DA BAHIA LTDA | 28.098.474/0002-18 | 423, S/N, TANCREDO NEVES II, PAULO AFONSO/BA, CEP: 48609-275 | PAULO AFONSO/BA |
  | Petrolina | RV-PE | BEIRA RIO REVENDA DE BEBIDAS LTDA | 07.717.961/0001-60 | AV MARIO RODRIGUES COELHO, 99, COHAB MASSANGANO, PETROLINA/PE, CEP: 56310-780 | PETROLINA/PE |

- Como a revenda de cada pessoa é achada, a partir da unidade dela na base do RH (que na base real é um código, como
  "RV-JZ"), nesta ordem:
  1. A **unidade do RevSign ligada** a essa unidade do RH (Admin → Unidades e times → **Unidade no RH**, desde a v.28;
     veja `unidades-e-acesso.md`): vale o nome da unidade, que termina com a cidade ("Juazeiro", "Bonfim", "Ribeira do
     Pombal"...). **Por isso cada uma das 7 unidades precisa estar ligada ao código do RH.**
  2. O **código** no RH: termina com RV-JZ, RV-BF, RV-AL, RV-SE, RV-RP, RV-PA ou RV-PE.
  3. A **cidade** no nome da unidade do RH, como palavra inteira no fim ("Revalle Juazeiro", "Senhor do Bonfim").
     "Juazeiro do Norte" não é Juazeiro.
- Sem acento nem diferença de maiúscula. Se nenhum dos três leva a uma revenda, a pessoa fica com o erro **Revenda do
  RH sem dados da empresa** na prévia e não recebe o contrato. O erro só aparece quando o Word usa algum dos quatro
  campos, e aparece também quando o campo tem `?`: num termo, a empresa não pode ficar em branco.
- Em **Dados para o Word**, esses campos aparecem como "vem da revenda do colaborador (RH)": não precisam de coluna. Uma
  coluna EMPRESA (ou CNPJ EMPRESA...) nas planilhas é ignorada: vale o sistema.
- Os dados da empresa entram na **conferência do layout** (a razão social e o endereço mais longos entre as pessoas
  prontas) e ficam gravados com a linha de cada pessoa no envio: o documento, e cada nova tentativa de criá-lo, usa o que
  a prévia mostrou.

### 2. Representante
- O e-mail de quem assina pela empresa (tem de ser e-mail da empresa). Se o e-mail já tem conta, aparece "Conta: {nome}".
- Ele recebe o contrato **primeiro**. Quem não tem conta precisa criar uma para assinar.

### 3. Colaboradores
- Duas abas: **Colar da planilha** e **Subir arquivo** (`.xlsx` ou `.csv`).
- Colunas **nome**, **e-mail** e **CPF**, **em qualquer ordem**, com ou sem cabeçalho (sem cabeçalho, a ordem é nome,
  e-mail, CPF). CPF com ou sem pontos.
- Até **3.000 linhas**.
- A **prévia** mostra linhas verdes e vermelhas, o nome do RH ao lado do digitado (**vale o nome do RH**), o CPF
  mascarado e o resumo "N prontos · N com erro · N repetidos". Os erros possíveis, com estes textos:
  - **E-mail inválido**
  - **CPF inválido**
  - **CPF não está na base do RH**
  - **Colaborador inativo no RH**
  - **CPF repetido na lista**
  - **E-mail repetido na lista**
- **Só as linhas prontas são enviadas.** Corrija a planilha e cole de novo quando quiser. **Baixar as linhas com erro**
  gera um arquivo com elas.
- Regra do "inativo": a situação do RH que contém *inativ*, *deslig*, *demit*, *rescis* ou *falecid* bloqueia, e também
  o valor falso/0/n/não. Qualquer outra situação conta como ativa.
- **Com Word (v.37)**, aparece **Dados para o Word**:
  - **Escolher planilhas de dados**: uma ou várias (`.xlsx` ou `.csv`), por exemplo as do DP, uma por unidade. A
    primeira aba de cada uma precisa de uma coluna **CPF** nas primeiras 10 linhas (a linha de títulos pode vir depois de
    um título). Elas se juntam à lista **pelo CPF** (CPF salvo como número, sem os zeros da frente, também vale). As
    planilhas são lidas no navegador: só as colunas dos campos vão para o servidor.
  - Cada campo aparece em verde (achou a coluna) ou vermelho ("nenhuma planilha tem a coluna ...").
  - Erros novos na prévia: **Sem dados na planilha de dados** (o CPF não está em nenhuma planilha) e **Falta RG** (o
    campo obrigatório está vazio para essa pessoa). Desde a v.42, também **Revenda do RH sem dados da empresa** (veja
    "Dados da empresa (v.42)").
  - **Conferência do layout**: o sistema monta um exemplo com o **texto mais longo de cada campo** entre as pessoas
    prontas e compara com o modelo. Passa quando, dentro dos dois quadros, o texto é o mesmo do modelo e o que está dos
    quadros para baixo (as linhas de assinatura, os nomes) não mudou de lugar. Se não passa, aparece o motivo (o texto
    entra no quadro azul ou verde, empurrou as linhas de assinatura, ou ganhou página) e o **Continuar** fica bloqueado
    até ajustar o Word ou os quadros. **Ver o exemplo** abre o PDF desse exemplo.
  - `.xls` antigo não é lido: no Excel, **Salvar como → .xlsx**.

### Revisar e enviar
- Resumo: título, páginas, representante, quantos colaboradores, **Nome do colaborador no PDF** ("sim, página N" ou
  "não", v.36; com Word, **Modelo em Word** e o nome do arquivo) e a **estimativa** ("cerca de N horas, X e-mails por hora").
- **Nome do remetente**: o nome que aparece nos e-mails. Padrão **Revalle**.
- **Enviar para o representante** pede confirmação ("Enviar para o representante e, depois que ele assinar, para N
  colaboradores?").

### Rascunhos
- O contrato é salvo como **rascunho** sozinho, a partir do momento em que o PDF foi enviado ("Rascunho salvo").
- Na lista, clique no rascunho para continuar de onde parou.
- Os quadros (também o do nome, ligado ou não) ficam guardados no rascunho, com a posição e a página.
- **A lista de colaboradores não fica guardada** no rascunho (por segurança, para não guardar CPF): ao retomar, cole ou
  suba a lista de novo.
- **Excluir rascunho** apaga o rascunho e o PDF enviado (só rascunho; contrato já enviado não pode ser excluído).

## Depois de enviar

1. O **representante** recebe o contrato primeiro.
2. Quando ele **assina**, a fila dos colaboradores começa **sozinha**. Não há botão de liberar. Com Word (v.37), o PDF de
   cada pessoa é gerado nessa hora: o Word preenchido com os dados dela, conferido contra o modelo (os quadros e as linhas
   de assinatura no mesmo lugar) e com a assinatura e o carimbo do representante copiados do modelo assinado para o
   quadro azul. Se o layout de uma pessoa mudar, só ela fica sem documento (entra em "não puderam receber o documento"; no log, o
   código `WORD_LAYOUT_CHANGED`). Antes da primeira pessoa, o Word é convertido de novo e comparado com o modelo: se não
   sai igual (outra versão do Gotenberg ou das fontes, ou um campo de data do Word perto das assinaturas), a criação para
   sem gastar ninguém (código `WORD_MODEL_CHANGED`). Gotenberg fora do ar (`WORD_CONVERSION_FAILED`) ou desligado
   (`WORD_CONVERSION_OFF`): a criação para e tenta de novo sozinha. Depois de **10 falhas seguidas** (umas 2 horas), quem
   faltava conta como "não puderam receber o documento", para a lista não ficar guardada nem o contrato travado: corrija
   o Gotenberg e envie essas pessoas num contrato novo. Evite campo de data automático do Word no modelo.
3. Se ele **recusar**, o contrato fica **Recusado pelo representante** e nada é enviado aos colaboradores.
4. Se o envio ao representante **falhar** (aparece "Não foi possível enviar para o representante. Tente de novo."), use
   **Reenviar para o representante**. O mesmo botão serve se ele não recebeu o e-mail.

Os documentos saem em **fila**, espaçados: desde a v.34 uma tarefa roda **a cada minuto** e reparte
`NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` pelos 60 minutos da hora (padrão **60 por hora, 1 por minuto**; 1.200 pessoas
levam cerca de 20 horas). O app confere os horários a cada 30 a 35 segundos, então o intervalo entre dois envios varia um
pouco, sem rajadas. Com 30 por hora sai 1 a cada 2 minutos; com 100, 1 ou 2 por minuto. Cada documento
tem até **3 tentativas**; se falhar, fica "Falhou" com o motivo e a fila continua. O ritmo deve respeitar o limite do
SMTP do cPanel (veja `deploy.md`). Se algum documento não puder ser criado, a página avisa quantos colaboradores "não
puderam receber o documento".

## Página de acompanhamento

Abre ao clicar num contrato já enviado.
- **Etapas**: Representante (assinou em tal data), Envio (enviados/total) e Assinaturas, com barra de progresso e "X de
  Y assinaram".
- **Contagens e filtros**: Todos, Na fila, Enviado, Abriu o link (até a v.70,
  "Visualizado"), Assinado, Recusado e Falhou (e, desde a v.46,
  **Encerrado**, e desde a v.47, **E-mail não saiu**, quando há algum).
- **Busca** por nome, e-mail ou CPF. A tabela mostra o CPF **mascarado**. No celular a tabela vira cartões.
- Desde a v.35, cada pessoa mostra também:
  - **Enviado em**: quando o convite saiu da fila.
  - **Abriu em**: a **primeira** vez que a pessoa abriu o link. Vazio se nunca abriu.
  - **Assinou em** ou **Recusou em**, conforme a situação. Vazio se ainda não respondeu.
  - **Reenvios**: quantas vezes o convite foi mandado de novo depois do primeiro (o botão **Reenviar** e os lembretes
    automáticos).
  - Embaixo da situação: **Na fila desde** (quando entrou na fila) ou **Falhou em** (quando falhou), junto do motivo.
- **Ver histórico** por pessoa: a linha do tempo do documento dela, do mais antigo para o mais recente, com data e hora
  (horário de Brasília) e, nos passos feitos pela própria pessoa, o IP e o navegador. Exemplos: "Convite enviado",
  "Lembrete enviado", "Abriu o link", "Aceitou o termo", "Confirmou CPF e data de nascimento", "Pediu o código", "Código
  confirmado", "Código errado", "Assinou", "Recusou: {motivo}", "Documento concluído", "Link bloqueado por segurança". No
  celular, o histórico abre em tela cheia. O topo repete "Abriu em" e "Reenvios", pela mesma regra da tabela.
  - **Só metadados.** Nos passos nunca aparece o que foi escrito ou desenhado nos campos, o código, o CPF, a data de
    nascimento, tokens ou links de assinatura. O topo mostra o CPF mascarado, como a tabela.
  - Ficam fora a montagem do documento pela empresa (criação, campos, envio do documento), os eventos do representante
    (estão no documento dele), o comprovante de envio (repete o "Convite enviado") e a troca do nome pelo do RH. Várias
    visualizações seguidas do documento contam como uma; outra só aparece 30 minutos depois da última mostrada ("Abriu o
    documento de novo"). Se a pessoa abriu o documento mais de 1.000 vezes, as visualizações mais recentes ficam de fora
    e a tela avisa; os outros passos aparecem sempre todos.
  - A cópia do documento concluído enviada ao dono não entra (não é um e-mail da pessoa).
  - Só o administrador do sistema (ou um time que acompanha o contrato, v.40) vê, e só de uma pessoa daquele contrato.
- **Centro de custo** (v.72): coluna na tabela (e no cartão, no celular) e filtro, que soma com a busca e a situação.
  - É o **departamento** da ficha no Sólides, por inteiro ("[JUAZEIRO] - Entrega"): a API do Sólides não tem um campo
    "centro de custo". Na base antiga do RH (sem o token do Sólides), é o setor.
  - É lido na hora, pelo CPF: vale o departamento de agora, não o do dia do envio.
  - As opções são só os centros das pessoas do contrato, com a quantidade. **Sem centro de custo** junta quem está sem
    departamento, fora da base do RH ou sem CPF na fila (contratos da v.21).
  - Com o filtro, as contagens dos botões de situação são só daquele centro. As etapas e a barra do topo continuam as do
    contrato inteiro.
  - Com o RH fora do ar, a lista aparece com "—" e sem o filtro.
- **Reenviar** por pessoa (para quem já recebeu o convite e ainda não assinou): no máximo **1 vez a cada 10 minutos**
  por pessoa.
- **Pausar envio** e **Retomar envio**, com confirmação. A fila para e volta de onde parou.
- **Baixar situação**: arquivo `.csv` (separado por ponto e vírgula, abre no Excel) com as colunas nome; e-mail; **CPF
  mascarado**; situação; entrou na fila em; enviado em; abriu em; assinou em; recusou em; reenvios; falhou em; motivo da
  falha (v.35); centro de custo (v.72). Contratos da
  versão anterior também baixam, com as colunas que tiverem (sem CPF).
- **Ver assinado** e **Baixar assinados (.zip)** (v.45): veja "Contratos assinados (v.45)".
- **Encerrar contrato** (v.46, só o admin): veja "Encerrar contrato (v.46)".
- A página **se atualiza sozinha a cada 30 segundos** (enquanto a aba está visível).

## Times que acompanham (v.40)

Para o time que cobra as assinaturas (por exemplo, o **Departamento Pessoal**) acompanhar um contrato sem ser admin.
- Na página de um contrato **já enviado**, o bloco **Times que acompanham** mostra os times liberados ("só os
  administradores", sem nenhum). O admin clica em **Escolher times**, marca os **times padrão** (a lista de **Admin →
  Unidades e times**) e **Salvar**. Rascunho não tem esse bloco.
- Liberar um time vale para **todas as unidades**: quem está no Departamento Pessoal de qualquer unidade vê o contrato.
- Quem está num time liberado vê **Contratos** no menu lateral, com **só** os contratos liberados ao time dele (nunca
  rascunhos, nem os outros contratos), e sem **Novo contrato**.
- Na página do contrato, o time faz **o mesmo acompanhamento do admin**: contagens, filtros, busca, a tabela com nome,
  e-mail e CPF mascarado de todas as unidades, **Ver histórico**, **Reenviar**, **Reenviar para o representante**,
  **Pausar/Retomar envio** e **Baixar situação**. Ele vê quais times acompanham, mas não muda.
- **Só o admin** cria contrato, mexe em rascunho e escolhe os times. Desmarcar um time tira o acesso na hora.
- Quem é admin ou gerente da organização de uma unidade conta como membro de todos os times dela (regra do Documenso) e
  também vê os contratos liberados a qualquer time.
- Rotas: `revalle.collaboratorContract.page.setTrackingTeams` (admin); `list`, `get`, `rows`, `history`, `resend`,
  `resendRepresentative`, `setPaused` e `exportCsv` aceitam admin ou time que acompanha o contrato (403 para os outros).
  Tabela `RevalleCollaboratorContractTeam` (contrato + time padrão + quem liberou).

## Contratos assinados (v.45)

Para quem cobra as assinaturas ter os contratos assinados à mão, sem abrir documento por documento.
- **Ver assinado**: na tabela (e no cartão, no celular), a pessoa cujo documento está **concluído** (ela assinou e o PDF
  foi selado) ganha o botão **Ver assinado**. Ele abre o PDF assinado dela numa **aba nova**, com o nome dela como nome
  do arquivo. Na fila, enviado, visualizado, recusado e falhou não têm o botão (e o endereço dá 404).
- **Baixar assinados (.zip)**: ao lado de **Baixar situação**. Abre o quadro **Baixar contratos assinados**, com a lista
  **Todas as unidades (uma pasta por unidade)** e uma linha por unidade que tem assinados, com quantos ("Juazeiro
  (312)"). Sem ninguém assinado, o botão fica desligado ("Ninguém assinou ainda.").
  - Dentro do .zip: `<Unidade>/<Nome do colaborador>.pdf`, sempre com a pasta da unidade (também no .zip de uma unidade
    só). O nome é o do documento (o do RH); os caracteres que o Windows não aceita (`\ / : * ? " < > |`) viram espaço, o
    nome fica com até 100 letras e, repetido na mesma pasta, ganha " (2)", " (3)". Nunca há CPF, e-mail ou código no nome.
  - Nome do .zip: `assinados-<título>-<unidade ou todas>-<AAAA-MM-DD>.zip` (data de Brasília).
  - O .zip sai **aos poucos**, um PDF por vez, sem compactar de novo (o PDF já é compactado): o servidor nunca monta o
    arquivo inteiro na memória. Com muitas pessoas, o download leva alguns minutos.
  - Se falhar, aparece "Não foi possível baixar os assinados".
- **A unidade de cada pessoa** sai da **base do RH, pelo CPF**, na hora de contar e de baixar (uma consulta para todos,
  em blocos de 500), nesta ordem:
  1. o nome da **unidade do RevSign ligada** à unidade do RH dela (Admin → Unidades e times → **Unidade no RH**, v.28);
  2. a **revenda** pelo código ("RV-JZ") ou pela cidade no nome da unidade do RH, com o nome da unidade (Juazeiro, Bonfim,
     Petrolina, Ribeira do Pombal, Paulo Afonso, Alagoinhas ou Serrinha), a mesma regra de "Dados da empresa (v.42)";
  3. a unidade do RH como está;
  4. **Sem unidade** (CPF fora da base, unidade vazia ou contrato da versão anterior, sem CPF).
  Com mais de uma linha no RH, vale a ativa com unidade. A contagem do quadro e o .zip usam a mesma regra: os números
  batem. Quem mudou de unidade no RH depois de assinar aparece na unidade nova.
- **Quem pode**: o administrador e quem está num **time que acompanha** o contrato (v.40), os mesmos que abrem a página.
  Os outros recebem 403, também quem acompanha outro contrato. Rascunho não tem nada para ver nem baixar.
- **Dados pessoais**: a tabela continua com o CPF mascarado, mas **o PDF traz os dados completos da pessoa** (CPF, RG,
  endereço, tudo o que o contrato tem), como ela assinou. Foi escolha do dono do produto: quem acompanha o contrato
  precisa do documento assinado. O quadro do .zip avisa para guardar o arquivo com cuidado.
- **Registro**: cada **Ver assinado** e cada **.zip** ficam em **Admin → Acessos ao conteúdo** (v.33), gravados **antes**
  de o arquivo ser lido (sem registro, nada sai): quem, quando, o IP, o documento da pessoa ("Abriu o documento") ou, no
  .zip ("Baixou o documento"), o contrato, a unidade escolhida (ou "todas as unidades") e quantos arquivos. Nunca CPF,
  data de nascimento, código, token ou o conteúdo. Pedidos recusados (403, 404) não ficam.
- Rotas: `GET /contratos-colaboradores/:id/assinados/:queueId` (o PDF, `inline`, sem cache) e
  `GET /contratos-colaboradores/:id/assinados-zip?unidade=<nome>` (sem `unidade`, todas; sem diferença de acento e
  maiúsculas), e `revalle.collaboratorContract.page.signedUnits` (as unidades e as contagens). Código em
  `packages/lib/server-only/revalle/collaborator-contract/signed-{documents,files}.ts`.

## Encerrar contrato (v.46)

Para quando o contrato saiu com o texto errado (por exemplo, um termo aditivo enviado a 1.183 pessoas com o texto
desatualizado) e o RH vai mandar um contrato novo: quem ainda não assinou o antigo não pode mais assiná-lo.

- **Quem**: só o **administrador do sistema** (o mesmo que cria contratos). Quem está num time que acompanha (v.40) vê o
  resultado, mas não o botão (a rota dá 403).
- **Onde**: na página de um contrato **já enviado** (não em rascunho, não num já encerrado), o botão vermelho **Encerrar
  contrato**, ao lado de **Baixar assinados (.zip)**. Contrato da versão anterior (v.21) não tem o botão.
- **O quadro** "Encerrar contrato" explica: quem ainda não assinou não consegue mais assinar (o link para de funcionar e
  **nenhum e-mail é enviado**); os documentos já assinados continuam guardados e podem ser baixados; não dá para desfazer.
  Mostra quantos documentos ainda não assinados vão ser encerrados (na fila, enviados e visualizados).
  - **Motivo** (obrigatório, de 3 a 300 caracteres, sem contar os espaços das pontas; exemplo "Termo substituído por uma
    nova versão"). Só a empresa vê o motivo: nunca aparece para o colaborador nem no histórico do documento dele.
  - **Avisar que um termo novo, atualizado, vai ser enviado** (marcado de início): muda o texto que o colaborador vê no
    link (abaixo).
  - Botões **Voltar** e **Encerrar contrato**.
- **O que acontece**, numa só operação (sob a trava do contrato, a mesma da criação dos documentos):
  - **Na fila** (ainda não recebeu): nunca vai receber. A linha fica **Encerrado** e o rascunho do documento é cancelado.
  - **Enviado ou visualizado, sem assinar**: o documento é **cancelado** como a nota fiscal cancelada pelo Financeiro
    (v.41): o envelope vai de pendente para cancelado direto no banco, **sem** o cancelamento do Documenso (que mandaria
    e-mail de "documento cancelado" e o webhook). A linha fica **Encerrado**.
  - **Assinado**, **recusado**, **falhou** e o **documento do representante**: não mudam. "Ver assinado" e "Baixar
    assinados (.zip)" continuam funcionando.
  - Quem assinou **no mesmo instante**: a condição é conferida na própria gravação (o documento ainda pendente e a pessoa
    ainda sem assinar), não numa lista lida antes. Quem já assinou continua assinado.
  - A lista ainda não processada (o representante não assinou ou a criação dos documentos está no meio) sai do banco:
    nenhum documento novo nasce. Se a criação gravar uma linha logo depois, a varredura da fila a encerra no minuto
    seguinte (sem e-mail).
  - Encerrar de novo: "Este contrato já foi encerrado." (409), sem mudar nada (a data do primeiro encerramento fica).
- **Depois**: nada mais sai. A varredura da fila e a criação dos documentos não mexem no contrato encerrado; os
  **lembretes automáticos** param (só valem para documento pendente). **Reenviar**, **Pausar/Retomar envio**, **Reenviar
  para o representante** e **Escolher times** somem da tela e, no servidor, dão 409 "Este contrato foi encerrado: nada
  mais pode ser feito nele.".
- **O que o colaborador vê** no link (no lugar do documento, sem pedir CPF): a marca "Termo encerrado" e
  - com o aviso marcado: "Este termo foi encerrado pela empresa e não precisa mais ser assinado. Um termo novo,
    atualizado, vai ser enviado para você por e-mail.";
  - sem o aviso: "Este termo foi encerrado pela empresa e não precisa mais ser assinado.".
  Assinar, recusar e concluir dão erro no servidor. O `/verificar` não mostra o documento encerrado como assinado (só
  documentos assinados têm código, e o cancelado não aparece na consulta).
- **Na página do contrato** (admin e times que acompanham): no topo, "Contrato encerrado em {data e hora} por {nome}.
  Motivo: {motivo}" e, se marcado, "· Aviso de termo novo para quem não assinou". A situação do contrato fica
  **Encerrado** na página e na lista; as linhas encerradas mostram **Encerrado**, com o filtro e a contagem próprios. Em
  **Baixar situação**, a coluna situação diz "Encerrado". No **Ver histórico** da pessoa aparece "Contrato encerrado pela
  empresa" (sem o motivo).
- **Registro**: o contrato guarda quando (`endedAt`), quem (`endedById`), o motivo (`endReason`), o aviso
  (`endNewTermNotice`) e quantos documentos foram encerrados (`endedCount`). Cada documento cancelado ganha o evento
  `REVALLE_COLLABORATOR_CONTRACT_ENDED` (quem encerrou, sem o motivo). O log técnico leva só o contrato e as contagens
  (nunca nome, e-mail, CPF ou código).
- **Rota**: `revalle.collaboratorContract.page.end` (`contractId`, `reason`, `newTermNotice`). Código em
  `packages/lib/server-only/revalle/collaborator-contract/end-contract.ts`. Migrações
  `20261215120000_revalle_contrato_encerrado_status` (o valor `ENDED` na situação do contrato e da fila) e
  `20261215120100_revalle_contrato_encerrado` (as colunas), só acréscimos.

## Trocar o e-mail de uma pessoa (v.49)

"Trocar e-mail", na linha da pessoa, corrige o e-mail de quem já recebeu o convite e ainda não assinou nem recusou
(situações Enviado, E-mail não saiu e Abriu o link). Podem trocar o administrador e quem está num time que acompanha o
contrato.

- O convite sai na hora para o e-mail novo, sem "Lembrete" no assunto. O link mandado ao e-mail antigo para de funcionar
  (o link é refeito), e nada é mandado ao e-mail antigo.
- A pessoa continua a mesma: o CPF que o portão confere e o histórico não mudam. No link novo ela aceita o termo e
  confirma o CPF de novo (o portão recomeça quando o e-mail muda, para quem recebe o link novo não herdar o que foi feito
  pelo e-mail antigo); as tentativas erradas e um bloqueio continuam valendo.
- O "Ver histórico" mostra "E-mail trocado", com o e-mail antigo, o novo e quem trocou. O histórico do documento também
  registra a troca.
- Se o servidor de e-mail recusar o e-mail novo, a troca fica, a linha mostra "E-mail não saiu" e as tentativas
  automáticas da v.47 recomeçam do zero.
- Não troca: quem ainda está na fila (o envio pode estar saindo naquele instante; troque depois que o convite sair), quem
  já assinou ou recusou, contrato encerrado, e-mail inválido e e-mail de outra pessoa do mesmo contrato.

## "Enviado em" é a hora do e-mail (v.48)

"Enviado em" (na tabela, na planilha exportada e no "Ver histórico") é a hora em que o servidor de e-mail aceitou o
convite da pessoa: o primeiro envio, uma nova tentativa automática (v.47) ou o "Reenviar". Até a v.47 era a hora em que a
fila processou a pessoa, que podia ser horas antes do e-mail quando o primeiro envio falhou. Quem está em "E-mail não
saiu" (o e-mail ainda não foi aceito) continua com a hora da fila.

## E-mail não saiu (v.47)

"Enviado" na fila quer dizer que o documento foi **distribuído**. O e-mail do convite sai logo depois, por uma tarefa à
parte, e só essa tarefa marca a pessoa como avisada. Se o servidor de e-mail recusa (por exemplo, o limite por hora do
cPanel estourou) ou o app reinicia no meio, o documento fica "Enviado" e a pessoa **nunca recebe o e-mail**. Foi o que
aconteceu no envio de 15/12/2026, com o ritmo em 1.300 por hora: cerca de 980 convites não saíram.

- **Na página**: a pessoa distribuída que não foi avisada há **15 minutos** ou mais (e não abriu o link) aparece como
  **E-mail não saiu**, em vermelho, com contagem, filtro e, na etapa Envio, "N e-mails não saíram". Embaixo da situação:
  - **"O RevSign tenta de novo sozinho."** enquanto houver tentativas;
  - **"O RevSign tenta de novo sozinho quando o envio for retomado."** com o contrato pausado;
  - **"O RevSign já tentou de novo 5 vezes. Use Reenviar."** depois das 5 tentativas.
- **Nova tentativa automática**: a varredura de cada minuto usa o que sobra do lote do minuto (o mesmo ritmo
  `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR`; a fila normal vem primeiro) para mandar de novo o convite de quem não
  recebeu, o mais antigo primeiro. Cada pessoa tem até **5 tentativas**, uma a cada **30 minutos**. O e-mail sai na
  hora (não numa tarefa à parte), então a falha aparece logo: na primeira recusa do servidor de e-mail, a varredura para
  e o resto espera o minuto seguinte (não gasta as tentativas de todo mundo numa recusa só). Contrato pausado ou
  encerrado, documento já respondido ou pessoa que abriu o link: não tenta.
- **Quem recebe**: o **convite** mesmo, sem "Lembrete: " no assunto (a pessoa nunca recebeu o primeiro). O histórico
  diz "Convite enviado" e não conta como reenvio. Vale também para o **Reenviar** da página.
- **Quem recebeu e ficou marcado como não avisado** (a tarefa enviou o e-mail e caiu depois, no comprovante ou na
  marcação): a varredura vê que o envio do e-mail foi concluído e só marca a pessoa como avisada, sem e-mail novo.
- **Envios espalhados no minuto**: desde a v.47, os envios de um mesmo minuto saem espaçados (no máximo 3 segundos entre
  um e outro, tudo em uns 40 segundos), em vez de todos juntos.
- **Ritmo**: fique **abaixo do limite por hora do cPanel**, com folga para os outros e-mails da empresa (código de 6
  dígitos, avisos, notas fiscais). Ver `deploy.md`.
- Migração `20261215180000_revalle_convite_email_nao_saiu` (colunas `emailRetries` e `emailRetriedAt` na fila), só
  acréscimos. Código: `sweep.ts` (varredura), `page-tracking.ts` e `page-contract.ts` (situação e contagem),
  `resend-document.ts` (assunto do convite, marcado `REVALLE:`). O log técnico leva só a linha da fila, o documento, a
  tentativa e o código do erro.

## Como o colaborador assina

- **Não precisa de conta**, mesmo com e-mail da empresa. Quem já tem conta entra normalmente.
- Desde a v.37, a página de assinatura diz **"Documento enviado por {representante}"** (o nome do RH de quem assinou
  pela empresa), e não o administrador que montou o contrato.
- O sistema **sempre pede CPF e data de nascimento**, em toda assinatura. A data é conferida na base do RH.
- **Só vale o CPF da lista**: o documento fica amarrado ao CPF daquela pessoa. Outro CPF, mesmo existente na base,
  conta como erro (mensagem genérica, como no termo do Patrimônio). Isso impede alguém de assinar pelo outro.
- Essa assinatura **não cria vínculo entre e-mail e CPF**.
- O código de 6 dígitos por e-mail, o termo e o carimbo seguem como em qualquer documento.
- O certificado e a página `/verificar` trazem a linha **"Assinado pela empresa: {representante} em {data}, código
  {código}"**, com link para a verificação do documento do representante.

## Onde ficam os documentos

- Num **time próprio "Contratos para colaboradores"**, criado na primeira vez, na organização pessoal de **cada admin**.
  Assim a lista "Documentos" de ninguém fica lotada. Cada documento é aberto pela página do contrato.
- O time fica **escondido** do seletor de times de quem não é admin.
- O prefixo `contratos-colab-` no endereço de time é **reservado**: ninguém consegue criar um time com ele.
- Todos os admins veem todos os contratos na lista, mas abrem os documentos só pelo time de quem criou.

## E-mails

- Saem em nome de um **remetente fixo**: o assunto é `{Nome do remetente} enviou "{título}" para você assinar`.
- A resposta ao e-mail (Reply-To) vai para o **admin que criou** o contrato. O e-mail do admin **nunca aparece** no
  texto do e-mail para o colaborador.
- Vale também para reenvios e lembretes automáticos.
- O admin não recebe os e-mails "um destinatário assinou" nem "envio em massa concluído" desses documentos.

## O que fica protegido

- Só administrador do sistema pode editar, duplicar ou salvar como modelo os documentos do contrato. Documentos que
  falharam nas 3 tentativas são cancelados.
- A dispensa de conta vale só para estes contratos, nunca para documentos comuns.

## Privacidade

- O CPF aparece **mascarado** na tela e no arquivo baixado ("Baixar situação"). O PDF assinado ("Ver assinado" e o
  .zip, v.45) traz os dados completos, como a pessoa assinou.
- Os registros técnicos (logs) **não trazem nome, e-mail nem CPF**.
- A lista enviada é **apagada** depois de processada; ficam só as linhas da fila. Com Word, os campos de cada pessoa
  (RG, endereço...) vão junto com a lista e são apagados com ela; ficam só no PDF do documento dela.
- O Word fica guardado com o contrato. Um Word subido e nunca usado num contrato é apagado depois de 2 dias.

## Testes

- `scripts/revalle/tests/collaborator-contract-email-retry.test.mjs` (v.47): "E-mail não saiu" (contagem, filtro e
  aviso, só depois de 15 minutos e sem abrir), nova tentativa pela varredura (um e-mail, sem "Lembrete", "Convite
  enviado" no histórico), quem recebeu marcado sem e-mail novo, 30 minutos entre tentativas, 5 no máximo, pausado não
  tenta e o "Reenviar" para quem não recebeu.

- `scripts/revalle/tests/collaborator-contract-page.test.mjs`: o motor (permissões, representante, fila, reenvio, gate
  do CPF, certificado, recusa; v.35: datas e reenvios da linha, histórico só com metadados, pessoa de outro contrato
  recusada, planilha nova; v.36: o quadro do nome no rascunho, quadro fora do PDF recusado, o nome do RH de cada um no PDF
  dele e nenhum no do representante; v.37: Word inválido recusado, campos lidos, junção pelo CPF com "Falta RG",
  conferência do layout, os dados de cada um no PDF dele com a assinatura do representante, e "Documento enviado por" o
  representante; v.42: os dados da empresa da revenda de cada um no PDF dele, pela unidade de teste ligada a um código
  do RH, pelo código "RV-AL" e pelo nome, a unidade sem revenda com erro, a coluna EMPRESA das planilhas ignorada e o
  exemplo com o texto mais longo). Pessoas 19 e 20 do bloco `contrato-empresa` do `dev-seed.sql`, que o teste aplica. Roda contra a stack local, com o Gotenberg do `compose.test.yml`.
- `packages/lib/revalle/unit-companies.test.ts` (Vitest, v.42): as 7 revendas pela unidade ligada, pelo código e pelo
  nome da unidade do RH, unidade desconhecida ou de outra cidade, e os campos da empresa fora das planilhas.
- `scripts/revalle/tests/collaborator-contract-signed.test.mjs` (v.45): "Ver assinado" do admin e do time que acompanha
  (PDF inline, sem cache), 403 para quem não acompanha e para o time de outro contrato, 404 para quem não assinou, recusou
  ou é de outro contrato, a contagem por unidade (pela unidade ligada, pelo código "RV-AL" e "Sem unidade"), o .zip de
  uma unidade e o de todas (pastas, nomes limpos e repetidos) e o registro em "Acessos ao conteúdo" sem CPF.
- `scripts/revalle/tests/collaborator-contract-end.test.mjs` (v.46): o admin encerra um contrato com quem assinou,
  quem não assinou, quem está na fila, quem recusou e quem falhou (só os dois do meio viram "Encerrado", documento
  cancelado; o representante não muda); motivo vazio ou curto (400); o time que acompanha recebe 403 mas vê o aviso e a
  situação; encerrar de novo (409, a data fica); o link com e sem o aviso do termo novo, sem o motivo, e assinar e
  concluir falhando; o PDF assinado e o .zip da v.45; nenhum e-mail (Mailpit) e nenhum `DOCUMENT_CANCELLED`; o histórico;
  a planilha com "Encerrado"; reenviar, pausar, retomar, representante e times com 409; a varredura sem enviar nada e
  encerrando a linha que entrou depois.
- `packages/lib/revalle/collaborator-contract-end.test.ts` (Vitest, v.46): a situação "Encerrado" (quem assinou no
  instante continua assinado), o motivo de 3 a 300 caracteres, quem pode ser encerrado, a planilha e o histórico.
- `packages/lib/server-only/revalle/collaborator-contract/signed-files.test.ts` (Vitest, v.45): a unidade de cada pessoa,
  os nomes dos arquivos (Windows, 100 letras, repetidos), o nome do .zip e o .zip montado aos poucos.
- `scripts/revalle/tests/collaborator-contract-page-ui.test.mjs`: o navegador (assistente, rascunho, acompanhamento a
  1280 e 390 px com as colunas novas e o histórico, não admin; v.36: os três quadros, o do nome ligado e desligado e a
  linha na revisão). Roda com a imagem do Playwright.
- `packages/lib/revalle/collaborator-contract-history.test.ts` (Vitest): o texto de cada evento, o que fica fora, a
  primeira abertura, os reenvios e a planilha.
- `packages/lib/revalle/collaborator-contract-{name,rect}.test.ts` e
  `packages/lib/server-only/revalle/collaborator-contract/name-stamp.test.ts` (Vitest, v.36): o tamanho da letra (nome
  curto, comprido, acentos), o quadro dentro da página, a página girada e o PDF com o nome.
- Se o banco local foi apagado, rode antes `node scripts/revalle/tests/bootstrap-creds.mjs`: ele recria as contas e os
  tokens de teste.
- Lembrete: a suíte antiga `collaborator-contract.test.mjs` (v.21) cobre os contratos da versão anterior.
