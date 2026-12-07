import { clampNameRect, mapRectToPage, type PageGeometry, type SignatureRect } from './collaborator-contract-rect';

// REVALLE (v.36): contrato para colaboradores com o quadro "Nome do colaborador". No PDF de cada pessoa, um retângulo
// branco cobre o quadro e o nome dela (o do RH; sem ele, o da planilha) é escrito em maiúsculas, numa linha,
// centralizado, com o maior tamanho de letra que caiba. Aqui só as contas (sem PDF), para o teste de unidade.

/** Teto da letra (o tamanho de um nome impresso num contrato): um quadro alto não vira um título. */
export const COLLABORATOR_NAME_MAX_FONT_SIZE = 12;

/** Altura das maiúsculas da Inter em negrito (2048 de 2816): é ela que fica no meio do quadro. */
export const COLLABORATOR_NAME_CAP_HEIGHT = 2048 / 2816;

/** O que a conta precisa da fonte (o `PDFFont` do pdf-lib serve). */
export type NameFont = {
  widthOfTextAtSize: (text: string, size: number) => number;
  /** Altura da linha (ascendente + descendente), com espaço para acento e cedilha. */
  heightAtSize: (size: number) => number;
};

/**
 * O nome como vai no PDF: uma linha, sem espaços repetidos, em maiúsculas (com os acentos). Acento separado da letra
 * (NFD) vira uma letra só (NFC): solto, ele seria desenhado na altura da minúscula, em cima da maiúscula.
 */
export const collaboratorNameText = (name: string): string =>
  name.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR').normalize('NFC');

/** Folga de cada lado, na horizontal: o texto não encosta na borda do quadro. */
const sidePadding = (width: number) => Math.min(1.5, width * 0.05);

/**
 * O maior tamanho de letra (em pt, com uma casa decimal, arredondado para baixo) em que o texto cabe numa linha dentro
 * do quadro, até o teto. Nome comprido encolhe o quanto for preciso, mesmo abaixo de 6 pt. Texto vazio: 0.
 */
export const fitCollaboratorNameFontSize = ({
  text,
  width,
  height,
  font,
}: {
  text: string;
  width: number;
  height: number;
  font: NameFont;
}): number => {
  if (!text) {
    return 0;
  }

  const widthAtOne = font.widthOfTextAtSize(text, 1);
  const heightAtOne = font.heightAtSize(1);
  const room = Math.max(width - 2 * sidePadding(width), 0);

  const fit = Math.min(
    COLLABORATOR_NAME_MAX_FONT_SIZE,
    widthAtOne > 0 ? room / widthAtOne : COLLABORATOR_NAME_MAX_FONT_SIZE,
    heightAtOne > 0 ? height / heightAtOne : COLLABORATOR_NAME_MAX_FONT_SIZE,
  );

  // Arredonda para baixo: o tamanho escolhido nunca passa do quadro.
  return Math.max(Math.floor(fit * 10) / 10, 0.1);
};

export type CollaboratorNameLayout = {
  /** O retângulo branco: o quadro inteiro, em pontos do PDF (página sem rotação, origem embaixo à esquerda). */
  cover: { x: number; y: number; width: number; height: number };
  /** Tamanho da letra; 0 = só o retângulo branco. */
  size: number;
  /** Início da linha de base do texto, em pontos do PDF. */
  x: number;
  y: number;
  /** Giro do texto (anti-horário, em graus): o mesmo da página, para ele ficar de pé na tela. */
  rotate: 0 | 90 | 180 | 270;
};

/**
 * Onde vão o retângulo branco e o nome. O quadro chega em % da página vista na tela (como os de assinatura); a página
 * pode ter `/Rotate`, e o texto gira junto para ficar na horizontal de quem lê. `page` é a parte visível da página
 * (`pageViewBox`: CropBox ∩ MediaBox, sem a rotação); `x` e `y` são a origem dela, somada em tudo o que sai daqui.
 */
export const layoutCollaboratorName = ({
  text,
  rect,
  page,
  font,
}: {
  text: string;
  rect: SignatureRect;
  page: PageGeometry & { x?: number; y?: number };
  font: NameFont;
}): CollaboratorNameLayout => {
  const local = mapRectToPage(rect, page, clampNameRect);
  const cover = { ...local, x: local.x + (page.x ?? 0), y: local.y + (page.y ?? 0) };
  const isQuarterTurn = page.rotation === 90 || page.rotation === 270;

  // O quadro como aparece na tela.
  const viewWidth = isQuarterTurn ? cover.height : cover.width;
  const viewHeight = isQuarterTurn ? cover.width : cover.height;

  const size = fitCollaboratorNameFontSize({ text, width: viewWidth, height: viewHeight, font });
  const textWidth = size > 0 ? font.widthOfTextAtSize(text, size) : 0;

  // Na tela: da borda esquerda do quadro até o começo do texto, e da borda de baixo até a linha de base.
  const fromLeft = (viewWidth - textWidth) / 2;
  const fromBottom = (viewHeight - COLLABORATOR_NAME_CAP_HEIGHT * size) / 2;

  switch (page.rotation) {
    case 90:
      // Tela: direita = +y do PDF, para baixo = +x.
      return { cover, size, rotate: 90, x: cover.x + cover.width - fromBottom, y: cover.y + fromLeft };
    case 180:
      // Tela: direita = -x, para baixo = +y.
      return {
        cover,
        size,
        rotate: 180,
        x: cover.x + cover.width - fromLeft,
        y: cover.y + cover.height - fromBottom,
      };
    case 270:
      // Tela: direita = -y, para baixo = -x.
      return { cover, size, rotate: 270, x: cover.x + fromBottom, y: cover.y + cover.height - fromLeft };
    default:
      return { cover, size, rotate: 0, x: cover.x + fromLeft, y: cover.y + fromBottom };
  }
};
