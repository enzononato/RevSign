# Farol mensal (v.30)

Para quem: TI, administradores e liderança. Explica a página **Admin → Farol mensal**, o que cada número quer dizer, o
retrato gravado no dia 1 e a página **Novidades**. O deploy da versão está em `deploy.md`, seção "Antes de atualizar
(farol mensal, v.30)".

## A página

Só o administrador do sistema abre (quem não é admin volta para o início; a API responde 403).

- **Mês:** o padrão é o último mês fechado. O mês corrente aparece como "(parcial)": os números são até agora e mudam a
  cada abertura. A lista vai até 24 meses para trás.
- **Unidade:** todas ou uma. Com uma unidade, contam os documentos e as notas dos times da unidade e as pessoas que são
  membros dela.
- **Baixar planilha (.csv):** uma linha por número (bloco, item, indicador, valor, mês anterior, variação), separada por
  ";", que abre direto no Excel. Também traz o ranking e as versões do mês. Só contagens e nomes de unidade e time.
- **Imprimir / PDF:** imprime só o farol (sem o menu azul nem os botões). Para PDF, escolha "Salvar como PDF" na janela
  de impressão do navegador.
- **Recalcular** (só mês fechado): calcula de novo e grava o retrato, com a data e "recalculado pelo admin".

Cada número mostra a variação em relação ao mês anterior: ▲ subiu, ▼ caiu, "igual", "▲ novo" (era 0) ou "—" (sem número
do mês anterior). A pílula fica verde quando a mudança é boa (mais uso, menos erro, menos tempo), vermelha quando é ruim
e cinza quando o número só informa (por exemplo, contas inativadas).

Os limites do mês são meia-noite do dia 1 no horário de Brasília (America/Bahia), seja qual for o fuso do servidor.

## O retrato do mês

No dia 1, às 06:00, a tarefa `internal.revalle-farol-monthly` grava o retrato do mês que fechou: um para todas as
unidades e um para cada unidade. A partir daí os números daquele mês ficam congelados: abrir o mês mostra o retrato
("Retrato gravado em …"), mesmo que algo antigo mude depois (por exemplo, uma nota aprovada com atraso).

- Se a tarefa rodar de novo, ela não mexe no retrato que já existe. Se falhar numa unidade, ela é tentada de novo e só
  grava o que falta.
- Mês fechado sem retrato (meses anteriores à v.30, ou unidade criada depois): a página calcula na hora e avisa "Mês
  fechado sem retrato gravado". **Recalcular** grava.
- O mês anterior usado na comparação também vem do retrato, quando existe.
- O horário segue o fuso do container (`TZ=America/Bahia`). Sem a variável, a tarefa roda às 06:00 UTC (03:00 na Bahia),
  ainda no dia 1, e grava o mesmo mês.

O retrato fica na tabela `RevalleFarolSnapshot` (mês "AAAA-MM", unidade "all" ou o id da organização, os números em
JSON, quando e por quem: tarefa ou admin). Não tem nome, e-mail nem CPF de pessoa.

## O que cada número quer dizer

Regras gerais:

- **Data de envio** de um documento = o primeiro evento "documento enviado" do histórico; sem ele (documento concluído
  no próprio envio), a data de criação. É a mesma data que o filtro de datas da lista **Notas fiscais** usa.
- Documentos excluídos depois do envio continuam contando (o uso aconteceu).
- **Notas fiscais:** "Enviadas" conta o **envio original** (a nova versão criada por "Corrigir conta" ou pela correção
  do centro entra em "Corrigidas"). "Aprovadas" e "Centro validado" contam **cada nota uma vez, pela versão mais
  recente**: uma nota corrigida antes da aprovação (a original fica substituída sem aprovação e a nova versão nasce
  aprovada) conta pela nova versão.

### 1. Pessoas

| Número | O que é |
|---|---|
| Usuários ativos no fim do mês | Contas criadas até o fim do mês e ativas naquele momento. Quem foi inativado e reativado é lido pelo histórico de situação; conta sem histórico vale a situação de hoje. Com unidade: membros da unidade (hoje). |
| Pessoas que entraram no mês | Pessoas diferentes com pelo menos um login com sucesso no mês (`SIGN_IN` do histórico de segurança). Login que falhou não conta. |
| Contas novas | Contas criadas no mês. |
| Contas inativadas pela folha | Contas inativadas pela rotina noturna da folha (v.26) no mês. |
| Contas inativadas à mão | Contas desativadas pelo TI em **Admin → Usuários** no mês. Só a partir da v.30 (antes o "Desativar conta" não guardava o registro). |

### 2. Documentos

| Número | O que é |
|---|---|
| Enviados | Documentos (inclusive notas fiscais e contratos para colaboradores) que saíram do rascunho no mês, pela data de envio. |
| Concluídos (selados) | Documentos concluídos no mês. |
| Recusados | Documentos em que alguém recusou no mês. |
| Cancelados | Documentos cancelados no mês. |
| Tempo médio do envio à conclusão | Dos concluídos no mês, a média do tempo entre o envio e a conclusão. Abaixo de 48 h aparece em horas; acima, em dias. Na planilha, sempre em horas. |

### 3. Notas fiscais (uso principal)

| Número | O que é |
|---|---|
| Enviadas | Notas fiscais (envio original) enviadas no mês. "Ver a lista" abre **Notas fiscais** com as datas do mês. |
| Aprovadas pelo Financeiro | Notas cuja versão mais recente ficou aprovada no mês (com várias notas no envio, quando todas ficaram aprovadas). A nota corrigida por "Corrigir conta" conta uma vez, pela nova versão. A aprovação copiada na correção do centro mantém a data antiga e não conta de novo. |
| Centro validado pela Contabilidade | Notas (cada cadeia de versões uma vez) com o centro de custo validado no mês, em qualquer versão. |
| Corrigidas (nova versão) | Versões substituídas no mês por "Corrigir conta" (Financeiro) ou pela correção do centro (Contabilidade). |
| Tempo médio do envio à aprovação | Das aprovadas no mês, a média do tempo entre o envio da primeira versão e a aprovação. |
| Conferência: ok / atenção / incompleta | Situação da conferência automática (v.29) das notas enviadas no mês, uma por arquivo de nota. "Pendente" não aparece. |
| Conferida na Receita: válida / problema | Notas marcadas no mês em "Conferir na Receita" (vale a última marcação de cada nota). |

### 4. Erros encontrados

| Número | O que é |
|---|---|
| E-mails que não saíram (erro de envio) | Tarefas de envio de e-mail que falharam de vez (depois das novas tentativas) no mês. Mostra "—" com uma unidade escolhida: o e-mail não tem unidade. |
| Contrato para colaboradores: convites com falha | Convites da fila do contrato para colaboradores que ficaram como "falhou" no mês. Leva à página **Contratos para colaboradores**. |
| Documentos não selados | Documentos prontos para selar (todos assinaram, ou alguém recusou) que continuavam sem selo, com a última assinatura antes do fim do mês e há mais de 1 hora. Nota retida pelo Financeiro (aguardando aprovação ou substituída) não é erro. É uma foto do momento do cálculo: no retrato, o dia 1 às 06:00. Leva a **Admin → Documentos não selados**. |
| Notas com atenção na conferência | O mesmo "Conferência: atenção" do bloco 3. Leva à lista de notas com o filtro "Com atenção na conferência" e as datas do mês. |
| Notas marcadas com problema na Receita | O mesmo "Conferida na Receita: problema" do bloco 3. |
| Recusas | O mesmo "Recusados" do bloco 2. |

### 5. Unidades e setores que mais usaram

Dois rankings, por unidade e por time (setor), ordenados pelos documentos enviados no mês. Cada linha traz documentos
enviados, notas enviadas e pessoas que acessaram (membros da unidade ou do time que entraram no mês). Mostra os 10
primeiros e "Ver todos".

Só aparecem as organizações marcadas como unidade e os times delas. Documentos enviados de fora das unidades (por
exemplo, do time "Contratos para colaboradores" ou de um espaço pessoal antigo) somam numa linha só, "Fora das
unidades", sem nome: o nome de um espaço pessoal pode ser o de uma pessoa.

### 6. O que mudou no mês

As versões publicadas no mês, lidas do registro de versões no código (`packages/lib/revalle/release-notes.ts`): versão,
data, 3 a 5 linhas em linguagem simples e o que ficou para depois. O mesmo registro alimenta a página **Novidades**.

## Página Novidades

Menu da conta (o cartão com o nome, embaixo do menu azul) → **Novidades**; no celular, o link **Novidades** fica no fim
do menu. Lista todas as versões, a mais recente primeiro. Qualquer pessoa logada abre.

**A cada versão nova:** acrescente a entrada no topo de `RELEASE_NOTES` em `packages/lib/revalle/release-notes.ts`, com a
data da publicação ("AAAA-MM-DD"). O Vitest (`packages/lib/revalle/farol/farol.test.ts`) confere a ordem, a tag e as 3 a
5 linhas.

## Privacidade

- O farol só lê o banco e só guarda contagens e nomes de unidade e time. A planilha e o retrato não têm nome, e-mail nem
  CPF de pessoa; o log da tarefa só tem contagens.
- Os rankings nunca mostram pessoas.
