import { z } from 'zod';

// REVALLE (v.22): contrato para colaboradores pela página própria. Os quadros de assinatura (representante e
// colaborador) chegam do assistente em % da página como ela aparece na tela (já girada), com a página contada a partir
// de 1 — a mesma convenção dos campos do Documenso, então o quadro (preso dentro da página) vira o campo sem conversão.

/** Quadro em % da página vista na tela; `page` começa em 1. */
export type SignatureRect = { page: number; positionX: number; positionY: number; width: number; height: number };

/** Menor quadro aceito, em % da página: dá para assinar dentro dele. */
export const SIGNATURE_RECT_MIN_WIDTH = 10;
export const SIGNATURE_RECT_MIN_HEIGHT = 4;

export const ZSignatureRectSchema = z.object({
  page: z.number().int().min(1).max(10_000),
  positionX: z.number().finite(),
  positionY: z.number().finite(),
  width: z.number().finite(),
  height: z.number().finite(),
});

/**
 * v.36: menor quadro "Nome do colaborador", em % da página. Mais baixo que o de assinatura: cobre só a linha do nome
 * impresso (1,5% de uma A4 são 12,6 pt).
 */
export const NAME_RECT_MIN_WIDTH = 5;
export const NAME_RECT_MIN_HEIGHT = 1.5;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const clampRect = (rect: SignatureRect, minWidth: number, minHeight: number): SignatureRect => {
  const width = clamp(rect.width, minWidth, 100);
  const height = clamp(rect.height, minHeight, 100);

  return {
    page: Math.max(1, Math.floor(rect.page)),
    positionX: clamp(rect.positionX, 0, 100 - width),
    positionY: clamp(rect.positionY, 0, 100 - height),
    width,
    height,
  };
};

/** O quadro preso dentro da página: tamanho entre o mínimo e 100%, e a posição sem passar da borda. */
export const clampSignatureRect = (rect: SignatureRect): SignatureRect =>
  clampRect(rect, SIGNATURE_RECT_MIN_WIDTH, SIGNATURE_RECT_MIN_HEIGHT);

/** v.36: o quadro "Nome do colaborador" preso dentro da página (mesma regra, com o mínimo dele). */
export const clampNameRect = (rect: SignatureRect): SignatureRect =>
  clampRect(rect, NAME_RECT_MIN_WIDTH, NAME_RECT_MIN_HEIGHT);

/**
 * v.36: o quadro do nome nasce logo abaixo do quadro verde (mesma página, x e largura). Se embaixo não cabe na página,
 * nasce logo acima dele: nunca em cima do quadro de assinatura.
 */
export const defaultNameRect = (collaborator: SignatureRect): SignatureRect => {
  const gap = 0.5;
  const height = 2.5;
  const below = collaborator.positionY + collaborator.height + gap;
  const positionY = below + height <= 100 ? below : Math.max(collaborator.positionY - gap - height, 0);

  return clampNameRect({
    page: collaborator.page,
    positionX: collaborator.positionX,
    positionY,
    width: collaborator.width,
    height,
  });
};

/** Um retângulo do PDF: canto de baixo à esquerda e tamanho, em pontos. */
export type PdfBox = { x: number; y: number; width: number; height: number };

/** Os 4 números de `/MediaBox` ou `/CropBox` (x1 y1 x2 y2, em qualquer ordem de cantos). */
export type PdfBoxCorners = readonly [number, number, number, number];

/** A US Letter que o pdf.js usa quando a página não tem `/MediaBox`. */
const LETTER_CORNERS: PdfBoxCorners = [0, 0, 612, 792];

const normalizeCorners = ([x1, y1, x2, y2]: PdfBoxCorners) =>
  [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)] as const;

/**
 * v.36: a parte da página que o pdf.js mostra (e onde o assistente desenha os quadros): a `/CropBox` cortada pela
 * `/MediaBox`, com o deslocamento da origem. CropBox ausente, ou fora da página: a MediaBox inteira.
 */
export const pageViewBox = (mediaBox: PdfBoxCorners | null, cropBox?: PdfBoxCorners | null): PdfBox => {
  const media = normalizeCorners(mediaBox ?? LETTER_CORNERS);
  let view = media;

  if (cropBox) {
    const crop = normalizeCorners(cropBox);
    const cut = [
      Math.max(media[0], crop[0]),
      Math.max(media[1], crop[1]),
      Math.min(media[2], crop[2]),
      Math.min(media[3], crop[3]),
    ] as const;

    if (cut[2] > cut[0] && cut[3] > cut[1]) {
      view = cut;
    }
  }

  return { x: view[0], y: view[1], width: view[2] - view[0], height: view[3] - view[1] };
};

export type PageGeometry = { width: number; height: number; rotation: 0 | 90 | 180 | 270 };

/**
 * O quadro (preso dentro da página) em pontos do PDF, na página sem a rotação e com a origem no canto de baixo à
 * esquerda (como o pdf-lib desenha). `page.width`/`page.height` são os da página sem rotação. Com `/Rotate` 90 a tela
 * mostra a página girada no sentido horário: o canto de cima à esquerda da tela é o (0, 0) do PDF. `clampRectToPage`
 * escolhe o mínimo do quadro (o de assinatura, ou o do nome com `clampNameRect`).
 */
export const mapRectToPage = (
  rect: SignatureRect,
  page: PageGeometry,
  clampRectToPage: (rect: SignatureRect) => SignatureRect = clampSignatureRect,
): { x: number; y: number; width: number; height: number } => {
  const { positionX, positionY, width, height } = clampRectToPage(rect);
  const { width: pageWidth, height: pageHeight } = page;
  const isQuarterTurn = page.rotation === 90 || page.rotation === 270;

  // Tamanho da página como aparece na tela.
  const viewWidth = isQuarterTurn ? pageHeight : pageWidth;
  const viewHeight = isQuarterTurn ? pageWidth : pageHeight;

  const left = (positionX / 100) * viewWidth;
  const top = (positionY / 100) * viewHeight;
  const boxWidth = (width / 100) * viewWidth;
  const boxHeight = (height / 100) * viewHeight;

  switch (page.rotation) {
    case 90:
      return { x: top, y: left, width: boxHeight, height: boxWidth };
    case 180:
      return { x: pageWidth - left - boxWidth, y: top, width: boxWidth, height: boxHeight };
    case 270:
      return { x: pageWidth - top - boxHeight, y: pageHeight - left - boxWidth, width: boxHeight, height: boxWidth };
    default:
      return { x: left, y: pageHeight - top - boxHeight, width: boxWidth, height: boxHeight };
  }
};
