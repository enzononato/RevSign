import { describe, expect, it } from 'vitest';

import { ANNOTATION_BOX_PADDING_PT, textBlockHeight } from '../invoice/annotation-box';
import {
  clampTextBox,
  isTextBoxTextValid,
  layoutTextBoxText,
  normalizeTextBoxInput,
  placeTextBoxText,
  sanitizeTextBoxText,
  TEXT_BOX_DEFAULT,
  TEXT_BOX_MAX_LENGTH,
  TEXT_BOX_MIN,
} from './text-box';

const measure = (text: string, size: number) => text.length * size * 0.55;
const words = (text: string) => text.split(/\s+/).filter(Boolean);

describe('texto da caixa', () => {
  it('troca quebras e tabulações por espaço e tira caracteres de controle', () => {
    expect(normalizeTextBoxInput('Centro 201\nConta 3.1.01\r\nobs\tfinal')).toBe('Centro 201 Conta 3.1.01 obs final');
    expect(normalizeTextBoxInput('a\u0000b\u0007c\u007fd\u009be')).toBe('abcde');
  });

  it('mantém o espaço do fim enquanto digita, mas o texto gravado é aparado', () => {
    expect(normalizeTextBoxInput('Pagar até ')).toBe('Pagar até ');
    expect(sanitizeTextBoxText('  Pagar até 10/01  \n')).toBe('Pagar até 10/01');
  });

  it('aceita até 96 letras depois de limpo e recusa mais', () => {
    expect(isTextBoxTextValid('a'.repeat(TEXT_BOX_MAX_LENGTH))).toBe(true);
    expect(isTextBoxTextValid(`  ${'a'.repeat(TEXT_BOX_MAX_LENGTH)}  `)).toBe(true);
    expect(isTextBoxTextValid('a'.repeat(TEXT_BOX_MAX_LENGTH + 1))).toBe(false);
    expect(isTextBoxTextValid('')).toBe(true);
  });

  it('acentos contam uma letra cada', () => {
    expect(isTextBoxTextValid('ç'.repeat(TEXT_BOX_MAX_LENGTH))).toBe(true);
  });
});

describe('clampTextBox', () => {
  it('põe a caixa dentro da página e no tamanho mínimo', () => {
    expect(clampTextBox({ page: 0, positionX: 98, positionY: -3, width: 1, height: 0 })).toEqual({
      page: 1,
      positionX: 100 - TEXT_BOX_MIN.width,
      positionY: 0,
      width: TEXT_BOX_MIN.width,
      height: TEXT_BOX_MIN.height,
    });
  });

  it('o tamanho inicial passa do mínimo', () => {
    expect(TEXT_BOX_DEFAULT.width).toBeGreaterThan(TEXT_BOX_MIN.width);
    expect(TEXT_BOX_DEFAULT.height).toBeGreaterThan(TEXT_BOX_MIN.height);
  });
});

describe('layoutTextBoxText', () => {
  const text = 'Centro de custo 201 Armazém, conta 3.1.01 Serviços de terceiros, pagar até dia 10';

  it('texto vazio não tem linhas', () => {
    expect(layoutTextBoxText({ text: '   ', boxWidthPt: 100, boxHeightPt: 30, measure }).lines).toEqual([]);
  });

  it('texto curto numa caixa larga: fonte 10, uma linha', () => {
    expect(layoutTextBoxText({ text: 'Pagar até 10/01', boxWidthPt: 200, boxHeightPt: 20, measure })).toEqual({
      size: 10,
      lines: ['Pagar até 10/01'],
    });
  });

  it('quebra por palavra na largura da caixa sem perder nenhuma palavra', () => {
    const layout = layoutTextBoxText({ text, boxWidthPt: 150, boxHeightPt: 200, measure });

    expect(layout.size).toBe(10);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(words(layout.lines.join(' '))).toEqual(words(text));

    for (const line of layout.lines) {
      expect(measure(line, layout.size)).toBeLessThanOrEqual(150);
    }
  });

  it('encolhe a fonte para caber na altura da caixa', () => {
    const layout = layoutTextBoxText({ text, boxWidthPt: 150, boxHeightPt: 30, measure });

    expect(layout.size).toBeLessThan(10);
    expect(layout.size).toBeGreaterThanOrEqual(6);
    expect(textBlockHeight(layout.lines.length, layout.size)).toBeLessThanOrEqual(30);
    expect(words(layout.lines.join(' '))).toEqual(words(text));
  });

  it('nem na fonte 6 cabe: fica na 6, quebrado, sem cortar nada', () => {
    const layout = layoutTextBoxText({ text, boxWidthPt: 60, boxHeightPt: 8, measure });

    expect(layout.size).toBe(6);
    expect(textBlockHeight(layout.lines.length, layout.size)).toBeGreaterThan(8);
    expect(words(layout.lines.join(' '))).toEqual(words(text));
  });

  it('palavra maior que a caixa quebra por letra', () => {
    const long = 'A'.repeat(40);
    const layout = layoutTextBoxText({ text: long, boxWidthPt: 30, boxHeightPt: 8, measure });

    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.lines.join('')).toBe(long);

    for (const line of layout.lines) {
      expect(measure(line, layout.size)).toBeLessThanOrEqual(30);
    }
  });
});

describe('placeTextBoxText', () => {
  it('começa no canto de cima à esquerda da caixa', () => {
    const placed = placeTextBoxText({
      text: 'Pagar até 10/01',
      box: { x: 50, y: 100, width: 200, height: 30 },
      pageHeight: 842,
      measure,
    });

    expect(placed.lines).toHaveLength(1);
    expect(placed.lines[0].x).toBe(50 + ANNOTATION_BOX_PADDING_PT);
    expect(placed.lines[0].baseline).toBeGreaterThan(100);
    expect(placed.lines[0].baseline).toBeLessThan(130);
  });

  it('no pé da página o texto sobe para não sair', () => {
    const placed = placeTextBoxText({
      text: 'palavra '.repeat(12),
      box: { x: 10, y: 830, width: 30, height: 12 },
      pageHeight: 842,
      measure,
    });
    const last = placed.lines.at(-1);

    expect(last).toBeDefined();
    expect((last?.baseline ?? 0) + placed.size * 0.3).toBeLessThanOrEqual(842);
  });
});
