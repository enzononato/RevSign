import { PDF, type PDFPage, PdfArray, PdfDict, PdfNumber, type PdfRef, rgb } from '@libpdf/core';

import { NEXT_PRIVATE_INTERNAL_WEBAPP_URL } from '../../../constants/app';
import { collaboratorNameText, layoutCollaboratorName } from '../../../revalle/collaborator-contract-name';
import { type PdfBoxCorners, pageViewBox, type SignatureRect } from '../../../revalle/collaborator-contract-rect';

// REVALLE (v.36): o nome de cada colaborador no PDF dele. Dentro do quadro "Nome do colaborador", um retângulo branco
// cobre o que estiver impresso (o texto original continua no arquivo, por baixo) e o nome vai em maiúsculas, preto,
// centralizado, numa linha. A fonte é a Noto Sans do app (a do carimbo e da anotação da nota), com acentos; não há
// arquivo em negrito na imagem. O libpdf guarda só as letras usadas da fonte (o PDF de cada pessoa cresce poucos KB;
// o subconjunto do pdf-lib perdia letras da Noto Sans).

/** Sem resposta da fonte em 15 s, desiste: o job tenta de novo (antes de a vez da planilha, 5 min, vencer). */
const FONT_TIMEOUT_MS = 15_000;

let fontBytes: Promise<ArrayBuffer> | null = null;

/** A fonte, buscada uma vez por processo (uma falha não fica guardada: a próxima chamada busca de novo). */
const loadFontBytes = async (): Promise<ArrayBuffer> => {
  if (!fontBytes) {
    fontBytes = fetch(`${NEXT_PRIVATE_INTERNAL_WEBAPP_URL()}/fonts/noto-sans.ttf`, {
      signal: AbortSignal.timeout(FONT_TIMEOUT_MS),
    }).then(async (response) => {
      if (!response.ok) {
        throw new Error(`Font request failed with ${response.status}`);
      }

      return await response.arrayBuffer();
    });

    void fontBytes.catch(() => {
      fontBytes = null;
    });
  }

  return await fontBytes;
};

/**
 * Os 4 números de `/MediaBox` ou `/CropBox` como estão no arquivo (herdados do nó pai, se a página não tem). O
 * `getMediaBox()` do libpdf devolve o segundo canto no lugar da largura e da altura: aqui se lê o arquivo direto.
 */
const boxCorners = (doc: PDF, page: PDFPage, name: 'MediaBox' | 'CropBox'): PdfBoxCorners | null => {
  const resolve = (ref: PdfRef) => doc.getObject(ref);
  let node: PdfDict | undefined = page.dict;

  for (let depth = 0; node && depth < 32; depth += 1) {
    const box = node.get(name, resolve);

    if (box instanceof PdfArray) {
      const values = [0, 1, 2, 3].map((index) => box.at(index, resolve));

      return values.every((value) => value instanceof PdfNumber)
        ? (values.map((value) => (value as PdfNumber).value) as unknown as PdfBoxCorners)
        : null;
    }

    const parent = node.get('Parent', resolve);

    node = parent instanceof PdfDict ? parent : undefined;
  }

  return null;
};

/**
 * O PDF do contrato com o nome desta pessoa no quadro. Devolve um arquivo novo; o PDF de entrada não muda. Letras que a
 * fonte não tem saem do nome (nunca derrubam o documento).
 */
export const stampCollaboratorName = async ({
  pdf,
  rect,
  name,
}: {
  pdf: Uint8Array;
  rect: SignatureRect;
  name: string;
}): Promise<Uint8Array> => {
  const doc = await PDF.load(pdf);
  const page = rect.page >= 1 && rect.page <= doc.getPageCount() ? doc.getPage(rect.page - 1) : null;

  if (!page) {
    throw new Error('COLLABORATOR_NAME_PAGE_MISSING');
  }

  const font = doc.embedFont(new Uint8Array(await loadFontBytes()));
  const upper = collaboratorNameText(name);
  const missing = new Set(font.getUnencodableCharacters(upper));
  const text = Array.from(upper)
    .filter((char) => !missing.has(char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

  // A parte da página que o assistente mostrou (o pdf.js usa a CropBox cortada pela MediaBox, com a origem dela).
  const view = pageViewBox(boxCorners(doc, page, 'MediaBox'), boxCorners(doc, page, 'CropBox'));
  const layout = layoutCollaboratorName({ text, rect, page: { ...view, rotation: page.rotation }, font });

  page.drawRectangle({
    x: layout.cover.x,
    y: layout.cover.y,
    width: layout.cover.width,
    height: layout.cover.height,
    color: rgb(1, 1, 1),
  });

  if (text && layout.size > 0) {
    page.drawText(text, {
      x: layout.x,
      y: layout.y,
      size: layout.size,
      font,
      color: rgb(0, 0, 0),
      rotate: { angle: layout.rotate },
    });
  }

  return await doc.save({ subsetFonts: true });
};

/**
 * Um nome de teste no PDF do modelo, antes da primeira linha: um problema que pegaria todas (fonte que não é fonte,
 * PDF que não abre depois do nome) para a planilha ali, e o job tenta de novo sem gastar nenhuma linha.
 */
export const assertCollaboratorNameStampWorks = async ({
  pdf,
  rect,
}: {
  pdf: Uint8Array;
  rect: SignatureRect;
}): Promise<void> => {
  const stamped = await PDF.load(await stampCollaboratorName({ pdf, rect, name: 'Teste' }));

  if (stamped.isEncrypted || stamped.getPageCount() < rect.page) {
    throw new Error('COLLABORATOR_NAME_STAMP_INVALID');
  }
};
