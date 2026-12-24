# Formulários (v.57)

A aba **Formulários** cria formulários e termos que os colaboradores respondem por um link, sem conta no RevSign. A
pessoa confirma o CPF e a data de nascimento na base do RH (Sólides), responde uma vez e recebe um protocolo.

## Quem usa

- **Administrador do sistema (TI):** vê a aba e **todos** os formulários, com o nome de quem criou.
- **Criador de formulários:** perfil dado pelo administrador em **Pessoas → Editar** (chave "Criador de formulários", vale
  na hora). Vê a aba e **só os formulários que criou**, com as respostas deles. O formulário de outra pessoa responde
  "não encontrado".
- Quem não tem o perfil não vê a aba; o endereço `/formularios` manda para o início.

## Os três tipos

| Tipo | O que a pessoa faz |
|---|---|
| Formulário | Responde as perguntas. |
| Termo "li e concordo" | Lê o texto, marca "Li e concordo" (e responde as perguntas, se houver). |
| Termo com assinatura do RevSign | Lê o texto, marca "Li e concordo" e segue direto para assinar no RevSign. |

Tipos de pergunta: texto curto, texto longo, escolha única, múltipla escolha, nota de 0 a 10 e data. Cada pergunta pode
ser obrigatória.

## Criar

**Formulários → Novo formulário**: tipo, título, apresentação, texto do termo (nos termos), perguntas, quem responde e
prazo.

- **Quem responde:** todos os ativos; unidades e setores (responde quem está numa das unidades marcadas **e** num dos
  setores marcados; sem acento e sem diferença de maiúsculas); ou, **só para o administrador** (v.58), uma lista de CPFs
  colada (com ou sem pontos; os inválidos aparecem antes de salvar). A lista com o "Quem falta" diria a quem é cada CPF.
- **Nomes de unidade e setor:** cada um aparece uma vez só. A unidade é a do RevSign ligada à "Unidade no RH" (o código
  "RV-AL" e "Alagoinhas" viram "Alagoinhas"); o setor vem sem a unidade e com o nome dos times padrão ("[JUAZEIRO] -
  Entrega" e "ENTREGA - JZ" viram "Distribuição"). A conferência, os resultados e a planilha usam os mesmos nomes.
- **Prazo:** depois dele o link para de aceitar respostas. **Encerrar** e **Reabrir** fazem o mesmo à mão.
- **Com respostas**, o tipo, o texto do termo e as perguntas não mudam mais (cada resposta guarda o que a pessoa viu).
  Título, apresentação, público e prazo continuam editáveis. Só dá para **apagar** um formulário sem respostas.
- Se o texto (título, apresentação, termo ou perguntas) mudar enquanto alguém está com a página aberta, o envio dessa
  pessoa é recusado com "O texto deste formulário mudou… Recarregue a página" (o registro é sempre do texto lido).

## Pré-visualizar (v.59)

**Pré-visualizar**, no construtor (antes ou depois de salvar) e na página do formulário (ao lado de **Editar**), abre a
página pública numa janela, como o colaborador vê: na largura do celular (390 px) ou na **Largura total**. Dá para passar
por todas as telas: CPF e data (qualquer CPF válido e data passam; **Usar dados de exemplo** preenche), as perguntas com
"Nome de exemplo · Cargo · Setor · Unidade", o "li e concordo" e o protocolo de exemplo. No termo com assinatura, um aviso
mostra onde a pessoa assina no RevSign. Nada vai para o servidor: nenhuma resposta é gravada, o RH não é consultado e
nenhum documento é criado. A página é a mesma da `/f/<código>` (`public-form-flow.tsx`), aberta em `/f/pre-visualizar`
num iframe, que recebe o formulário por mensagem da própria janela.

## Código no e-mail pessoal (v.60)

CPF e data de nascimento não são segredo (RH, gestor e holerite têm os dois). Nos termos, a página pede também um
**código de 6 números no e-mail pessoal**, para mostrar que quem assina tem a caixa de e-mail da pessoa (se ela contestar,
a empresa é que prova).

- **Onde liga:** no construtor, **Confirmação por e-mail**. Vem ligado nos termos novos ("li e concordo" e com
  assinatura) e desligado no formulário comum. Os termos de antes da v.60 ficam desligados até alguém ligar em
  **Editar** (dá para mudar com respostas; vale para as próximas).
- **Na página:** depois do CPF e da data, aparece o e-mail do Sólides **mascarado** (`jo****@gmail.com`) e a pergunta
  "Este e-mail é seu?". **Sim, é meu** manda o código para ele. **Não é meu e-mail** pede o e-mail da pessoa e manda o
  código para o digitado. Sem e-mail no Sólides, a página já pede o e-mail. O código vale 10 minutos, 5 tentativas;
  reenviar só depois de 60 segundos; no máximo 6 códigos por hora por CPF. Antes do código, nem o protocolo nem o
  endereço de assinar aparecem.
- **E-mail trocado (opção A, decisão do Enzo em 24/12):** quem informa outro e-mail responde e assina **na hora**, sem
  esperar o RH. O controle: a resposta fica marcada **"e-mail informado pela pessoa, não confirmado pelo RH"** (nos
  resultados, na planilha e impresso no termo assinado), o e-mail do Sólides recebe **"Informaram um novo e-mail no seu
  CPF"** e o admin acompanha em **Admin → Pessoas → E-mails pessoais informados** (busca, "confirmado pelo código" e
  planilha). Não há fila de aprovação.
- **Aviso depois:** "Você aceitou/assinou o termo X … Não foi você? Avise o RH" vai ao e-mail que recebeu o código e ao do
  Sólides, quando é outro. No termo com assinatura, sai quando o documento é selado.
- **Onde fica o e-mail do Sólides:** na tabela `RevalleHrPersonalEmail`, trocada inteira pela sincronização de toda
  hora. Só o código dos termos lê; nunca serve para entrar, cadastrar ou reconhecer conta, e nunca vai inteiro para o
  navegador. `RevalleHrPerson.email` continua só com o e-mail da empresa. O destinatário do documento continua o da v.58
  (e-mail da empresa ou o sintético): o e-mail pessoal só recebe o código e os avisos.
- **Para depois:** escrever o e-mail novo no Sólides (hoje o RevSign só lê).

## O link

Na página do formulário: o link `https://<RevSign>/f/<código>`, **Copiar**, **Abrir** e o **QR code** (dá para baixar em
SVG). O código do link é sorteado (10 letras e números).

Na página pública:

1. A pessoa informa **CPF e data de nascimento**. O RevSign confere na base do RH: tem de estar ativa, com a data certa e
   no público do formulário. Qualquer recusa (CPF que não existe, data errada, desligada, fora do público) tem a **mesma
   mensagem**: a página não revela se um CPF existe.
2. Aparecem o nome, o cargo, o setor e a unidade da pessoa, as perguntas e o termo.
3. Ao enviar, recebe o **protocolo** (`F-XXXX-XXXX`). Quem já respondeu e entra de novo vê o protocolo e a data; não
   responde outra vez (uma resposta por CPF, garantida no banco).

A conferência vale 2 horas para enviar. Limites: 10 **recusas** por CPF em 24 horas móveis (conferência certa não conta;
a tabela de limites guarda um HMAC do CPF com a chave de criptografia do servidor, nunca o CPF) e 600 pedidos por IP a
cada 15 minutos (uma unidade inteira pode sair pelo mesmo IP).

## Termo com assinatura

Ao enviar, o RevSign gera um PDF com o texto do termo, o protocolo e os dados da pessoa (nome, CPF, cargo, setor,
unidade e data) e abre a assinatura **na mesma visita**:

- A pessoa já foi identificada pelo CPF e pela data: o portão da assinatura **não pede o CPF de novo**, só o aceite do
  termo da assinatura eletrônica do RevSign.
- A página **não pede e-mail** (v.58). O destinatário sai do RH:
  - **com e-mail da empresa no RH:** é ele. O **código de 6 dígitos** e a **cópia assinada** vão para lá, como em todo
    documento;
  - **sem e-mail da empresa:** o destinatário é um endereço `resposta-…@formularios.revsign.invalid` (domínio reservado,
    não recebe e-mail; o cadastro e a criação de conta recusam). O documento sai **sem o código por e-mail** (a pessoa
    acabou de confirmar CPF e data na mesma visita) e sem lembretes.
- Depois de assinar, a pessoa volta para a página do formulário com o protocolo e **Baixar o termo assinado** (o link vale
  2 horas; se a selagem ainda não terminou, a página se atualiza sozinha). Depois disso, é só entrar de novo pelo link e
  confirmar CPF e data: aparece o botão de baixar.
- Mesmo com e-mail da empresa, a pessoa não precisa entrar com conta para assinar esse termo.
- O documento fica no time oculto "Contratos para colaboradores" de quem criou o formulário: não aparece em Documentos.
  Quem criou não recebe e-mail por documento; acompanha pela aba.
- Se a pessoa fechar a página antes de assinar, ela entra de novo pelo link, confirma CPF e data e aparece **Continuar
  para assinar**.
- Se ela **recusar** o termo (ou o documento for apagado), a resposta não prende o CPF: com o formulário aberto, ela entra
  de novo e responde outra vez (a resposta recusada sai dos resultados; o documento recusado continua no histórico).
- Em **Admin → Documentos**, esses documentos aparecem como **Termo de formulário**.

## Resultados

- **Respostas:** pessoa (CPF mascarado e protocolo), cargo, setor, unidade e data; **Ver respostas** abre as respostas da
  linha. No termo com assinatura, a situação (falta assinar, assinado, recusado, cancelado) e **Ver assinado** (o PDF
  selado; cada abertura fica em "Acessos ao conteúdo").
- **Filtros:** busca por nome ou protocolo, unidade, setor e cargo.
- **Quem falta:** quem está no público (ativo no RH hoje) e ainda não respondeu: nome, cargo, setor e unidade, **sem CPF**
  (v.58).
- **Baixar planilha:** CSV com `;`, com os filtros da tela, CPF mascarado, uma coluna por pergunta e, nos termos, o aceite
  ou a situação da assinatura. Célula que começa com `=`, `+`, `-`, `@`, tabulação ou retorno de carro vira texto.

## O que fica guardado

Cada resposta guarda o CPF, o nome, o cargo, o setor e a unidade do RH na hora, as respostas, o **instantâneo** do que a
pessoa viu (tipo, título, apresentação, termo e perguntas, em texto) com o **SHA-256** dele, o IP e o navegador. Tabelas:
`RevalleForm`, `RevalleFormResponse` e `RevalleFormCreator` (migração `20261223200000_revalle_v57_formularios`).

## Ainda não tem

Pesquisa anônima, perguntas condicionais, etapas, anexos, migrar os formulários do sistema antigo e editar perguntas
depois de haver respostas.
