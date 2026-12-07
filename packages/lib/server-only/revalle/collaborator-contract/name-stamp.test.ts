import { readFileSync } from 'node:fs';
import path from 'node:path';

import { degrees, PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { stampCollaboratorName } from './name-stamp';

// REVALLE (v.36): o PDF de cada colaborador traz o nome dele no quadro. A fonte vem do arquivo do app (o fetch do
// servidor é trocado por ele) e o texto é lido de volta com o pdf.js.

const FONT = readFileSync(path.join(__dirname, '../../../../../apps/remix/public/fonts/noto-sans.ttf'));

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
});
