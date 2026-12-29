# Unidades, pessoas e acesso (v.32)

Para quem: TI e administradores do RevSign. Explica como as pessoas ficam nas unidades e nos setores, quem vê o quê,
a tela "Suas unidades", a página Pessoas, a inativação pela folha e o app autenticador na assinatura. O deploy da
versão está em `deploy.md`, seções "Antes de atualizar (unidade do colaborador, v.27)", "Antes de atualizar (unidade
ligada ao código do RH, v.28)" e "Antes de atualizar (times padrão, v.32)".

Na v.32: os **mesmos times em todas as unidades** (os times padrão) e **um time por pessoa**, o mesmo em todas as unidades
dela. Os documentos acompanham a pessoa que troca de time. O RH só sugere a **unidade**. Ver "Times padrão", "Documentos
acompanham a pessoa" e "Levar os documentos para o time de cada pessoa".

Na v.28: cada unidade fica ligada ao valor de unidade da base do RH, o código (ex.: "RV-JZ"), no campo **Unidade no
RH**. Ver "Unidade no RH".

Na v.55: com a base do RH pelo **Sólides** (`verificacao.md`, "Base do RH pelo Sólides"), a unidade vem pelo **nome**
("Juazeiro", "Senhor do Bonfim", "Pernambuco"...), não pelo código. Depois do deploy, escolha de novo a Unidade no RH de
cada unidade (tabela em "Unidade no RH").

O que mudou da v.26 para a v.27, em resumo:

- **Não há mais espaço pessoal.** Fica escondido e travado. O que estava nele vai para a unidade da pessoa.
- **A pessoa diz a unidade dela** na tela "Suas unidades", já preenchida. Depois de salvo, só o TI muda.
- **Quem vê o quê vem do papel no time.** Membro vê só o seu. Gerente vê o time. Sai a chave "Ver só o que enviou ou
  recebeu para assinar" da v.26.
- **Admin → Pessoas** reúne unidades, times, papel e perfis de cada pessoa, com um "Editar" só. "Unidades e times"
  fica só para unidades e times. "Perfis" vira um link para Pessoas.
- **Organizar pelo RH** substitui o botão "Levar as notas antigas" da v.26.

## Primeiros passos depois de atualizar

Faça logo depois do deploy, como admin, de preferência fora do horário de trabalho. A ordem importa.

0. **Ligue cada unidade ao código do RH** (v.28). Em **Admin → Unidades e times**, abra cada unidade, em **Unidade no
   RH** clique em **Trocar**, escolha o código na lista (ex.: "RV-JZ · 364 pessoas") e salve. Sem isso, o RevSign não
   acha ninguém do RH na unidade. Detalhes em "Unidade no RH". Depois (v.32): se **Pessoas → Reparar a mudança de 01/12**
   ainda mostra documentos, repare primeiro; então, no bloco **Times padrão** de **Unidades e times**, clique em **Criar os
   times padrão**.
1. Abra **Admin → Pessoas** e clique em **Organizar pelo RH**. Leia a prévia (nada é gravado ainda). Depois clique em
   **Organizar**. Detalhes em "Organizar pelo RH".
2. Na mesma página, abra os filtros **Sem unidade** e **Diferenças com o RH**. Corrija cada pessoa com **Usar o do RH**
   ou em **Editar**.
3. Abra o filtro **Revisar papel**. A partir da v.27, **todo Membro vê só o que enviou ou recebeu para assinar**. Quem
   precisa ver o setor inteiro (chefe, coordenador) tem de virar **Gerente** do time. Abra **Editar**, marque Gerente
   e salve. Salvar tira a pessoa da lista, mesmo sem mudar nada.
4. Abra o filtro **Financeiro e Contabilidade**. Confira em **Editar** as unidades das notas que cada pessoa acompanha.
   Ninguém pode ficar com "Sem unidades: não vê nota nenhuma".
5. Confirme as suas próprias unidades. O admin também passa pela tela "Suas unidades" ao abrir uma página fora do
   **Admin** (precisa de unidade para enviar).
6. Avise as pessoas: no próximo acesso, todas veem a tela "Suas unidades". Basta conferir e salvar. Depois de salvo,
   só o TI muda.
7. No dia seguinte, abra **Admin → Usuários → Inativados pela folha** e confira quem a rotina da noite desativou.

## O que são unidades e times

- **Unidade** é uma organização marcada como unidade da Revalle. Começam 7: Juazeiro, Bonfim, Petrolina, Ribeira do
  Pombal, Paulo Afonso, Alagoinhas e Serrinha. O admin pode criar outras.
- **Time** é um dos times padrão (Financeiro, Logística, Vendas…), o mesmo em todas as unidades. Os documentos ficam no
  time pelo qual foram enviados e acompanham a pessoa quando ela troca de time. O documento é da unidade, não de quem
  enviou.
- Cada pessoa tem uma **unidade principal**. É por ela que o envio abre. Ela pode estar em outras unidades também.
- Cada pessoa fica num **time só**, com o mesmo nome em cada unidade dela. O servidor recusa mais de um.
- **Time não é permissão.** Estar no Financeiro, na Contabilidade ou no TI não dá perfil, notas, Gerente nem admin.
- O admin do sistema vê tudo enquanto a variável `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS` está vazia. Com ela preenchida (v.33),
  só quem tem a permissão **Ver o conteúdo de todos os documentos**; os outros administradores seguem o papel no time, e
  continuam vendo as notas fiscais e os Contratos para colaboradores. Ver `admin-documentos.md`.

O painel de unidades fica em **Admin → Unidades e times**. O painel de pessoas fica em **Admin → Pessoas**. Só o admin
abre os dois.

## Times padrão

A lista central fica em **Admin → Unidades e times**, no bloco **Times padrão**. Ela começa com 14 nomes: Financeiro,
Contabilidade, Departamento Pessoal, Gente, Segurança, Cultura e Marketing, Distribuição, Armazém, Frota, Logística,
Vendas, Controle, Puxada e TI. Não existe time que só uma unidade tenha.

- **Criar os times padrão:** até alguém clicar, nada muda para ninguém. A prévia mostra por unidade quantos times são novos
  e quantos são aproveitados (mesmo nome, sem contar acento nem maiúsculas; só a grafia é acertada). Pessoas e documentos
  ficam onde estão. Pode clicar de novo: só faz o que falta. Se faltar algum time em alguma unidade, o bloco avisa e o botão
  vira **Criar os que faltam**.
- **Adicionar time** cria em todas as unidades. **Renomear** muda em todas (o endereço de cada time continua o mesmo).
  **Remover** só funciona sem pessoas, documentos, modelos e tokens de API em **todas**.
- Uma **unidade nova** já nasce com todos.
- Nas unidades, **só o admin do sistema** cria, renomeia ou exclui times, por qualquer tela ou rota. Nas configurações do time
  (tela do Documenso) renomear e excluir saíram, e nenhum outro time pode ganhar um nome da lista.
- Um time só é excluído **vazio**: sem pessoas, documentos, modelos (em qualquer situação, também os excluídos), pastas,
  tokens de API e webhooks. A organização da unidade também só sai com todos os times assim, nem pela exclusão da conta de
  quem a criou.
- Uma mudança por vez: criar, adicionar, renomear, remover, juntar, organizar, reparar e levar documentos usam a mesma
  trava. Se outra está em andamento, a tela avisa e não faz nada.

### Times antigos e "Juntar em…"

Na página da unidade, os times fora da lista aparecem em **Times antigos**, com pessoas e documentos.

- **Juntar em…** escolhe um time padrão da mesma unidade. A prévia mostra quantas pessoas, quantas
  entram como Gerente, documentos, modelos e pastas (elas vão junto). Ao
  confirmar: quem sobrou no time antigo entra no escolhido **com o papel que tinha**, e os documentos da pessoa vão junto;
  quem já tem um time padrão (ou escolhe um enquanto o "Juntar" roda) fica com ele e só sai do antigo; o resto vai para o
  escolhido, menos o documento de quem já está noutro time padrão da unidade, que vai para o time dela. A pessoa fica com o mesmo time em todas as unidades dela.
- Documento de uso do sistema fica. Se algo falhar, o aviso diz quantos; junte de novo.
- **Remover** aparece quando o time está vazio. Com **token de API ou webhook**, o botão "N tokens e webhooks" mostra
  quais são; só depois de **Tirar todos** dá para remover o time. O sistema que os usa para de funcionar: crie antes no time
  padrão.
- **Juntar em…** e **Levar os documentos** são recusados enquanto **Reparar a mudança de 01/12** ainda tiver documentos para
  devolver: depois de levados, o reparo não os veria mais.
- Antes de juntar, coloque as pessoas nos times certos e use **Levar os documentos para o time de cada pessoa**: assim cada
  documento vai com o dono.

## Documentos acompanham a pessoa

Quando a pessoa troca de time (pela tela "Suas unidades", na linha ou no **Editar** de Pessoas, por **Usar o do RH** ou por
**Juntar em…**), os documentos de que ela é dona vão do time antigo para o novo, **dentro da mesma unidade**.

- Em qualquer situação, com todas as versões da nota, fora da pasta do time antigo (o histórico guarda qual era). O histórico ganha "Levado do time … para o time … da
  unidade …" (fora do PDF).
- **Modelos** só vão junto se o time antigo não é padrão. Entre times padrão, o modelo fica com o time.
- Nunca: documento de outra pessoa, de outra unidade, ou de uso do sistema (contratos para colaboradores e Patrimônio).
- Nota com "Corrigir conta" ou "Corrigir centro de custo" em andamento não anda pela metade: a cadeia fica onde está e conta
  como falha. Duas trocas de time seguidas: os documentos terminam no time em que a pessoa está.
- Uma cadeia por vez, com o dono conferido de novo na hora de gravar. O que falhar fica no time antigo e a tela avisa:
  **Levar os documentos para o time de cada pessoa** leva depois.
- Pôr a pessoa em **Sem time** ou tirá-la da unidade não move documento. Quando ela tiver time, use **Levar os documentos**.
- Um link antigo do painel com o endereço do time antigo não abre mais para quem saiu dele: abra pela lista do time novo. O
  link de quem assina não muda.

## Sem espaço pessoal

O Documenso cria um espaço pessoal para cada conta. Ele não pode ser apagado. Na v.27 ele fica escondido e travado.

- Some do seletor de times e do menu. Para o admin, a organização pessoal aparece só com o time "Contratos para
  colaboradores".
- Abrir um endereço antigo do espaço pessoal (favorito, link) leva ao mesmo caminho no time da unidade principal. Um
  documento que já foi para a unidade abre direto. Quem ainda não tem unidade vai para a tela "Suas unidades" (ou
  para a **Caixa de entrada**, se for conta de fora ou estiver sem time).
- v.33: o endereço da organização pessoal (`/o/...`), das configurações e das análises dela leva aos documentos do time da
  unidade principal (sem unidade, o mesmo destino de cima). Ela também some de **Configurações → Organizações**.
- O admin do sistema continua abrindo o espaço pessoal pelo endereço, para suporte.
- Não dá para criar documento, modelo ou pasta, usar modelo, criar link direto nem enviar pelo espaço pessoal. Nem o
  admin. O servidor recusa (tela, API v1 e API v2) com:

  > O espaço pessoal foi desativado. Use o time da sua unidade.

- Continuam funcionando:
  - a **Caixa de entrada** (o que a pessoa recebeu para assinar);
  - os links de assinatura;
  - o lembrete (reenviar) de documento já enviado pelo pessoal;
  - editar ou excluir um rascunho antigo (mas ele não é enviado: envie de novo pelo time);
  - a nova versão da nota feita pelo Financeiro;
  - o **Patrimônio**, que envia pela conta de serviço dele;
  - o time **Contratos para colaboradores** do admin.
- Os documentos e modelos do espaço pessoal vão para o time da unidade principal da pessoa. Isso acontece no
  **Organizar pelo RH**, quando a pessoa salva "Suas unidades" e quando o TI salva a pessoa em **Pessoas**.
- Os do **admin do sistema** nunca vão sozinhos, nem depois de ele confirmar "Suas unidades": ficam no espaço pessoal dele.

### Só o admin cria organizações

Uma organização nova seria outro espaço fora da unidade. Por isso, só o administrador do sistema cria organização. O
botão sumiu para os outros, e o servidor recusa com:

> Só o administrador do sistema cria organizações. Para um novo time ou unidade, fale com o TI.

**Criar equipe** também é só do administrador do sistema (v.54): o botão some do menu da conta, da troca de time nas
configurações e da página de times da organização para os demais. Numa unidade, o servidor já recusava desde a v.32.

## Quem vê o quê

O papel vem do papel da pessoa no time.

| Papel | Vê |
|---|---|
| Colaborador (**Membro** do time, o padrão) | Só o que enviou ou recebeu para assinar |
| **Gerente** do time (ou Administrador do time) | Todos os documentos do time |
| **Financeiro** / **Contabilidade** | As **notas fiscais** das unidades que acompanha: o Financeiro confere, corrige conta ou centro, aprova e cancela; a Contabilidade só consulta (lista, nota, PDF e planilha, desde a v.41). Nos documentos comuns, como Membro: só o seu |
| **Admin** do sistema | Tudo |

- Quem administra a unidade inteira (quem criou a unidade) vê todos os times dela.
- Nas unidades, só o admin do sistema põe gente no time, tira, muda o papel ou mexe nos grupos (em **Pessoas**). Para os
  outros, Membros e Grupos somem das configurações do time e da organização, e o servidor recusa com:

  > Nas unidades, só o administrador do sistema muda membros, papéis e grupos. Fale com o TI.
- **Ninguém sai sozinho de uma unidade** (v.70), nem o Gerente, nem o admin do sistema pelo botão "Sair": o servidor responde 409
  (`REVALLE_UNIT_LEAVE_FORBIDDEN`). Vale também para excluir a própria conta estando numa unidade. Quem tira é o TI, em
  **Pessoas**; os documentos que a pessoa enviou continuam no nome dela. Pelo Admin → Organizações ou Equipes ("Remover membro"),
  os documentos passam para o dono da organização, e a janela diz para quem antes de confirmar. Organização que não é unidade
  segue com o "Sair" de sempre.
- Quem não está no time não vê documento do time.
- A regra vale no servidor:
  - lista, contadores, busca e contagem das pastas;
  - abrir o documento e baixar os arquivos;
  - sugestões de destinatário;
  - API v1 e v2 (documento de colega dá 404).
- O que não muda:
  - os modelos do time continuam visíveis para todos do time;
  - os números do painel do time (só gerente e administrador do time veem) continuam contando o time todo.
- A chave "Ver só o que enviou ou recebeu para assinar" da v.26 saiu do painel. A marca gravada não vale mais.

## Quem altera o quê (v.70)

Ver não é poder alterar. A regra é uma só, na tela e no servidor (`packages/lib/revalle/document-permission.ts`):

| O quê | Quem pode |
|---|---|
| Documento: nome, configurações, destinatários, campos, arquivos, anexos, pasta, enviar, reenviar, cancelar | Quem enviou, e o Gerente ou Administrador do time **do documento** |
| Excluir documento | Os mesmos, e só sem assinatura (v.69) |
| Ver, assinar, recusar, baixar, duplicar, arquivar | Quem vê ou recebeu |
| Pasta: renomear, mover, mudar quem vê, fixar, apagar | Quem criou, e o Gerente ou Administrador do time |
| Guardar o próprio documento ou criar subpasta | Quem vê a pasta |

- Quem vê e não pode alterar recebe `403` com o motivo; quem não vê, `404`. Vale na tela, nas rotas antigas, no lote e na API v1
  e v2. O token de API age como a pessoa dele.
- No lote, **Mover** leva os que a pessoa pode e diz quantos ficaram.
- Continuam com as permissões próprias: times que acompanham contratos e formulários (o reenvio é na página deles), Financeiro
  nas notas das unidades que acompanha, Patrimônio e Admin.
- **Links de assinatura (v.71):** o link de cada pessoa só chega a ela mesma e a quem altera o documento (a mesma regra). O
  servidor manda o `token` dos outros vazio, na tela, no lote, na incorporação e na API v1 e v2 (o `signingUrl` da v1 fica
  vazio). Vale para rascunho também. No **Admin → Documentos**, nenhuma linha leva link.
- Modelos seguem como estavam: quem os vê no time, altera. Pasta de modelo segue a regra das pastas.
- Pasta apagada: as subpastas somem, também as criadas por outras pessoas. Os documentos, inclusive os assinados, voltam para o
  Início. Nenhum é apagado.

## Tela "Suas unidades"

### Quem vê

- Toda conta **de e-mail da empresa** que ainda não escolheu o **time padrão** nela. Quem já tinha confirmado as unidades
  vê a tela **de novo, uma vez**, só depois que os times padrão existem em todas as unidades (botão **Criar os times
  padrão**). Até lá, só quem nunca confirmou. Aparece antes de qualquer outra página
  logada, mesmo para quem já estava logado (na próxima página que abrir).
- Quem se cadastra cai nela logo depois de confirmar o e-mail.
- O admin também. Ele continua abrindo o **Admin** sem confirmar.
- Só aparece depois que existe pelo menos uma unidade.

Não são bloqueados pela tela:

- os links de assinatura (quem chega por um link assina normalmente);
- a **Caixa de entrada**;
- as páginas do **Admin**, para o admin.

**Contas de e-mail de fora da empresa** não passam pela tela. Vão para a **Caixa de entrada**: só assinam e não
enviam.

### Como vem preenchida

A tela já vem marcada, nesta ordem:

1. **O que o TI já fez.** Se a pessoa já está em unidades e times (posta pelo TI ou pelo Organizar pelo RH), a tela
   mostra isso: "Preenchemos com o que o TI já fez. Confira a unidade e o time." (ou, para quem já tinha confirmado,
   "Os times mudaram. Escolha o seu time: ele vale em todas as suas unidades.")
2. **O RH.** Senão, a unidade do RH, pelo CPF vinculado: "Preenchemos com a sua unidade no RH. Confira e escolha o seu
   time." O time só vem marcado se o setor do RH tiver o mesmo nome de um time padrão.
3. **Vazio.** Sem CPF vinculado ou com a base do RH fora do ar, a pessoa escolhe: "Escolha a sua unidade e o seu
   time."

### Regras

- **Unidade principal** é obrigatória. **Outras unidades** são opcionais. No mínimo uma no total.
- **Time** é obrigatório: um dos padrão, o mesmo em todas as unidades marcadas. "Meu setor não aparece na lista" saiu: todos
  os times existem em todas as unidades.
- Quem já tinha confirmado uma vez só **vê** "Notas fiscais que você acompanha" (Financeiro e Contabilidade): acrescentar
  unidades, só o TI, em Pessoas. O servidor recusa.
- "Todas" marca todas as unidades. Quem já estava em unidades continua nelas (só o TI tira), com o time novo.
- Antes de o admin criar os times padrão, a tela funciona como na v.27 para quem nunca confirmou.
- Quem é do **Financeiro** ou da **Contabilidade** vê um bloco à parte: **Notas fiscais que você acompanha**. Ali marca
  as unidades das notas que confere. Não precisa ter time nessas unidades.
- **Ao salvar,** a pessoa entra no time escolhido e sai dos outros, em todas as unidades dela, e os documentos que enviou
  vão junto. Quem muda de time entra como **Membro**, mesmo que fosse Gerente do antigo (o TI a vê em **Revisar papel**);
  quem fica no mesmo time mantém o papel. As unidades do Financeiro que ela já acompanhava continuam.
- Os documentos do espaço pessoal dela também vão para o time da unidade principal. Fica registrado "escolhido
  pela pessoa em {data}".
- **Depois de salvo, só o TI muda.** A tela não volta. As unidades aparecem só para leitura no perfil da pessoa
  (**Configurações → Perfil**), com "Para mudar, fale com o TI".

## Onde o envio abre

- O menu **Documentos**, a busca e a tela depois do login abrem no último time de unidade que a pessoa usou. Sem ele,
  abrem no time do setor na unidade principal (ou no primeiro time da unidade principal). Nunca no espaço pessoal.
- Na página **Documentos**, quem está em 2 ou mais unidades vê **Revenda** no topo, com a unidade atual marcada (v.60).
  Escolher outra abre o time da pessoa naquela unidade (o de mesmo nome; sem ele, o primeiro), com a busca, a situação e
  o período de antes. Não junta as listas das unidades nem muda quem vê o quê: Membro continua vendo só o seu, Gerente o
  time. O último time aberto passa a ser o novo.
- Quem não tem time de unidade não vê **Documentos** no menu. Vai para "Suas unidades" ou para a **Caixa de entrada**.
- No envio de **nota fiscal**, uma linha em destaque mostra a unidade:

  > Nota da unidade **Ribeira do Pombal**

  Quem está em dois ou mais times de unidade vê **Trocar a unidade**: "De que unidade é esta nota? O rascunho vai
  junto." Ele lista as **unidades** da pessoa, uma vez cada, sem o time (v.39): a nota é da unidade, e vai para o
  time da pessoa nela (o time de mesmo nome, que é o padrão; sem ele, o primeiro). Desde a v.38, escolher outro leva o rascunho (o arquivo, quem assina e o que já
  foi preenchido) para o time dela naquela unidade e abre o mesmo rascunho lá; é só clicar em enviar de novo. Antes era
  preciso subir o arquivo de novo no outro time (e o menu abria escondido atrás do diálogo, corrigido na v.38). A nota fica na unidade escolhida, e o Financeiro dela é quem vê.
  - Só o rascunho da própria pessoa, ainda não enviado, e só para os times de unidade dela (outra unidade: "Escolha um
    time de uma das suas unidades."). Nova versão de uma nota (correção do Financeiro) não muda por aqui: o admin usa
    **Mudar de unidade** na página da nota.
  - O histórico do documento ganha "Mudado da unidade … para a unidade …" (fora do PDF), como mudança à mão: **Levar os
    documentos para o time de cada pessoa** não a desfaz.
  - Rota: `revalle.invoice.moveDraftUnit`.

## Página Pessoas

Em **Admin → Pessoas**. Mostra cada pessoa com as unidades e os times, o papel em cada time, os perfis Financeiro e
Contabilidade e a origem ("escolhido pela pessoa em {data}", "ainda não escolheu", "ajustado pelo TI", "posto pelo
RH"). Tem busca (nome ou e-mail, sem acento), seletor de unidade e 25 pessoas por página. A conta de serviço do
Patrimônio não aparece.

Depois que os times padrão existem, cada linha tem a escolha do **time**: grava na hora, vale em todas as unidades da pessoa
e leva os documentos dela junto. Quem ainda não tem unidade ganha também a escolha da unidade, já com a do RH. Quem era
Gerente entra como Membro no time novo e aparece em **Revisar papel**. No filtro **Falta o time padrão** a lista mostra 50
por página, as linhas prontas ficam no lugar e **Mostrar quem ainda falta** traz as próximas.

No topo ficam os botões **Reparar**, **Organizar pelo RH** e **Levar os documentos para o time de cada pessoa**, e os avisos de Financeiro ou Contabilidade sem ninguém marcado.

### Filtros

| Filtro | Quem aparece | O que fazer |
|---|---|---|
| **Falta o time padrão** | Conta ativa da empresa que não está num time padrão só, o mesmo em todas as unidades dela | Escolha o time na linha |
| **Sem unidade** | Conta da empresa que não está em nenhuma unidade. Não envia até entrar numa | **Usar o do RH** ou **Editar** |
| **Sem time** | Está numa unidade, mas em nenhum time (inclui "Meu setor não aparece na lista"). Só assina | Escolha o time na linha ou em **Editar** |
| **Diferenças com o RH** | Unidade principal diferente da do RH, só de quem ainda não confirmou (o setor não é comparado; depois que a pessoa escolheu, vale a escolha dela); tem unidade principal mas nenhum time nela; ou (v.30) tem nota que enviou parada em outra unidade que não a principal ("{n} notas que enviou estão em outra unidade") | **Usar o do RH** ou **Editar** (em **Editar**, "Levar também as notas") |
| **Escolhido pela pessoa** | Quem salvou a tela "Suas unidades" | Confira se está certo |
| **Revisar papel** | Membro de algum time numa unidade em que já estava antes da v.27, sem a chave "ver só o seu" da v.26, com a conta ativa, que o TI ainda não salvou. Antes via o time todo; agora vê só o seu. E (v.32) quem era Gerente e entrou como Membro noutro time | Marque Gerente quem precisa ver o time. Salvar em **Editar** tira da lista |
| **Financeiro e Contabilidade** | Quem tem um desses perfis, com as unidades das notas que acompanha | Confira as unidades |

### Editar

**Editar** abre um diálogo só (no celular, uma folha de baixo para cima):

- o que o RH diz da pessoa ("No RH: Juazeiro · Compras") e as tentativas antigas de setor sem time (histórico);
- **Unidade principal**, entre as unidades marcadas;
- **Time** (um só: um dos padrão, ou "Sem time") e o papel, **Membro** ou **Gerente**. Valem em todas as unidades marcadas.
  Trocar de time volta o papel para Membro, à vista. O papel **Administrador** do time aparece só para leitura. Quem ainda
  está num time antigo pode continuar nele enquanto o TI muda outra coisa; quem está em mais de um precisa de uma escolha;
- as **Unidades**, com caixa de marcar. Quem criou a unidade não pode ser desmarcado;
- **Financeiro** e **Contabilidade** (interruptores) e **Notas fiscais que acompanha**, com "Todas";
- quantos documentos do espaço pessoal vão ao salvar, e para onde.

Ao salvar:

- vale na hora. A pessoa precisa recarregar a página para o menu e os avisos mudarem;
- a origem vira "ajustado pelo TI". A pessoa sai de **Revisar papel**, e as tentativas antigas ficam como "(já visto
  pelo TI)";
- desligar Financeiro e Contabilidade apaga as unidades das notas da pessoa;
- mais de um time, nomes diferentes entre as unidades ou um time fora da lista: o servidor recusa;
- ao trocar de time, os documentos que a pessoa enviou vão junto, em cada unidade;
- os documentos do espaço pessoal vão para a unidade principal;
- tirar a pessoa de uma unidade tira de todos os times de lá: "Sai de {unidade}: perde o acesso pelos times de lá. O
  que enviou ou recebeu para assinar continua com a pessoa." Os documentos que ela enviou pelo time ficam no time. O
  Gerente do time e o admin continuam vendo.

Se a pessoa ainda não confirmou "Suas unidades", ela vê a tela no próximo acesso, já preenchida com o que o TI fez.

### Levar também as notas (v.30)

A nota fica na unidade do time por onde saiu. Ao trocar a unidade principal da pessoa em **Editar** (ou quando ela já
tem nota parada em outra unidade), o diálogo pergunta, antes de salvar: "Levar também as {n} notas que esta pessoa já
enviou para {unidade} · {time}?", com a lista (título e onde está hoje, até 10) e **Sim** / **Não** (padrão **Não**).

- **Sim**: ao salvar, as notas que a pessoa enviou (não excluídas) por times de **outras** unidades vão para o time da
  unidade principal dela (o do setor; senão o de menor id dela lá), cada uma com todas as versões, sem pasta e com a
  linha "Mudado da unidade … para a unidade …" no histórico (fora do PDF). O Financeiro da unidade nova passa a ver; o
  da antiga deixa de ver.
- **Não**: ficam onde estão. Uma nota avulsa também muda pela página da nota (**Mudar de unidade**, só o admin; ver
  `notas-fiscais.md`).
- Nunca: as notas do admin do sistema, a conta do Patrimônio, documentos do Patrimônio e do contrato para colaboradores,
  e as notas que já estão em algum time da unidade principal.
- Rotas: `revalle.people.sentInvoices` (a contagem e a lista do diálogo) e `revalle.people.save` com
  `moveSentInvoices: true`. No log, só contagens e códigos.

### Usar o do RH

Na linha da pessoa, **Usar o do RH** faz da unidade do RH a principal (v.32: o RH só sugere a unidade). Pede confirmação. As
outras unidades ficam e o time continua o mesmo; sem time, vale o setor do RH se tiver o nome de um time padrão, senão
escolha na linha. Os documentos do espaço pessoal vão junto. Depois que a pessoa confirmou "Suas unidades", o botão some e
o servidor recusa.

Dentro do **Editar**, o mesmo botão só preenche o formulário. Nada é gravado até **Salvar**.

Não funciona quando a base do RH está fora do ar, quando a pessoa não tem CPF vinculado, ou quando a unidade do RH
não existe no RevSign.

## Levar os documentos para o time de cada pessoa

Botão no topo de **Admin → Pessoas** (v.32). Leva o que já foi enviado para o time padrão do dono. Use enquanto ajusta os
times, quantas vezes quiser, com as pessoas usando o sistema. Primeiro a prévia, sem gravar; depois **Levar**.

| Onde está o documento | Para onde vai |
|---|---|
| Numa unidade em que o dono está | O time dele naquela unidade |
| Numa unidade em que o dono não está, ou no espaço pessoal | O time dele na unidade principal |

Fica onde está:

- o que o TI mudou à mão (**Mudar de unidade**) para uma unidade em que o dono não está (e o "Levar também as notas" de
  antes da v.32, que não dá para distinguir);
- nota que saiu do espaço pessoal na v.30 ou v.31 para uma unidade em que o dono não está: o histórico daquela época não diz se
  foi o **Organizar** ou o admin à mão. A prévia lista essas notas; se o lugar certo é o time do dono, use **Mudar de unidade**;
- modelos que estão num time padrão; documentos de uso do sistema; o espaço pessoal do admin; o que está fora das unidades;
- os documentos de quem ainda não tem um time padrão para onde ir. A prévia conta e lista essas pessoas.

A prévia mostra **à parte as notas fiscais que mudam de unidade**, com origem, destino e a lista: muda qual Financeiro as vê. Se, na
hora de confirmar, mais notas mudariam de unidade do que a prévia mostrou, o RevSign recusa e mostra a prévia de novo.

A decisão é por cadeia (a nota e as versões dela) e pelo **dono**. Na hora de gravar, o RevSign confere de novo, com as linhas
travadas, o dono, o time de origem, as versões e se o dono ainda está no time de destino. O que mudou no meio conta como
falha ou é pulado, e vai na próxima vez. Rodar de novo sem nada novo leva 0. O histórico ganha a linha da mudança (fora do
PDF). Rotas: `revalle.people.bringDocuments.{preview,run}` (só o admin). No log, só contagens e códigos.

## Organizar pelo RH

Botão no topo de **Admin → Pessoas**. Primeiro mostra a prévia, sem gravar nada. Depois **Organizar** faz o trabalho.

O que faz:

1. **Põe na unidade quem ainda não está.** Para cada conta de e-mail da empresa, com CPF vinculado, que não está em
   nenhuma unidade e nunca escolheu: procura a unidade no RH. Se ela existe no RevSign, a pessoa entra nela e essa vira a
   principal. v.32: o time só entra junto se o setor do RH tiver o nome de um time padrão. Sem time, os documentos do
   pessoal esperam a pessoa (ou o TI) escolher. Contas desativadas também
   entram, para os documentos delas irem para a unidade.
2. **Dá a unidade principal a quem já está em unidades.** Uma unidade só: essa. Várias: a do RH, se estiver entre elas;
   senão, a primeira.
3. **Leva o espaço pessoal para a unidade.** Todos os documentos e modelos do espaço pessoal (não só notas) vão para o
   time do setor na unidade principal de cada pessoa.

Na prévia aparecem quantas pessoas entram em unidade, quantas ganham a unidade principal, quantos documentos vão e
quantos ficam. Quem fica de fora aparece pelo nome, com o motivo:

| Motivo na tela | O que é | Como resolver |
|---|---|---|
| sem CPF vinculado | O RH não diz a unidade da pessoa | Ponha a pessoa numa unidade em **Editar** |
| unidade do RH não existe | A unidade do RH não bate com nenhuma do RevSign | Confira o nome da unidade (veja "Como o nome da unidade do RH bate") |
| RH fora do ar | A base do RH não respondeu | Rode de novo mais tarde |
| sem time na unidade principal | Tem unidade principal, mas nenhum time (código `NO_TEAM_IN_PRIMARY`). Os documentos não têm para onde ir | Escolha o time na linha ou em **Editar** |
| sem unidade principal | Conta de fora, escolha sem unidade, admin do sistema | Admin: confirme a tela "Suas unidades". Os outros: **Editar** |
| versões em times diferentes | As versões de uma nota já estão em times de unidade diferentes | Resolva à mão |

Também aparece "{n} documentos ficam: uso do sistema (contratos para colaboradores e Patrimônio)". Esses ficam onde
estão de propósito: o time **Contratos para colaboradores** e a conta de serviço do **Patrimônio** nunca são mexidos.

Se a variável do Patrimônio está configurada mas a conta não existe, a prévia avisa: "A conta do Patrimônio não foi
encontrada. Confira a configuração antes de organizar."

Como funciona:

- Nunca muda uma escolha já salva (pela pessoa ou pelo TI). Nunca tira ninguém de unidade nem de time.
- O admin do sistema não ganha unidade principal pelo botão. Ele escolhe na própria tela.
- Base do RH fora do ar: ninguém entra em unidade. Os documentos de quem já tem unidade principal vão mesmo assim.
- O documento e as versões dele vão sempre juntos para o mesmo time. Se uma versão já está num time da unidade
  principal, as outras vão para lá; se está num time de outra unidade, a cadeia fica ("versões em times diferentes").
- **Destino estrito (v.30):** os documentos só vão para um time da **unidade principal** da pessoa (o do setor; senão o
  de menor id dela lá). Sem time na unidade principal, nada sai do lugar e a prévia mostra "sem time na unidade
  principal", mesmo que a pessoa tenha time em outra unidade. Vale também para a tela "Suas unidades", o **Editar** e o
  **Usar o do RH**. O primeiro time de unidade da pessoa só é usado para navegar (onde o envio abre, o menu).
- **Correção da v.30:** antes, quando havia um documento do representante do contrato para colaboradores gravado, levar
  o espaço pessoal de uma pessoa levava os documentos do espaço pessoal de **todas** as pessoas para o time dela (o
  filtro do pessoal apagava a lista da cadeia). Os documentos levados assim na v.27–v.29 ficaram no time errado: use
  **Reparar a mudança de 01/12** (abaixo) e depois **Organizar pelo RH**.
- O documento sai da pasta em que estava (a pasta é do espaço pessoal) e fica na lista do time.
- O histórico do documento ganha a linha "Levado do espaço pessoal para o time … da unidade …", com o admin. Essa
  linha não entra no PDF assinado.
- Uma execução por vez: se outro admin (ou outra aba) já está organizando, aparece "Organizar pelo RH já está em
  andamento. Espere terminar e atualize a página."
- Pode rodar de novo quando quiser. Só faz o que ainda falta. Se algo falhar, o aviso diz quantos; clique de novo.
- Quem assina não percebe nada: o link de assinatura continua o mesmo. Um link antigo do painel de quem enviou (com o
  endereço do espaço pessoal) leva ao documento na unidade.
- Os próximos e-mails e webhooks do documento seguem as configurações do time da unidade.

## Reparar a mudança de 01/12 (v.30)

Botão no topo de **Admin → Pessoas**, ao lado de **Organizar pelo RH**. Desfaz o erro da v.27–v.29: levar o espaço
pessoal de uma pessoa levava o de outras para o time dela (em produção, em 01/12, documentos de várias pessoas foram
parar em Juazeiro · Estágio).

1. Clique em **Reparar a mudança de 01/12**. A prévia (nada é gravado) mostra quantos documentos voltam ao espaço
   pessoal, onde estão agora (por unidade e time) e de quem são (nome e e-mail, só nesta tela).
2. Clique em **Reparar**. Cada documento volta ao espaço pessoal do dono (o time pessoal gravado no histórico, se ainda é
   dele; senão o espaço pessoal atual), com todas as versões juntas e sem pasta. O histórico ganha "Devolvido ao espaço
   pessoal: estava por engano no time … da unidade …" (fora do PDF).
3. No fim, o diálogo oferece **Organizar pelo RH agora**: ele leva cada documento para a unidade principal certa de cada
   pessoa (destino estrito). Quem não tem time na unidade principal fica no pessoal, com o motivo na prévia.

O que volta: só o que tem a **assinatura da varrida** e está num lugar errado:

- a última mudança do documento é a saída do espaço pessoal, gravada **antes da v.30** (desde a v.30 todo evento de
  mudança leva a marca `v: 30`, e o reparo nunca mexe num evento com ela);
- esse evento está num **lote com documentos de mais de um dono**: os eventos sem a marca, com o mesmo time de destino e
  o mesmo admin, em ordem de horário; um lote termina quando o evento seguinte vem mais de **10 segundos** depois do
  anterior. A varrida levou o espaço pessoal de todo mundo numa gravação só (eventos a milissegundos ou segundos um do
  outro); o mover certo grava uma cadeia (um dono) por vez, e um lote de um dono só nunca volta;
- o documento ainda está no time para onde o evento o levou;
- esse time não é o **time** estrito do dono (o do setor na unidade principal, senão o de menor id dele lá), ou o dono
  não tem time na unidade principal, ou é o admin do sistema. Na unidade certa, mas no time errado (ex.: Juazeiro ·
  Estágio para quem é de Juazeiro · Comercial), também volta.

O que fica: o que já está no time estrito do dono; o que saiu do espaço pessoal sozinho (lote de um dono); o que alguém
mudou depois (à mão, com **Mudar de unidade** ou **Levar também as notas**, ou pela v.30); o que mudou de time depois por
outro caminho; o que já foi devolvido; documento do Patrimônio e do contrato para colaboradores; a nota com alguma versão
num lugar certo (as versões andam juntas: resolva com **Mudar de unidade**). Se a nota ganha uma versão nova no meio do
reparo, a cadeia não volta pela metade: conta como falha e, na próxima vez, fica (conflito).

**Quem fica no pessoal depois:** a prévia mostra, à parte, os documentos que voltam de donos sem time na unidade
principal, com a lista das pessoas. O **Organizar pelo RH** não os leva (destino estrito). Ponha essas pessoas num time
da unidade principal em **Editar**, antes ou depois do reparo, e rode o Organizar de novo.

Antes de reparar em produção, confira os lotes que o reparo vê (leitura; a mesma regra do código):

```sql
with moved as (
  select l.id, l."createdAt", coalesce(l."userId", 0) as actor, l.data->>'toTeamId' as destino, e."userId" as dono
  from "DocumentAuditLog" l join "Envelope" e on e.id = l."envelopeId"
  where l.type = 'REVALLE_MOVED_TO_UNIT' and l.data->>'fromUnitName' is null and l.data->>'v' is null
), marked as (
  select m.*, case when m."createdAt" - lag(m."createdAt") over w <= interval '10 seconds' then 0 else 1 end as novo
  from moved m window w as (partition by destino, actor order by m."createdAt", m.id)
), lotes as (
  select m.*, sum(novo) over (partition by destino, actor order by m."createdAt", m.id) as lote
  from marked m
)
select destino, actor, lote, min("createdAt") as inicio, max("createdAt") as fim, count(*) as eventos,
       count(distinct dono) as donos
from lotes
group by destino, actor, lote
having count(distinct dono) > 1
order by inicio;
```

- Uma execução por vez, junto com o **Organizar pelo RH** (a mesma trava): se um deles está rodando, o outro avisa e não
  faz nada.
- Pode rodar de novo: só faz o que ainda falta (o que voltou não volta de novo).
- Rotas: `revalle.people.repairSweep.preview` e `revalle.people.repairSweep.run` (só o admin). No log, só contagens e
  códigos. Suíte: `scripts/revalle/tests/repair-sweep.test.mjs`.

## Criar as unidades e os times

### Criar as 7 unidades

Em **Admin → Unidades e times**, na primeira vez a lista está vazia e mostra o botão **Criar as 7 unidades**. Ele cria
as 7 de uma vez, cada uma com os times padrão (se o admin já os criou). Pode clicar de novo: o que já existe não se repete. Se faltar
alguma, o botão vira **Criar as que faltam (N)**.

Quem cria a unidade vira dono dela e administra todos os times. Essa pessoa não pode sair da unidade.

A página **Unidades e times** agora cuida só de unidades e times. Para pôr ou tirar pessoas, use **Pessoas**. Na
unidade, **Ver as pessoas de {unidade}** abre a página Pessoas já filtrada.

### Outra unidade

Clique em **Nova unidade**, dê o nome e escolha a **Unidade no RH** na lista, para o RH sugerir a unidade das pessoas.
A unidade já nasce com os times padrão.
Sem escolha, vale o nome da unidade.

**Renomear** muda só o nome que aparece; a Unidade no RH continua a mesma.

### Unidade no RH

Cada unidade fica ligada a um valor da coluna `unidade` da base do RH. Na base real é o código, ex.: "RV-JZ". Aparece
na página da unidade ("Unidade no RH: …"). Para trocar:

1. Abra a unidade e, em **Unidade no RH**, clique em **Trocar**.
2. A lista mostra os valores de unidade da base do RH, cada um com quantas pessoas ativas tem (afastado conta), ex.:
   "RV-JZ · 364 pessoas". Digite para filtrar. Acima da lista aparece a escolhida; se ela não estiver na base do RH
   (ex.: a unidade ainda com o nome "Juazeiro"), a tela avisa. Na **Nova unidade**, **Limpar** volta a valer o nome.
3. Escolha e clique em **Salvar**.

- Duas unidades não podem usar o mesmo valor (sem acento nem maiúsculas). O que outra unidade já usa aparece como
  "Usada por …" e não dá para escolher; se alguém tentar mesmo assim, a tela recusa e diz qual unidade usa.
- Se a base do RH não responder (ou não tiver nenhuma unidade), a tela mostra um campo de texto com um aviso: digite o
  valor exatamente como está na base.
- Os times que já existem não mudam de nome.
- **Com o Sólides (v.55)**, a lista traz o nome da unidade no Sólides. Escolha assim:

  | Unidade do RevSign | Unidade no RH (Sólides) |
  |---|---|
  | Juazeiro | Juazeiro |
  | Bonfim | Senhor do Bonfim |
  | Petrolina | Pernambuco |
  | Ribeira do Pombal | Ribeira do Pombal |
  | Paulo Afonso | Paulo Afonso |
  | Alagoinhas | Alagoinhas |
  | Serrinha | Serrinha |

  Enquanto a unidade estiver com o código antigo ("RV-JZ"), o RH não acha ninguém nela. Não rode o Organizar pelo RH
  antes de trocar todas.
- "Criar as 7 unidades" e "Criar as que faltam" também reconhecem a unidade pelo nome: depois de trocar "Juazeiro"
  para "RV-JZ", não criam outra "Juazeiro". Se você renomear a unidade **e** trocar a Unidade no RH, o botão volta a
  achar que ela falta: não clique.

### Como a unidade do RH bate

A coluna `unidade` da base do RH bate com a unidade do RevSign quando, sem acento e sem maiúsculas:

- é igual à Unidade no RH (o código, ex.: "RV-JZ", bate assim), ou
- termina com ela, como palavra inteira (para as unidades ligadas por nome).

Exemplos: "Senhor do Bonfim" é a unidade **Bonfim**. "Juazeiro do Norte" **não** é **Juazeiro**.

### Setor do RH e time padrão

Na v.32 os times não vêm mais dos setores do RH. O setor só serve para **sugerir** um time padrão de mesmo nome ("Suas
unidades", Organizar pelo RH e Usar o do RH), depois de ajustado por uma regra só:

- sai o código da unidade no fim: " - JZ", "-JZ" ou " – JZ" quando é o código inteiro (também "RV - JZ") ou a
  última parte dele ("RV-JZ" → "JZ" e "RV-JZ"). Outro sufixo fica ("ESTAGIO - PE" numa unidade "RV-JZ" continua com o
  "PE");
- maiúsculas de título ("ESTAGIO" → "Estágio"), com as palavras de ligação de duas letras ou mais (de, da, do, das,
  dos, em, ao, na, no, com, para, por, sem...) em minúsculas no meio. Letra solta fica maiúscula ("Equipe A", "DP E
  RH"). As siglas TI, RH, DP, ADM, CD, SAC, PCP, SESMT e CIPA ficam em maiúsculas, e também qualquer palavra do RH toda
  em maiúsculas com até 3 letras ("PDV", "MKT", "II"). A barra fica ("ADM/JOVEM APRENDIZ" → "ADM/Jovem Aprendiz");
- acento nas palavras comuns de setor (estágio, armazém, logística, administração, manutenção, operação, segurança,
  serviços, crédito, cobrança e outras).

A comparação entre setor e time é sem acento e sem maiúsculas.

Com o Sólides (v.55), o setor chega sem o prefixo da unidade ("[JUAZEIRO] - Entrega" → "Entrega"), e dois setores vêm
com o nome do time padrão: "Entrega" → **Distribuição** e "Marketing e Cultura" → **Cultura e Marketing**.

### Papéis no time

- **Membro** (padrão): envia e assina. Vê só o que enviou ou recebeu para assinar, e altera só o que enviou (v.70).
- **Gerente**: vê e altera todos os documentos e pastas do time e gerencia o time. Token de API continua só com o administrador do
  sistema, e ele precisa ser gerente (ou administrador) do time para criar o token daquele time.
- **Administrador**: aparece só para leitura. O painel não muda esse papel.

## Financeiro e Contabilidade: as unidades de cada pessoa

Quem é do Financeiro ou da Contabilidade só vê e age nas notas fiscais das unidades que acompanha. A unidade da nota é
a unidade do time pelo qual a nota foi enviada. Desde a v.50, **cada nota é da revenda dela**: a unidade achada pelo CNPJ
da Revalle (tomadora/destinatária) no texto da nota vale no lugar da do envio, então um envio com notas de várias
revendas aparece para o Financeiro de cada uma, que vê e aprova só a sua (`notas-fiscais.md`, seção 10, "Notas de várias
revendas no mesmo envio").

Onde marcar: **Admin → Pessoas → Editar**. Ligue **Financeiro** ou **Contabilidade** e marque as unidades em **Notas
fiscais que acompanha** (não precisa ter time nelas). A própria pessoa também marca no bloco "Notas fiscais que você
acompanha" da tela "Suas unidades". O TI confere no filtro **Financeiro e Contabilidade**.

A regra vale em:

- a página **Notas fiscais**, as filas e os contadores do menu;
- a planilha;
- a página da nota e o PDF, também quando abertos pela lista do time;
- aprovar, corrigir a conta ou o centro de custo e cancelar (só o Financeiro; a Contabilidade só consulta).

Nota de outra unidade dá 404, mesmo quando a pessoa é destinatária do documento. Num envio com notas de várias revendas,
a página abre se uma nota for das unidades da pessoa; as outras aparecem sem ações ("quem aprova é o Financeiro de lá").
Cancelar e "Enviar de novo" são do envio inteiro: basta uma nota dele nas unidades da pessoa. Nos documentos comuns dos times, Financeiro e Contabilidade são como qualquer Membro: só
o seu.

**Sem unidades:** quem é do Financeiro ou da Contabilidade e não acompanha unidade nenhuma não vê nota nas filas. A
página Pessoas mostra "sem unidades: não vê nota nenhuma". A pessoa continua vendo as notas que ela mesma enviou ou
assina, como qualquer remetente, mas fora das filas.

O alerta de nota duplicada continua comparando todas as unidades. Se a outra nota for de unidade que a pessoa não
cobre, ela vê só a data, quem enviou e a situação, sem o título e sem o link.

## Nota fiscal só pelo time da unidade

Nota fiscal só sai de um time de unidade. Como o espaço pessoal está travado, todo envio já sai de um time. Se o time
não for de unidade, o envio de nota é recusado com:

> Nota fiscal deve ser enviada pelo time da sua unidade. Troque para o time no topo da tela.

- O diálogo de envio mostra o mesmo aviso quando a pessoa escolhe "Nota fiscal" fora de um time de unidade.
- Marcar como nota depois do envio também é recusado fora do time da unidade.
- A nova versão enviada pelo Financeiro segue a nota original e não é recusada.
- Pela API vale o mesmo: o token precisa ser do time da unidade. Token do espaço pessoal não cria nem envia mais nada.

Quem ainda não está em nenhum time de unidade não consegue enviar. Ponha a pessoa num time antes.

## Inativação pela folha (toda noite)

Toda noite, às **03:00**, o RevSign confere na base do RH quem está desligado e **desativa** a conta. Nunca apaga.

- O horário segue o fuso do container. O serviço `revsign` precisa de `TZ=America/Bahia`. Sem ele, roda às 03:00 UTC
  (meia-noite na Bahia).
- Só contas ativas com CPF vinculado ao e-mail. Contas sem CPF vinculado não são tocadas.
- "Desligado" usa a mesma lista de situações da lista de colaboradores ("inativ", "deslig", "demit", "rescis",
  "falecid" e parecidas). Afastado não é desligado.
- CPF com mais de uma linha no RH (readmissão) só é desativado se todas as linhas forem de saída. CPF que não está no
  RH não é tocado.
- A conta desativada perde as sessões abertas. Fica um registro com data e origem "folha", sem CPF no log.
- **Administradores do sistema nunca são desativados pela folha.** Se for o caso, o TI desativa à mão.
- **Base do RH fora do ar** (ou sem `COLABORADORES_DATABASE_URL`; com o Sólides, enquanto a primeira cópia não
  termina): não faz nada naquela noite. Com o Sólides, vale a cópia da última hora; desligado é quem tem `active` falso
  ou data de desligamento até hoje.
- **Documentos que a pessoa enviou e ainda esperam assinatura ficam parados**: quem assina vê que o remetente foi
  desativado, e o Financeiro não manda nova versão das notas dela. Para destravar: **Reativar** a conta (liga "Mantido
  ativo pelo TI"), concluir ou cancelar os documentos, e depois desativar à mão.
- Os documentos da pessoa desativada ficam no time da unidade. O Gerente do time e o admin continuam vendo.

### Trava de segurança

Se numa noite a folha indicaria mais contas do que o teto, **ninguém é desativado**. O log mostra só o código
`REVALLE_HR_SWEEP_CAP_EXCEEDED`.

- Teto padrão: o maior entre 10 e 5% das contas ativas com CPF vinculado.
- `NEXT_PRIVATE_REVALLE_HR_INACTIVATION_MAX` troca o teto por um número fixo (inteiro, `0` ou mais).
- Se a trava disparar, confira a base do RH antes. Se a demissão em massa for real, suba o teto, espere a noite
  seguinte e depois volte ao padrão.

### Na tela de usuários

Em **Admin → Usuários**:

- O botão **Inativados pela folha** mostra só as contas que a rotina desativou.
- **Reativar** libera a conta e liga a marca **Mantido ativo pelo TI**. Fica registrado quem reativou.
- Na página da pessoa aparece o aviso "Inativado pela folha", com **Reativar**, e o interruptor **Mantido ativo pelo
  TI**.
- Com a marca ligada, a rotina não desativa a conta, mesmo que a folha mostre desligado. Desligue a marca e a próxima
  noite volta a conferir.
- O botão de ativar conta do sistema também liga a marca quando quem desativou foi a folha.

## Zerar autenticador

Quando alguém troca de celular e perde o app autenticador:

1. Abra **Admin → Usuários** e a página da pessoa.
2. Clique em **Zerar autenticador** e confirme.

O autenticador da pessoa é desligado e fica registrado quem zerou. A pessoa volta a receber o código por e-mail. Até
recarregar a página, ela pode ainda ver o passo do autenticador: basta clicar em "Prefiro receber o código por e-mail".
Depois ela pode cadastrar o app de novo.

## Autenticador na assinatura

É opcional, por pessoa. Quem não cadastrou continua com o código por e-mail, como antes.

### Como a pessoa liga

1. Na própria conta, abra **Configurações → Segurança**.
2. Em **Autenticação de dois fatores**, clique em **Ativar 2FA** e leia o QR code com um app autenticador (Google
   Authenticator, Microsoft Authenticator ou outro).
3. Guarde os códigos de recuperação.

A tela diz: "O código do app autenticador também confirma as suas assinaturas, no lugar do código enviado por e-mail."

### Na hora de assinar

- Quem está logado na **própria conta** (a do e-mail que recebeu o documento) e tem o autenticador ligado vê "Digite
  o código do seu app autenticador" no lugar do código por e-mail.
- O botão **Prefiro receber o código por e-mail** volta ao código por e-mail.
- Em outra conta, ou sem login, o código do app não vale. Só o código por e-mail.
- Código errado conta tentativa, como o código por e-mail. Na 5ª, o link trava.

### O que fica registrado

O histórico do documento, o comprovante (certificado), a página `/verificar`, a prova e o passo "Assinado" da situação
de envio mostram **"Assinatura confirmada pelo app autenticador"**, com data, hora e usuário.
