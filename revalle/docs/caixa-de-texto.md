# Caixa de texto no documento (v.50)

Para quem: quem envia documentos e o TI. Explica a caixa de texto que quem envia arrasta para a página e escreve o que
quiser (até 96 letras), e como o texto chega a quem assina e ao PDF final. Vale para **qualquer documento**: nota fiscal,
contrato ou qualquer outro arquivo. O bloco "Conta e centro de custo", que é só da nota fiscal, está em
`notas-fiscais.md`, seção "A conta e o centro de custo no PDF final".

## Como usar

No editor, no passo **Adicionar campos**, há o botão **Texto**, logo abaixo de **Conta e centro de custo**.

1. Arraste o botão até a página (ou clique nele e depois clique na página; **Esc** desiste). A caixa aparece com
   "Escreva aqui" em cinza e já abre para escrever.
2. Escreva. O texto **quebra a linha sozinho** enquanto você digita, sem rolar para o lado. **Enter** não cria linha
   nova: termina a escrita (o texto é um parágrafo só; se colar um texto com várias linhas, as quebras viram espaço).
   Embaixo da caixa, o contador mostra quantas letras já foram usadas, por exemplo "40/96".
3. Para escrever de novo, **clique** na caixa. Para **mover**, arraste. Para **mudar o tamanho**, clique na caixa e puxe
   as alças. Para **tirar**, clique na caixa e no botão da lixeira, ao lado da etiqueta "Texto".

Regras:

- **Até 96 letras por caixa** (acentos contam uma letra cada). O servidor confere de novo: mais que isso é recusado.
- **Várias caixas por arquivo**, até **20**. Cada arquivo do envio tem as suas.
- A caixa **não é campo de assinatura**: não tem destinatário, não conta em "cada signatário precisa de assinatura em
  cada documento" e nunca trava o envio.
- Só se mexe enquanto o documento é **rascunho**, por quem pode editar os campos. Depois do envio, as caixas ficam como
  estavam.
- **Trocar o PDF** de um arquivo do rascunho apaga as caixas dele (elas eram do desenho da página antiga). Tirar o
  arquivo do envio também.
- Caixa vazia não sai em lugar nenhum.

## O que quem assina vê

Na tela de assinatura, o texto aparece **por cima da página**, em preto, no lugar, no tamanho e com as quebras de linha
com que vai sair no PDF final. Não tem moldura e não recebe cliques (os campos de assinatura continuam clicáveis).

Na página do documento, quem enviou (e quem pode abrir o documento no time) também vê o texto por cima da página
enquanto o documento está em rascunho ou pendente. Depois de concluído, o PDF final já traz o texto.

## No PDF final

A selagem escreve o texto **dentro da caixa**, em **preto**, alinhado em cima à esquerda, na mesma fonte da conta e do
centro (Noto Sans, com acentos).

- **Tamanho da letra:** começa em 10 pt e **encolhe** até 6 pt para caber na caixa. A linha **quebra por palavra**; uma
  palavra maior que a caixa quebra por letra. Se nem em 6 pt couber, o texto fica em 6 pt e passa da borda de baixo da
  caixa: **nunca é cortado**. No pé da página, ele sobe para não sair da folha.
- **Só nas páginas do próprio arquivo**, nunca nas páginas do certificado.
- Também no documento **recusado** (o PDF mostra o que quem assinou viu).
- **Só no PDF final.** O arquivo original não muda e o SHA-256 dele continua o mesmo.
- **Se o texto não puder ser escrito** (por exemplo, a fonte não carregou, ou a caixa ficou numa página que não existe
  mais), o documento é selado normalmente, sem o texto daquela página, e o motivo vai para o log do servidor
  (`revalle text box`, com o envio, a página e o código do erro, sem o texto). Resselar depois que o problema passar
  escreve o texto.
- **Reselagem pelo admin** parte do PDF original e escreve o texto de novo, sem duplicar.

## Cópias

As caixas vão junto, no mesmo lugar e com o mesmo texto, quando:

- um documento é criado a partir de um **modelo** (menos no arquivo cujo PDF foi trocado pela API na criação);
- o documento é **duplicado** ou **salvo como modelo**;
- o Financeiro cria uma **nova versão** da nota (troca de conta, correção do centro) e no **Enviar de novo** dela.

## Para o TI

- Tabela `RevalleTextBox` (uma linha por caixa: arquivo, página, posição e tamanho em % da página, texto).
- Rotas tRPC `revalle.textBox.find`, `create`, `update` e `delete`. Gravar exige o envelope que a pessoa abre no time da
  sessão, o arquivo dele e o envelope em rascunho (a mesma trava do bloco de conta e centro; sem acesso, 404; já
  enviado, 400). O texto é limpo no servidor: um parágrafo só, sem caracteres de controle, aparado, até 96 letras.
- O envelope da tela de assinatura leva só as caixas com texto **daquele** envelope.
- Teste de integração: `scripts/revalle/tests/text-box.test.mjs`.
