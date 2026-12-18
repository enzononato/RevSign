import { rgb } from '@cantoo/pdf-lib';
import type { PDF } from '@libpdf/core';

import { placeTextBoxText } from '../../../revalle/text-box/text-box';
import { logger } from '../../../utils/logger';
import { drawTextOverlay } from '../pdf-text-overlay';
import { findRevalleTextBoxes, type RevalleTextBoxData } from './text-box';

const TEXT_COLOR = rgb(0, 0, 0);

/** As caixas de texto com texto do envelope, para a selagem (caixa vazia não imprime nada). */
export const loadRevalleTextBoxesForSeal = async (envelopeId: string): Promise<RevalleTextBoxData[]> =>
  (await findRevalleTextBoxes(envelopeId)).filter((box) => box.text.trim().length > 0);

/**
 * Escreve, em preto, o texto de cada caixa do arquivo dentro dela (uma página sobreposta por página). Só nas páginas
 * do próprio arquivo, nunca no certificado. Falha numa página não impede a selagem: o log diz o envio, a página e o
 * motivo, sem o texto, e o PDF sai sem o texto daquela página.
 */
export const drawRevalleTextBoxes = async ({
  pdfDoc,
  envelopeId,
  boxes,
  envelopeItemId,
  documentPageCount,
}: {
  pdfDoc: PDF;
  envelopeId: string;
  boxes: RevalleTextBoxData[];
  envelopeItemId: string;
  /** Páginas do próprio arquivo: o certificado e o log já foram anexados ao fim de `pdfDoc` e não recebem o texto. */
  documentPageCount: number;
}) => {
  const byPage = new Map<number, RevalleTextBoxData[]>();

  for (const box of boxes) {
    if (box.envelopeItemId === envelopeItemId && box.text.trim()) {
      byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);
    }
  }

  for (const [pageNumber, pageBoxes] of byPage) {
    try {
      const result = await drawTextOverlay({
        pdfDoc,
        pageNumber,
        documentPageCount,
        color: TEXT_COLOR,
        layout: ({ pageHeight, measure, toPt }) =>
          pageBoxes.map((box) => placeTextBoxText({ text: box.text, box: toPt(box), pageHeight, measure })),
      });

      // A caixa numa página que não existe mais (o arquivo foi trocado por um mais curto): sai sem o texto.
      if (result === 'page-missing') {
        logger.error({
          msg: 'revalle text box: a página da caixa de texto não existe no PDF',
          envelopeId,
          page: pageNumber,
          boxes: pageBoxes.length,
          error: 'TextBoxPageMissing',
        });
      }
    } catch (error) {
      logger.error({
        msg: 'revalle text box: não foi possível escrever a caixa de texto no PDF',
        envelopeId,
        page: pageNumber,
        boxes: pageBoxes.length,
        error: error instanceof Error ? error.message : 'unknown',
      });
    }
  }
};
