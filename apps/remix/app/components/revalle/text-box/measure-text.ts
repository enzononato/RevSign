import { konvaTextFontFamily } from '@documenso/lib/universal/field-renderer/field-generic-items';

let context: CanvasRenderingContext2D | null = null;

/**
 * Mede o texto na fonte da tela (Noto Sans, a mesma do PDF final), em pt da página: a quebra de linha e o encolhimento
 * que o editor e o visualizador mostram são os da selagem. Sem canvas (servidor): uma estimativa.
 */
export const measureTextOnScreen = (text: string, size: number) => {
  if (typeof document === 'undefined') {
    return text.length * size * 0.55;
  }

  context ??= document.createElement('canvas').getContext('2d');

  if (!context) {
    return text.length * size * 0.55;
  }

  context.font = `${size}px ${konvaTextFontFamily}`;

  return context.measureText(text).width;
};
