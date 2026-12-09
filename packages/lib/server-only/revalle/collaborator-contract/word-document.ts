import { PDFDocument, rgb } from '@cantoo/pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

import { mapRectToPage, type SignatureRect } from '../../../revalle/collaborator-contract-rect';
import { fillWordTemplate } from '../../../revalle/word-template';
import { convertWordToPdf } from './gotenberg';

// REVALLE (v.37): o PDF de cada colaborador a partir do Word. Os quadros de assinatura são desenhados uma vez, no
// modelo: o PDF da pessoa só vale se, dentro dos quadros (com folga), tem exatamente o texto do modelo no mesmo lugar e
// o mesmo número de páginas. Assim a assinatura do colaborador nunca cai em cima do texto e o recorte do quadro do
// representante (assinatura e carimbo, copiados do modelo assinado) encaixa sem emenda.

/** Folga em volta de cada quadro (pt): o carimbo pode encostar na borda. */
const REGION_PADDING_PT = 3;

/** Diferença de posição tolerada (pt) entre o modelo e o PDF da pessoa. */
const POSITION_TOLERANCE_PT = 0.75;

export type WordBoxKind = 'representative' | 'collaborator';

/**
 * `PAGES`: outro número de páginas. `MOVED`: o texto do modelo dos quadros para baixo (as linhas de assinatura, os nomes)
 * mudou de lugar, porque o texto acima ficou mais longo. `representative`/`collaborator`: texto novo dentro do quadro.
 */
export type WordLayoutProblem = 'PAGES' | 'MOVED' | WordBoxKind;

export type WordBoxes = Record<WordBoxKind, SignatureRect>;

type TextItem = { text: string; x: number; y: number; width: number; top: number };

type Area = { left: number; top: number; right: number; bottom: number };

const layoutError = () => Object.assign(new Error('WORD_LAYOUT_CHANGED'), { code: 'WORD_LAYOUT_CHANGED' });

/** O texto das páginas dos quadros (em pt, canto de cima à esquerda da página vista na tela) e a área de cada quadro. */
const readPages = async (pdf: Uint8Array, boxes: WordBoxes) => {
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(pdf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await task.promise;

  try {
    const pages = new Map<number, TextItem[]>();
    const areas = {} as Record<WordBoxKind, Area | null>;

    for (const kind of ['representative', 'collaborator'] as const) {
      const rect = boxes[kind];

      if (rect.page > doc.numPages) {
        areas[kind] = null;
        continue;
      }

      const page = await doc.getPage(rect.page);
      const viewport = page.getViewport({ scale: 1 });

      areas[kind] = {
        left: (rect.positionX / 100) * viewport.width - REGION_PADDING_PT,
        top: (rect.positionY / 100) * viewport.height - REGION_PADDING_PT,
        right: ((rect.positionX + rect.width) / 100) * viewport.width + REGION_PADDING_PT,
        bottom: ((rect.positionY + rect.height) / 100) * viewport.height + REGION_PADDING_PT,
      };

      if (!pages.has(rect.page)) {
        const content = await page.getTextContent();
        const items: TextItem[] = [];

        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) {
            continue;
          }

          const [, , , , x, baseline] = pdfjsLib.Util.transform(viewport.transform, item.transform);

          items.push({ text: item.str.trim(), x, y: baseline, width: item.width, top: baseline - item.height });
        }

        pages.set(rect.page, items);
      }

      page.cleanup();
    }

    return { pageCount: doc.numPages, pages, areas };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
};

const touches = (item: TextItem, area: Area) =>
  item.x < area.right && item.x + item.width > area.left && item.top < area.bottom && item.y > area.top;

const samePlace = (a: TextItem, b: TextItem) =>
  a.text === b.text && Math.abs(a.x - b.x) <= POSITION_TOLERANCE_PT && Math.abs(a.y - b.y) <= POSITION_TOLERANCE_PT;

/** O que mudou no PDF da pessoa em relação ao modelo (vazio = os quadros e as linhas de assinatura no mesmo lugar). */
export const compareWordLayout = async ({
  model,
  personal,
  boxes,
}: {
  model: Uint8Array;
  personal: Uint8Array;
  boxes: WordBoxes;
}): Promise<WordLayoutProblem[]> => {
  const [expected, actual] = await Promise.all([readPages(model, boxes), readPages(personal, boxes)]);
  const problems: WordLayoutProblem[] = [];

  if (expected.pageCount !== actual.pageCount) {
    problems.push('PAGES');
  }

  let hasMoved = false;

  for (const kind of ['representative', 'collaborator'] as const) {
    const area = expected.areas[kind];
    const page = boxes[kind].page;
    const before = expected.pages.get(page) ?? [];
    const after = actual.pages.get(page) ?? [];

    if (!area) {
      continue;
    }

    // Dentro do quadro: só o texto do modelo, no mesmo lugar (nada novo entrou).
    if (after.filter((item) => touches(item, area)).some((item) => !before.some((other) => samePlace(item, other)))) {
      problems.push(kind);
    }

    // Do quadro para baixo: o texto fixo do modelo (sem campo) continua no mesmo lugar.
    if (
      before
        .filter((item) => item.y > area.top && !item.text.includes('{{'))
        .some((item) => !after.some((other) => samePlace(item, other)))
    ) {
      hasMoved = true;
    }
  }

  if (hasMoved) {
    problems.push('MOVED');
  }

  return problems;
};

/**
 * Copia o quadro do representante (com a folga) do modelo assinado para o mesmo lugar do PDF da pessoa: um retângulo
 * branco por baixo e o recorte da página assinada por cima.
 */
export const copyRepresentativeBox = async ({
  personal,
  signedModel,
  rect,
}: {
  personal: Uint8Array;
  signedModel: Uint8Array;
  rect: SignatureRect;
}): Promise<Uint8Array> => {
  const doc = await PDFDocument.load(personal);
  const page = doc.getPage(rect.page - 1);
  const source = (await PDFDocument.load(signedModel)).getPage(rect.page - 1);
  const media = page.getMediaBox();
  const box = mapRectToPage(rect, { width: media.width, height: media.height, rotation: 0 });
  const region = {
    left: media.x + box.x - REGION_PADDING_PT,
    bottom: media.y + box.y - REGION_PADDING_PT,
    right: media.x + box.x + box.width + REGION_PADDING_PT,
    top: media.y + box.y + box.height + REGION_PADDING_PT,
  };
  const embedded = await doc.embedPage(source, region);

  page.drawRectangle({
    x: region.left,
    y: region.bottom,
    width: region.right - region.left,
    height: region.top - region.bottom,
    color: rgb(1, 1, 1),
  });
  page.drawPage(embedded, { x: region.left, y: region.bottom });

  return await doc.save();
};

/** Preenche o Word, converte e confere o layout contra o modelo. */
export const renderWordDocument = async ({
  docx,
  values,
  model,
  boxes,
}: {
  docx: Uint8Array;
  values: Record<string, string>;
  model: Uint8Array;
  boxes: WordBoxes;
}): Promise<{ pdf: Uint8Array; problems: WordLayoutProblem[] }> => {
  const pdf = await convertWordToPdf(fillWordTemplate(docx, values));

  return { pdf, problems: await compareWordLayout({ model, personal: pdf, boxes }) };
};

/**
 * O PDF desta pessoa, pronto para virar o documento dela: os dados no texto e a assinatura do representante no quadro
 * azul. Layout diferente do modelo: erro `WORD_LAYOUT_CHANGED` (só esta linha falha).
 */
export const buildPersonalWordPdf = async ({
  docx,
  values,
  model,
  signedModel,
  boxes,
}: {
  docx: Uint8Array;
  values: Record<string, string>;
  model: Uint8Array;
  signedModel: Uint8Array;
  boxes: WordBoxes;
}): Promise<Uint8Array> => {
  const { pdf, problems } = await renderWordDocument({ docx, values, model, boxes });

  if (problems.length > 0) {
    throw layoutError();
  }

  return await copyRepresentativeBox({ personal: pdf, signedModel, rect: boxes.representative });
};
