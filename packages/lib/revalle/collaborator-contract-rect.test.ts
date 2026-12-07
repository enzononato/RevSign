import { describe, expect, it } from 'vitest';

import {
  clampNameRect,
  clampSignatureRect,
  defaultNameRect,
  mapRectToPage,
  NAME_RECT_MIN_HEIGHT,
  NAME_RECT_MIN_WIDTH,
  pageViewBox,
} from './collaborator-contract-rect';

const A4 = { width: 600, height: 800 };

describe('mapRectToPage', () => {
  it('keeps a box dragged to x 95% inside the page', () => {
    const rect = { page: 1, positionX: 95, positionY: 50, width: 20, height: 5 };

    expect(clampSignatureRect(rect)).toEqual({ page: 1, positionX: 80, positionY: 50, width: 20, height: 5 });

    const box = mapRectToPage(rect, { ...A4, rotation: 0 });

    expect(box.x + box.width).toBeCloseTo(600);
    expect(box).toEqual({ x: 480, y: 360, width: 120, height: 40 });
  });

  it('maps a 90° page: the screen top-left corner is the PDF origin', () => {
    // Na tela a página fica 800 de largura por 600 de altura.
    const box = mapRectToPage(
      { page: 2, positionX: 10, positionY: 20, width: 25, height: 10 },
      { ...A4, rotation: 90 },
    );

    expect(box).toEqual({ x: 120, y: 80, width: 60, height: 200 });
  });

  it('never goes below 10% x 4%, nor above the page', () => {
    expect(clampSignatureRect({ page: 1, positionX: -5, positionY: 120, width: 1, height: 0 })).toEqual({
      page: 1,
      positionX: 0,
      positionY: 96,
      width: 10,
      height: 4,
    });

    expect(clampSignatureRect({ page: 1, positionX: 0, positionY: 0, width: 300, height: 300 })).toMatchObject({
      width: 100,
      height: 100,
    });
  });
});

describe('clampNameRect (v.36)', () => {
  it('accepts a thin box (the printed name line), smaller than a signature box', () => {
    expect(clampNameRect({ page: 2, positionX: 20, positionY: 85, width: 30, height: 2 })).toEqual({
      page: 2,
      positionX: 20,
      positionY: 85,
      width: 30,
      height: 2,
    });
  });

  it('never goes below the name minimum nor outside the page', () => {
    expect(clampNameRect({ page: 0, positionX: 98, positionY: 101, width: 0, height: 0 })).toEqual({
      page: 1,
      positionX: 100 - NAME_RECT_MIN_WIDTH,
      positionY: 100 - NAME_RECT_MIN_HEIGHT,
      width: NAME_RECT_MIN_WIDTH,
      height: NAME_RECT_MIN_HEIGHT,
    });
  });

  it('maps to the page without growing to the signature minimum', () => {
    const box = mapRectToPage(
      { page: 1, positionX: 10, positionY: 90, width: 50, height: 2 },
      { ...A4, rotation: 0 },
      clampNameRect,
    );

    expect(box.x).toBeCloseTo(60);
    expect(box.y).toBeCloseTo(64);
    expect(box.width).toBeCloseTo(300);
    expect(box.height).toBeCloseTo(16);
  });
});

describe('pageViewBox (v.36): the box pdf.js shows, from the raw /MediaBox and /CropBox corners', () => {
  it('plain A4: the MediaBox itself', () => {
    expect(pageViewBox([0, 0, 595, 842])).toEqual({ x: 0, y: 0, width: 595, height: 842 });
  });

  it('MediaBox with an offset: width and height are x2 - x1 and y2 - y1', () => {
    expect(pageViewBox([20, 20, 615, 862])).toEqual({ x: 20, y: 20, width: 595, height: 842 });
  });

  it('smaller CropBox: the intersection of both', () => {
    expect(pageViewBox([20, 20, 615, 862], [50, 50, 545, 792])).toEqual({ x: 50, y: 50, width: 495, height: 742 });
    expect(pageViewBox([0, 0, 595, 842], [-10, 100, 300, 900])).toEqual({ x: 0, y: 100, width: 300, height: 742 });
  });

  it('corners in any order, and a CropBox outside the page falls back to the MediaBox', () => {
    expect(pageViewBox([615, 862, 20, 20])).toEqual({ x: 20, y: 20, width: 595, height: 842 });
    expect(pageViewBox([0, 0, 595, 842], [700, 900, 800, 1000])).toEqual({ x: 0, y: 0, width: 595, height: 842 });
  });

  it('no MediaBox: US Letter, like pdf.js', () => {
    expect(pageViewBox(null)).toEqual({ x: 0, y: 0, width: 612, height: 792 });
  });
});

describe('defaultNameRect (v.36): the name box starts next to the green box, never over it', () => {
  const overlaps = (a: { positionY: number; height: number }, b: { positionY: number; height: number }) =>
    a.positionY < b.positionY + b.height && b.positionY < a.positionY + a.height;

  it('just below the green box, same page, x and width', () => {
    const green = { page: 3, positionX: 56, positionY: 80, width: 36, height: 9 };
    const name = defaultNameRect(green);

    expect(name).toMatchObject({ page: 3, positionX: 56, width: 36 });
    expect(name.positionY).toBeGreaterThanOrEqual(89);
    expect(overlaps(name, green)).toBe(false);
  });

  it('green box at the bottom of the page: the name box goes just above it', () => {
    const green = { page: 1, positionX: 0, positionY: 91, width: 36, height: 9 };
    const name = defaultNameRect(green);

    expect(name.positionY + name.height).toBeLessThanOrEqual(91);
    expect(overlaps(name, green)).toBe(false);
  });
});
