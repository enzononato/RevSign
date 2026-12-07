import { readFileSync } from 'node:fs';
import path from 'node:path';

import { degrees, PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { assertCollaboratorNameStampWorks, stampCollaboratorName } from './name-stamp';

// REVALLE (v.36): o PDF de cada colaborador traz o nome dele no quadro. A fonte vem do arquivo do app (o fetch do
// servidor é trocado por ele) e o texto é lido de volta com o pdf.js.

const FONT = readFileSync(path.join(__dirname, '../../../../../apps/remix/public/fonts/inter-bold.ttf'));

const contractPdf = async (rotation = 0) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const label of ['Primeira página', 'Assinatura']) {
    const page = doc.addPage([595, 842]);

    page.drawText(label, { x: 40, y: 800, size: 12, font });
    page.drawText('NOME DE OUTRA PESSOA', { x: 200, y: 100, size: 10, font });
    page.setRotation(degrees(rotation));
  }

  return await doc.save();
};

const textOfPage = async (bytes: Uint8Array, pageNumber: number) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();

  return content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
};

/**
 * Página A4 com `/MediaBox [20 20 615 862]` e `/CropBox [50 50 545 792]`, toda preta na parte visível: o retângulo
 * branco aparece onde caiu.
 */
const offsetPdf = async (rotation = 0) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);

  page.setMediaBox(20, 20, 595, 842);
  page.setCropBox(50, 50, 495, 742);
  page.drawRectangle({ x: 50, y: 50, width: 495, height: 742, color: rgb(0, 0, 0) });
  page.setRotation(degrees(rotation));

  return await doc.save();
};

/** A página como o assistente a mostra (pdf.js, escala 1): os pixels e onde cada texto começa. */
const viewOf = async (bytes: Uint8Array) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const context = canvas.getContext('2d');

  await page.render({ canvasContext: context as never, viewport, canvas: canvas as never }).promise;

  const content = await page.getTextContent();
  const texts = content.items.flatMap((item) =>
    'str' in item && item.str.trim()
      ? [{ str: item.str, at: viewport.convertToViewportPoint(item.transform[4], item.transform[5]) }]
      : [],
  );

  return {
    width: viewport.width,
    height: viewport.height,
    isWhite: (x: number, y: number) => context.getImageData(Math.round(x), Math.round(y), 1, 1).data[0] > 200,
    texts,
  };
};

beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Promise.resolve(new Response(FONT, { status: 200 }))),
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('stampCollaboratorName', () => {
  it('writes the uppercase name with accents on the box page only', async () => {
    const original = await contractPdf();
    const stamped = await stampCollaboratorName({
      pdf: original,
      rect: { page: 2, positionX: 30, positionY: 86, width: 40, height: 2.5 },
      name: 'José da Conceição',
    });

    expect(await textOfPage(stamped, 2)).toContain('JOSÉ DA CONCEIÇÃO');
    expect(await textOfPage(stamped, 1)).not.toContain('JOSÉ');
    // O PDF de entrada não muda (é o do modelo, usado para todas as pessoas).
    expect(await textOfPage(original, 2)).not.toContain('JOSÉ');
  });

  it('keeps the original text in the file, under the white cover', async () => {
    const stamped = await stampCollaboratorName({
      pdf: await contractPdf(),
      rect: { page: 2, positionX: 30, positionY: 86, width: 40, height: 2.5 },
      name: 'Ana',
    });

    const text = await textOfPage(stamped, 2);

    expect(text).toContain('ANA');
    expect(text).toContain('NOME DE OUTRA PESSOA');
  });

  it('works on a page turned 90°', async () => {
    const stamped = await stampCollaboratorName({
      pdf: await contractPdf(90),
      rect: { page: 1, positionX: 10, positionY: 50, width: 40, height: 3 },
      name: 'Maria Teste da Silva',
    });

    expect(await textOfPage(stamped, 1)).toContain('MARIA TESTE DA SILVA');
  });

  it('drops letters the font does not have instead of failing', async () => {
    const stamped = await stampCollaboratorName({
      pdf: await contractPdf(),
      rect: { page: 1, positionX: 10, positionY: 50, width: 40, height: 3 },
      name: 'Ana 😀 Souza',
    });

    expect(await textOfPage(stamped, 1)).toContain('ANA SOUZA');
  });

  it('refuses a box on a page the PDF does not have', async () => {
    await expect(
      stampCollaboratorName({
        pdf: await contractPdf(),
        rect: { page: 3, positionX: 10, positionY: 50, width: 40, height: 3 },
        name: 'Ana',
      }),
    ).rejects.toThrow('COLLABORATOR_NAME_PAGE_MISSING');
  });

  it('offset MediaBox and smaller CropBox: the white cover and the name land on the wizard box', async () => {
    for (const rotation of [0, 90]) {
      const rect = { page: 1, positionX: 20, positionY: 30, width: 40, height: 4 };
      const view = await viewOf(await stampCollaboratorName({ pdf: await offsetPdf(rotation), rect, name: 'Ana' }));

      // A parte visível é a CropBox: 495 x 742 (742 x 495 girada).
      expect(Math.round(view.width)).toBe(rotation === 0 ? 495 : 742);

      const left = (rect.positionX / 100) * view.width;
      const top = (rect.positionY / 100) * view.height;
      const right = left + (rect.width / 100) * view.width;
      const bottom = top + (rect.height / 100) * view.height;

      // Branco por dentro (perto dos 4 cantos), preto logo fora (nos 4 lados).
      for (const [x, y] of [
        [left + 3, top + 3],
        [right - 3, top + 3],
        [left + 3, bottom - 3],
        [right - 3, bottom - 3],
      ]) {
        expect(view.isWhite(x, y), `rotação ${rotation}: (${x}, ${y}) dentro`).toBe(true);
      }

      for (const [x, y] of [
        [left - 3, (top + bottom) / 2],
        [right + 3, (top + bottom) / 2],
        [(left + right) / 2, top - 3],
        [(left + right) / 2, bottom + 3],
      ]) {
        expect(view.isWhite(x, y), `rotação ${rotation}: (${x}, ${y}) fora`).toBe(false);
      }

      // O nome começa dentro do quadro e fica no meio dele.
      const name = view.texts.find((text) => text.str.includes('ANA'));

      expect(name, `rotação ${rotation}: sem o nome`).toBeTruthy();

      const [x, y] = name?.at ?? [0, 0];

      expect(x).toBeGreaterThan(left);
      expect(x).toBeLessThan((left + right) / 2);
      expect(y).toBeGreaterThan((top + bottom) / 2);
      expect(y).toBeLessThan(bottom);
    }
  });

  it('the trial stamp passes on a good template', async () => {
    const rect = { page: 1, positionX: 10, positionY: 50, width: 40, height: 3 };

    await expect(assertCollaboratorNameStampWorks({ pdf: await contractPdf(), rect })).resolves.toBeUndefined();
  });

  it('the trial stamp throws when the font answer is not a font (the job retries, no row is spent)', async () => {
    // Módulo novo: sem a fonte já guardada pelos outros casos.
    vi.resetModules();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.resolve(new Response('<!doctype html><title>app</title>', { status: 200 }))),
    );

    try {
      const fresh = await import('./name-stamp');
      const rect = { page: 1, positionX: 10, positionY: 50, width: 40, height: 3 };

      await expect(fresh.assertCollaboratorNameStampWorks({ pdf: await contractPdf(), rect })).rejects.toThrow();
    } finally {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Promise.resolve(new Response(FONT, { status: 200 }))),
      );
    }
  });
});
