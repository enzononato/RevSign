import type { PageRenderData } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { placeTextBoxText } from '@documenso/lib/revalle/text-box/text-box';
import { konvaTextFontFamily } from '@documenso/lib/universal/field-renderer/field-generic-items';
import { useMemo } from 'react';

import { measureTextOnScreen } from './measure-text';

// Do alto da linha (altura de linha 1) até a linha de base, em relação à fonte (Noto Sans).
const TOP_TO_BASELINE_RATIO = 0.89;

export type TextBoxViewItem = {
  id: string;
  page: number;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
  text: string;
};

/**
 * As caixas de texto de quem envia, somente leitura, por cima de uma página (quem assina e o visualizador do dono): o
 * texto em preto, no lugar, no tamanho e com as quebras que vão sair no PDF final. Sem moldura. Não recebe cliques (os
 * campos por cima continuam clicáveis).
 */
export const TextBoxesView = ({ boxes, pageData }: { boxes: TextBoxViewItem[]; pageData: PageRenderData }) => {
  const { pageWidth, pageHeight, scale, pageNumber } = pageData;

  const placed = useMemo(
    () =>
      boxes
        .filter((box) => box.page === pageNumber && box.text.trim())
        .map((box) => ({
          id: box.id,
          layout: placeTextBoxText({
            text: box.text,
            box: {
              x: (box.positionX / 100) * pageWidth,
              y: (box.positionY / 100) * pageHeight,
              width: (box.width / 100) * pageWidth,
              height: (box.height / 100) * pageHeight,
            },
            pageHeight,
            measure: measureTextOnScreen,
          }),
        })),
    [boxes, pageNumber, pageWidth, pageHeight],
  );

  if (placed.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] select-none" data-testid="revalle-text-boxes-view">
      {placed.map(({ id, layout }) =>
        layout.lines.map((line, index) => (
          <div
            key={`${id}-${index}`}
            className="absolute whitespace-pre text-black"
            data-testid="revalle-text-box-line"
            style={{
              left: line.x * scale,
              top: (line.baseline - layout.size * TOP_TO_BASELINE_RATIO) * scale,
              fontSize: layout.size * scale,
              lineHeight: 1,
              fontFamily: konvaTextFontFamily,
            }}
          >
            {line.text}
          </div>
        )),
      )}
    </div>
  );
};
