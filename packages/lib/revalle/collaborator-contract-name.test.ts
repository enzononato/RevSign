import { readFileSync } from 'node:fs';
import path from 'node:path';

import { PDF } from '@libpdf/core';
import { describe, expect, it } from 'vitest';

import {
  COLLABORATOR_NAME_CAP_HEIGHT,
  COLLABORATOR_NAME_MAX_FONT_SIZE,
  collaboratorNameText,
  fitCollaboratorNameFontSize,
  layoutCollaboratorName,
  type NameFont,
} from './collaborator-contract-name';

// Letra de largura fixa (0,6 do tamanho) e linha de 1,362 do tamanho, como a Noto Sans.
const MONO: NameFont = {
  widthOfTextAtSize: (text, size) => text.length * 0.6 * size,
  heightAtSize: (size) => 1.362 * size,
};

const A4 = { width: 600, height: 800 };

describe('collaboratorNameText', () => {
  it('uppercases, keeps the accents and makes one line', () => {
    expect(collaboratorNameText('  joão da\tconceição\návila ')).toBe('JOÃO DA CONCEIÇÃO ÁVILA');
    expect(collaboratorNameText('Maria Teste da Silva')).toBe('MARIA TESTE DA SILVA');
    expect(collaboratorNameText('   ')).toBe('');
  });

  it('joins decomposed accents (NFD) into one letter', () => {
    const decomposed = 'Jose\u0301 Conceic\u0327a\u0303o';

    expect(collaboratorNameText(decomposed)).toBe('JOSÉ CONCEIÇÃO');
    expect(collaboratorNameText(decomposed)).toHaveLength('JOSÉ CONCEIÇÃO'.length);
  });
});

describe('fitCollaboratorNameFontSize', () => {
  it('short name: the box height decides', () => {
    const size = fitCollaboratorNameFontSize({ text: 'ANA', width: 300, height: 16, font: MONO });

    expect(size).toBeCloseTo(11.7, 1);
    expect(MONO.heightAtSize(size)).toBeLessThanOrEqual(16);
  });

  it('long name: the box width decides, and the text fits inside', () => {
    const text = 'MARIA APARECIDA DOS SANTOS OLIVEIRA DE ALBUQUERQUE CAVALCANTI';
    const size = fitCollaboratorNameFontSize({ text, width: 300, height: 16, font: MONO });

    expect(size).toBeLessThan(11.7);
    expect(MONO.widthOfTextAtSize(text, size)).toBeLessThanOrEqual(300);
  });

  it('never above the maximum, even in a big box', () => {
    expect(fitCollaboratorNameFontSize({ text: 'ANA', width: 500, height: 300, font: MONO })).toBe(
      COLLABORATOR_NAME_MAX_FONT_SIZE,
    );
  });

  it('below 6 pt when nothing bigger fits: it shrinks until it fits', () => {
    const text = 'MARIA APARECIDA DOS SANTOS OLIVEIRA DE ALBUQUERQUE CAVALCANTI';
    const size = fitCollaboratorNameFontSize({ text, width: 60, height: 16, font: MONO });

    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(6);
    expect(MONO.widthOfTextAtSize(text, size)).toBeLessThanOrEqual(60);
  });

  it('empty name: nothing to write', () => {
    expect(fitCollaboratorNameFontSize({ text: '', width: 300, height: 16, font: MONO })).toBe(0);
  });

  it('accents: the real Noto Sans has every letter and the name fits', () => {
    const pdf = PDF.create();
    const fontPath = path.join(__dirname, '../../../apps/remix/public/fonts/inter-bold.ttf');
    const font = pdf.embedFont(new Uint8Array(readFileSync(fontPath)));
    const text = collaboratorNameText('José da Conceição Ávila Müller Gonçalves');
    const size = fitCollaboratorNameFontSize({ text, width: 150, height: 14, font });

    expect(size).toBeGreaterThan(4);
    expect(font.widthOfTextAtSize(text, size)).toBeLessThanOrEqual(150);
    expect(font.heightAtSize(size)).toBeLessThanOrEqual(14);
    expect(font.canEncode(text)).toBe(true);
  });
});

describe('layoutCollaboratorName', () => {
  it('upright page: white cover over the box, text centered on both axes', () => {
    const rect = { page: 1, positionX: 10, positionY: 90, width: 50, height: 2 };
    const layout = layoutCollaboratorName({ text: 'ANA', rect, page: { ...A4, rotation: 0 }, font: MONO });

    expect(layout.cover.x).toBeCloseTo(60);
    expect(layout.cover.y).toBeCloseTo(64);
    expect(layout.cover.width).toBeCloseTo(300);
    expect(layout.cover.height).toBeCloseTo(16);
    expect(layout.rotate).toBe(0);

    const textWidth = MONO.widthOfTextAtSize('ANA', layout.size);

    expect(layout.x + textWidth / 2).toBeCloseTo(60 + 150);
    // A altura das maiúsculas fica no meio do quadro.
    expect(layout.y + (COLLABORATOR_NAME_CAP_HEIGHT * layout.size) / 2).toBeCloseTo(64 + 8);
  });

  it('visible box with an offset (MediaBox [20 20 615 862] cut by CropBox [50 50 545 792]): measured from it', () => {
    const view = { x: 50, y: 50, width: 495, height: 742 };
    const rect = { page: 1, positionX: 20, positionY: 30, width: 40, height: 4 };
    const layout = layoutCollaboratorName({ text: 'ANA', rect, page: { ...view, rotation: 0 }, font: MONO });

    // Da esquerda: 50 + 20% de 495. De cima: 30% de 742, então o pé do quadro fica em 50 + 742 - 222,6 - 29,68.
    expect(layout.cover.x).toBeCloseTo(50 + 99);
    expect(layout.cover.width).toBeCloseTo(198);
    expect(layout.cover.height).toBeCloseTo(29.68);
    expect(layout.cover.y).toBeCloseTo(50 + 742 - 222.6 - 29.68);
    expect(layout.x + MONO.widthOfTextAtSize('ANA', layout.size) / 2).toBeCloseTo(50 + 99 + 99);
  });

  it('page turned 90°: the text turns with it and stays centered in the box', () => {
    const rect = { page: 1, positionX: 10, positionY: 20, width: 25, height: 4 };
    const layout = layoutCollaboratorName({ text: 'ANA', rect, page: { ...A4, rotation: 90 }, font: MONO });

    // Na tela a página tem 800 x 600: o quadro tem 200 x 24 na tela e 24 x 200 no PDF.
    expect(layout.cover.width).toBeCloseTo(24);
    expect(layout.cover.height).toBeCloseTo(200);
    expect(layout.rotate).toBe(90);

    const textWidth = MONO.widthOfTextAtSize('ANA', layout.size);

    // O texto corre no sentido +y do PDF (a direita da tela).
    expect(layout.y + textWidth / 2).toBeCloseTo(layout.cover.y + layout.cover.height / 2);
    // A linha de base fica abaixo do meio na tela, que é o x maior do PDF.
    expect(layout.x - (COLLABORATOR_NAME_CAP_HEIGHT * layout.size) / 2).toBeCloseTo(
      layout.cover.x + layout.cover.width / 2,
    );
  });

  it('page turned 180° and 270°: centered too', () => {
    const rect = { page: 1, positionX: 30, positionY: 40, width: 40, height: 3 };

    for (const rotation of [180, 270] as const) {
      const layout = layoutCollaboratorName({ text: 'ANA', rect, page: { ...A4, rotation }, font: MONO });
      const half = MONO.widthOfTextAtSize('ANA', layout.size) / 2;
      const cap = (COLLABORATOR_NAME_CAP_HEIGHT * layout.size) / 2;
      const centerX = layout.cover.x + layout.cover.width / 2;
      const centerY = layout.cover.y + layout.cover.height / 2;

      expect(layout.rotate).toBe(rotation);

      if (rotation === 180) {
        expect(layout.x - half).toBeCloseTo(centerX);
        expect(layout.y - cap).toBeCloseTo(centerY);
      } else {
        expect(layout.y - half).toBeCloseTo(centerY);
        expect(layout.x + cap).toBeCloseTo(centerX);
      }
    }
  });
});
