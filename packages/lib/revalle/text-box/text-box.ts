/**
 * A caixa de texto que quem envia arrasta para a página e escreve (v.50). Não é campo do Documenso: não tem destinatário
 * e não entra na regra "só assinatura". Vale em qualquer documento (nota, contrato, qualquer arquivo), várias por arquivo.
 * Página (a partir de 1) e posição em percentual da página, como os campos. Módulo puro: o editor, as rotas, o
 * visualizador de quem assina e a selagem usam as mesmas regras.
 */
import {
  ANNOTATION_BOX_PADDING_PT,
  type AnnotationBoxRect,
  clampPageRect,
  type Measure,
  type PlacedText,
  type PtBox,
  placeTextLayout,
  textBlockHeight,
  wrapLine,
} from '../invoice/annotation-box';

export type TextBoxRect = AnnotationBoxRect;

/** Até 96 letras por caixa (pedido do dono do produto). */
export const TEXT_BOX_MAX_LENGTH = 96;

/** Caixas por arquivo. */
export const TEXT_BOX_MAX_PER_ITEM = 20;

/** Tamanho inicial (% da página): cabem ~2 linhas na fonte 10, também numa folha A4 deitada. */
export const TEXT_BOX_DEFAULT: { width: number; height: number } = { width: 35, height: 5 };

/** A menor caixa aceita (% da página): uma linha curta na fonte mínima. */
export const TEXT_BOX_MIN: { width: number; height: number } = { width: 5, height: 2 };

/** Fonte do texto no PDF final: começa em 10 e encolhe até 6 antes de passar da caixa. */
export const TEXT_BOX_MAX_FONT_SIZE = 10;
export const TEXT_BOX_MIN_FONT_SIZE = 6;

/** Dentro da página e nunca menor que o mínimo. */
export const clampTextBox = (rect: TextBoxRect): TextBoxRect => clampPageRect(rect, TEXT_BOX_MIN);

// Caracteres de controle (C0, DEL e C1: a categoria Unicode Cc). Quebras e tabulações viram espaço antes.
const CONTROL_CHARS = /\p{Cc}/gu;
const LINE_BREAKS = /\r\n|[\r\n\t\v\f]|\p{Zl}|\p{Zp}/gu;

/**
 * O texto enquanto a pessoa digita: um parágrafo só (quebras e tabulações viram espaço), sem caracteres de controle. Não
 * apara as pontas (o espaço do fim é a próxima palavra chegando); o servidor apara.
 */
export const normalizeTextBoxInput = (text: string) => text.replace(LINE_BREAKS, ' ').replace(CONTROL_CHARS, '');

/** O texto gravado: o de `normalizeTextBoxInput`, aparado nas pontas. */
export const sanitizeTextBoxText = (text: string) => normalizeTextBoxInput(text).trim();

/** Texto aceito: até 96 letras depois de limpo. */
export const isTextBoxTextValid = (text: string) => sanitizeTextBoxText(text).length <= TEXT_BOX_MAX_LENGTH;

// Passo do encolhimento da fonte, em pt (o mesmo do bloco de conta e centro).
const SIZE_STEP = 0.5;

/**
 * As linhas do texto dentro da caixa: a maior fonte (de 10 até 6) em que o texto, quebrado por palavra na largura da
 * caixa, cabe na altura dela. Nem na mínima: fica na 6, quebrado, e passa da borda de baixo (nunca é cortado). A palavra
 * maior que a caixa quebra por letra. Texto vazio: nenhuma linha.
 */
export const layoutTextBoxText = ({
  text,
  boxWidthPt,
  boxHeightPt,
  measure,
  maxSize = TEXT_BOX_MAX_FONT_SIZE,
  minSize = TEXT_BOX_MIN_FONT_SIZE,
}: {
  text: string;
  boxWidthPt: number;
  boxHeightPt: number;
  measure: Measure;
  maxSize?: number;
  minSize?: number;
}): { size: number; lines: string[] } => {
  const clean = sanitizeTextBoxText(text);

  if (!clean) {
    return { size: maxSize, lines: [] };
  }

  for (let size = maxSize; size >= minSize; size -= SIZE_STEP) {
    const lines = wrapLine(clean, boxWidthPt, size, measure);

    if (textBlockHeight(lines.length, size) <= boxHeightPt) {
      return { size, lines };
    }
  }

  return { size: minSize, lines: wrapLine(clean, boxWidthPt, minSize, measure) };
};

/**
 * O texto na página, alinhado em cima à esquerda da caixa (com a mesma folga do bloco de conta e centro). `box` e o
 * retorno em pt, origem no topo-esquerda da página. No pé da página, o texto sobe inteiro até caber.
 */
export const placeTextBoxText = ({
  text,
  box,
  pageHeight,
  measure,
}: {
  text: string;
  box: PtBox;
  pageHeight: number;
  measure: Measure;
}): PlacedText => {
  const padding = ANNOTATION_BOX_PADDING_PT;
  const layout = layoutTextBoxText({
    text,
    boxWidthPt: Math.max(1, box.width - padding * 2),
    boxHeightPt: Math.max(1, box.height - padding * 2),
    measure,
  });

  return placeTextLayout({ layout, box, pageHeight });
};
