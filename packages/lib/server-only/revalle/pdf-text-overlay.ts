import { PDFDocument, type RGB } from '@cantoo/pdf-lib';
import { PDF } from '@libpdf/core';
import fontkit from '@pdf-lib/fontkit';

import { NEXT_PRIVATE_INTERNAL_WEBAPP_URL } from '../../constants/app';
import type { Measure, PlacedText } from '../../revalle/invoice/annotation-box';

/** Retângulo em % da página, como os campos. */
type PercentRect = { positionX: number; positionY: number; width: number; height: number };

export type TextOverlayContext = {
  /** Medidas da página como ela é vista (pt). */
  pageWidth: number;
  pageHeight: number;
  measure: Measure;
  /** % da página → pt, origem no topo-esquerda. */
  toPt: (rect: PercentRect) => { x: number; y: number; width: number; height: number };
};

/**
 * Escreve texto numa página do arquivo, numa página sobreposta (como o ramo V2 dos campos): as medidas são as de a página
 * ser vista, então a rotação é a mesma correção de lá. Fonte Noto Sans (acentos). `layout` devolve os blocos de texto
 * já postos (pt, origem no topo-esquerda). Página fora do arquivo (`documentPageCount`: o certificado e o log já podem
 * estar no fim de `pdfDoc` e nunca recebem texto): `'page-missing'`, sem escrever nada. Erros (fonte etc.) sobem para
 * quem chama decidir o log. Usado pelo bloco "Conta e centro de custo" e pela caixa de texto.
 */
export const drawTextOverlay = async ({
  pdfDoc,
  pageNumber,
  documentPageCount,
  color,
  layout,
}: {
  pdfDoc: PDF;
  pageNumber: number;
  documentPageCount: number;
  color: RGB;
  layout: (context: TextOverlayContext) => PlacedText[];
}): Promise<'drawn' | 'empty' | 'page-missing'> => {
  const page = pageNumber >= 1 && pageNumber <= documentPageCount ? pdfDoc.getPage(pageNumber - 1) : null;

  if (!page) {
    return 'page-missing';
  }

  const pageWidth = page.width;
  const pageHeight = page.height;

  const fontResponse = await fetch(`${NEXT_PRIVATE_INTERNAL_WEBAPP_URL()}/fonts/noto-sans.ttf`);

  if (!fontResponse.ok) {
    throw new Error(`Font request failed with ${fontResponse.status}`);
  }

  const fontBytes = await fontResponse.arrayBuffer();

  const overlay = await PDFDocument.create();

  overlay.registerFontkit(fontkit);

  const font = await overlay.embedFont(fontBytes);
  const overlayPage = overlay.addPage([pageWidth, pageHeight]);

  const toPt = (rect: PercentRect) => ({
    x: pageWidth * (rect.positionX / 100),
    y: pageHeight * (rect.positionY / 100),
    width: pageWidth * (rect.width / 100),
    height: pageHeight * (rect.height / 100),
  });
  const measure = (text: string, size: number) => font.widthOfTextAtSize(text, size);

  const blocks = layout({ pageWidth, pageHeight, measure, toPt });

  if (blocks.every((block) => block.lines.length === 0)) {
    return 'empty';
  }

  for (const block of blocks) {
    for (const line of block.lines) {
      overlayPage.drawText(line.text, {
        x: line.x,
        y: pageHeight - line.baseline,
        size: block.size,
        font,
        color,
      });
    }
  }

  const embeddedPage = await pdfDoc.embedPage(await PDF.load(await overlay.save()), 0);

  let translateX = 0;
  let translateY = 0;

  switch (page.rotation) {
    case 90:
      translateX = pageHeight;
      break;
    case 180:
      translateX = pageWidth;
      translateY = pageHeight;
      break;
    case 270:
      translateY = pageWidth;
      break;
  }

  page.drawPage(embeddedPage, { x: translateX, y: translateY, rotate: { angle: page.rotation } });

  return 'drawn';
};
