import { describe, expect, it } from 'vitest';

import {
  INVOICE_DESCRIPTION_MAX_LENGTH,
  invoiceDescriptionOneLine,
  isInvoiceDescriptionTooLong,
  normalizeInvoiceDescription,
} from './description';

describe('descrição da nota (v.50)', () => {
  it('tira os espaços das pontas e guarda as quebras de linha do meio como \\n', () => {
    expect(normalizeInvoiceDescription('  Conserto do ar\r\ndo armazém \r segunda linha  ')).toBe(
      'Conserto do ar\ndo armazém \n segunda linha',
    );
  });

  it('vazia, só espaços ou só quebras de linha = nulo (nada gravado)', () => {
    expect(normalizeInvoiceDescription('')).toBeNull();
    expect(normalizeInvoiceDescription('   \n\t  ')).toBeNull();
    expect(normalizeInvoiceDescription(null)).toBeNull();
    expect(normalizeInvoiceDescription(undefined)).toBeNull();
  });

  it('caracteres de controle colados somem; a tabulação fica', () => {
    expect(normalizeInvoiceDescription('a\u0000b\u0007c\td\u007F')).toBe('abc\td');
  });

  it('o limite vale para o texto já normalizado (os espaços das pontas não contam)', () => {
    const max = 'x'.repeat(INVOICE_DESCRIPTION_MAX_LENGTH);

    expect(isInvoiceDescriptionTooLong(normalizeInvoiceDescription(`  ${max}  `))).toBe(false);
    expect(isInvoiceDescriptionTooLong(normalizeInvoiceDescription(`${max}y`))).toBe(true);
    expect(isInvoiceDescriptionTooLong(null)).toBe(false);
  });

  it('na planilha, uma linha só: as linhas viram " / " e as vazias somem', () => {
    expect(invoiceDescriptionOneLine('Conserto do ar\n\n  armazém 2  \nurgente')).toBe(
      'Conserto do ar / armazém 2 / urgente',
    );
    expect(invoiceDescriptionOneLine(null)).toBe('');
  });
});
