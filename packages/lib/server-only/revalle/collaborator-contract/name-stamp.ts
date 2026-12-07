import { PDF, rgb } from '@libpdf/core';

import { NEXT_PRIVATE_INTERNAL_WEBAPP_URL } from '../../../constants/app';
import { collaboratorNameText, layoutCollaboratorName } from '../../../revalle/collaborator-contract-name';
import type { SignatureRect } from '../../../revalle/collaborator-contract-rect';

// REVALLE (v.36): o nome de cada colaborador no PDF dele. Dentro do quadro "Nome do colaborador", um retângulo branco
// cobre o que estiver impresso (o texto original continua no arquivo, por baixo) e o nome vai em maiúsculas, preto,
// centralizado, numa linha. A fonte é a Noto Sans do app (a do carimbo e da anotação da nota), com acentos; não há
// arquivo em negrito na imagem. O libpdf guarda só as letras usadas da fonte (o PDF de cada pessoa cresce poucos KB;
// o subconjunto do pdf-lib perdia letras da Noto Sans).

let fontBytes: Promise<ArrayBuffer> | null = null;

/** A fonte, buscada uma vez por processo (uma falha não fica guardada: a próxima chamada busca de novo). */
const loadFontBytes = async (): Promise<ArrayBuffer> => {
  if (!fontBytes) {
    fontBytes = fetch(`${NEXT_PRIVATE_INTERNAL_WEBAPP_URL()}/fonts/noto-sans.ttf`).then(async (response) => {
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

/** Busca a fonte antes de começar: sem ela, nenhum documento da lista sai (o job tenta de novo depois). */
export const preloadCollaboratorNameFont = async (): Promise<void> => {
  await loadFontBytes();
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

  const box = page.getMediaBox();
  const layout = layoutCollaboratorName({
    text,
    rect,
    page: { width: box.width, height: box.height, rotation: page.rotation },
    font,
  });

  page.drawRectangle({
    x: box.x + layout.cover.x,
    y: box.y + layout.cover.y,
    width: layout.cover.width,
    height: layout.cover.height,
    color: rgb(1, 1, 1),
  });

  if (text && layout.size > 0) {
    page.drawText(text, {
      x: box.x + layout.x,
      y: box.y + layout.y,
      size: layout.size,
      font,
      color: rgb(0, 0, 0),
      rotate: { angle: layout.rotate },
    });
  }

  return await doc.save({ subsetFonts: true });
};
