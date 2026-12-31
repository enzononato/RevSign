import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildRevalleStampLines,
  clampRevalleSignatureFieldSize,
  isRevalleStampOnlySignature,
  layoutRevalleStamp,
  REVALLE_SIGNATURE_FIELD_DEFAULT,
  REVALLE_SIGNATURE_FIELD_MIN,
} from './stamp';
import { REVALLE_STAMP_LOGO } from './stamp-logo';

// Largura aproximada da Noto Sans: 0,55 em por caractere (medida real: 0,45 a 0,57).
const measure = (text: string, size: number) => text.length * size * 0.55;
// Perto do real na linha mais longa (o endereço, em minúsculas: 0,46).
const measureNoto = (text: string, size: number) =>
  text.length * size * (text === text.toLocaleUpperCase('pt-BR') ? 0.56 : 0.46);

const input = {
  nome: 'João da Conceição',
  cpfMasked: '***.456.789-**',
  signedAt: new Date('2026-10-29T17:32:00Z'),
  verificationCode: '7KQ2-M9XA',
  baseUrl: 'https://assinatura.revalle.com.br/',
};

type Box = { x: number; y: number; width: number; height: number };

const A4 = { width: 595, height: 842 };

const overlaps = (a: Box | null, b: Box) =>
  a !== null && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const padrao = {
  width: (A4.width * REVALLE_SIGNATURE_FIELD_DEFAULT.width) / 100,
  height: (A4.height * REVALLE_SIGNATURE_FIELD_DEFAULT.height) / 100,
};
const minimo = {
  width: (A4.width * REVALLE_SIGNATURE_FIELD_MIN.width) / 100,
  height: (A4.height * REVALLE_SIGNATURE_FIELD_MIN.height) / 100,
};

describe('buildRevalleStampLines', () => {
  it('monta as 5 linhas exatas: nome em maiúsculas, CPF e data juntos, endereço sem https://', () => {
    expect(buildRevalleStampLines(input)).toEqual([
      'Assinado eletronicamente por',
      'JOÃO DA CONCEIÇÃO',
      'CPF ***.456.789-** | 29/10/2026 14:32',
      'Código de verificação: 7KQ2-M9XA',
      'Confira em assinatura.revalle.com.br/verificar',
    ]);
  });

  it('sem CPF (checagem desligada) sai "CPF não verificado" com a data', () => {
    expect(buildRevalleStampLines({ ...input, cpfMasked: null })[2]).toBe('CPF não verificado | 29/10/2026 14:32');
  });

  it('quem aprova sai como "Aprovado eletronicamente por"', () => {
    expect(buildRevalleStampLines({ ...input, isApproval: true })[0]).toBe('Aprovado eletronicamente por');
  });
});

describe('REVALLE_STAMP_LOGO', () => {
  it('é a mesma logo de revalle/brand/logo.svg', () => {
    const svg = readFileSync(path.resolve(__dirname, '../../../revalle/brand/logo.svg'), 'utf8');

    expect(svg).toContain(`viewBox="0 0 ${REVALLE_STAMP_LOGO.width} ${REVALLE_STAMP_LOGO.height}"`);
    expect([...svg.matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)].map(([, fill, d]) => ({ fill, d }))).toEqual(
      REVALLE_STAMP_LOGO.paths,
    );
  });
});

describe('layoutRevalleStamp', () => {
  const lines = buildRevalleStampLines(input);

  it.each([
    ['padrão', padrao, 6],
    ['mínimo', minimo, 5],
  ])('campo %s em A4: logo à esquerda e uma linha por informação, sem quebra', (_label, box, minFont) => {
    const layout = layoutRevalleStamp(lines, box, 'LOGO', measureNoto);

    expect(layout.lines).toEqual(lines);
    expect(layout.fontSize).toBeGreaterThanOrEqual(minFont);
    expect(layout.logoBox).not.toBeNull();
    expect(layout.drawingBox).toBeNull();
    expect(overlaps(layout.logoBox, layout.textBox)).toBe(false);
  });

  it('a logo mantém a proporção e não passa do campo', () => {
    for (const box of [padrao, minimo, { width: 500, height: 200 }, { width: 100, height: 200 }]) {
      const { logoBox } = layoutRevalleStamp(lines, box, 'LOGO', measure);

      if (!logoBox) {
        throw new Error(`sem logo em ${box.width}×${box.height}`);
      }

      expect(logoBox.width / logoBox.height).toBeCloseTo(REVALLE_STAMP_LOGO.width / REVALLE_STAMP_LOGO.height);
      expect(logoBox.y).toBeGreaterThanOrEqual(0);
      expect(logoBox.y + logoBox.height).toBeLessThanOrEqual(box.height);
      expect(logoBox.width).toBeLessThanOrEqual(64);
    }
  });

  it('nome muito comprido no campo mínimo: só o nome quebra', () => {
    const long = buildRevalleStampLines({
      ...input,
      nome: 'Maria Aparecida de Albuquerque Cavalcanti Figueiredo Santos',
    });
    const layout = layoutRevalleStamp(long, minimo, 'LOGO', measureNoto);

    expect(layout.level).toBe('FULL');
    expect(layout.logoBox).not.toBeNull();
    expect(layout.lines[0]).toBe(long[0]);
    expect(layout.lines.slice(-3)).toEqual(long.slice(2));
    expect(layout.lines.slice(1, -3).join(' ')).toBe(long[1]);
  });

  it('campo apertado (120×40): a logo pode sair, mas nenhuma linha passa da largura e CPF e código continuam', () => {
    const layout = layoutRevalleStamp(lines, { width: 120, height: 40 }, 'LOGO', measure);

    for (const line of layout.lines) {
      expect(measure(line, layout.fontSize)).toBeLessThanOrEqual(layout.textBox.width);
    }

    expect(layout.lines.length * layout.fontSize * layout.lineHeight).toBeLessThanOrEqual(layout.textBox.height);
    expect(layout.lines.join(' ')).toContain('***.456.789-**');
    expect(layout.lines.join(' ')).toContain('7KQ2-M9XA');
  });

  it('campo de 60×15 pt: sem logo nem endereço, em 5 pt, com nome, CPF, data e código', () => {
    const layout = layoutRevalleStamp(lines, { width: 60, height: 15 }, 'LOGO', measure);
    const text = layout.lines.join(' ');

    expect(layout.level).toBe('WITHOUT_URL');
    expect(layout.fontSize).toBe(5);
    expect(layout.logoBox).toBeNull();
    expect(text).toContain('CONCEIÇÃO');
    expect(text).toContain('***.456.789-**');
    expect(text).toContain('29/10/2026');
    expect(text).toContain('7KQ2-M9XA');
    expect(text).not.toContain('Confira');
  });

  it('quem desenhou antes da v.74: o desenho fica nos 40% da esquerda (ou de cima), sem logo', () => {
    const wide = layoutRevalleStamp(lines, { width: 300, height: 60 }, 'DRAWING', measure);
    const tall = layoutRevalleStamp(lines, { width: 100, height: 200 }, 'DRAWING', measure);

    expect(wide.drawingBox).toMatchObject({ x: 0, y: 0, height: 60 });
    expect(wide.drawingBox?.width).toBeCloseTo(120);
    expect(tall.drawingBox).toMatchObject({ x: 0, y: 0, width: 100 });
    expect(tall.drawingBox?.height).toBeCloseTo(80);

    for (const layout of [wide, tall]) {
      expect(layout.logoBox).toBeNull();
      expect(overlaps(layout.drawingBox, layout.textBox)).toBe(false);
    }

    expect(layoutRevalleStamp(lines, { width: 60, height: 15 }, 'DRAWING', measure).drawingBox).not.toBeNull();
  });
});

describe('isRevalleStampOnlySignature', () => {
  const field = { type: 'SIGNATURE' as const, inserted: true };

  it('assinatura inserida sem imagem e sem texto é "só carimbo"', () => {
    expect(
      isRevalleStampOnlySignature({ ...field, signature: { signatureImageAsBase64: null, typedSignature: null } }),
    ).toBe(true);
    expect(
      isRevalleStampOnlySignature({ ...field, signature: { signatureImageAsBase64: '', typedSignature: '  ' } }),
    ).toBe(true);
  });

  it('desenho, texto, campo não inserido ou outro tipo não são', () => {
    expect(
      isRevalleStampOnlySignature({ ...field, signature: { signatureImageAsBase64: 'data:x', typedSignature: null } }),
    ).toBe(false);
    expect(
      isRevalleStampOnlySignature({ ...field, signature: { signatureImageAsBase64: null, typedSignature: 'Ana' } }),
    ).toBe(false);
    expect(isRevalleStampOnlySignature({ ...field, inserted: false, signature: null })).toBe(false);
    expect(isRevalleStampOnlySignature({ ...field, signature: null })).toBe(false);
    expect(
      isRevalleStampOnlySignature({
        type: 'NAME',
        inserted: true,
        signature: { signatureImageAsBase64: null, typedSignature: null },
      }),
    ).toBe(false);
  });
});

describe('clampRevalleSignatureFieldSize', () => {
  it('campo pequeno sobe para o mínimo; campo maior fica como está', () => {
    expect(clampRevalleSignatureFieldSize({ width: 5, height: 2 })).toEqual(REVALLE_SIGNATURE_FIELD_MIN);
    expect(clampRevalleSignatureFieldSize({ width: 50, height: 20 })).toEqual({ width: 50, height: 20 });
  });
});
