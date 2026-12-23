import { describe, expect, it } from 'vitest';

import { formCsvCell } from './csv';

describe('formCsvCell', () => {
  it('neutraliza começo de fórmula, tabulação e retorno de carro', () => {
    expect(formCsvCell('=1+1')).toBe("'=1+1");
    expect(formCsvCell('+55')).toBe("'+55");
    expect(formCsvCell('-2')).toBe("'-2");
    expect(formCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(formCsvCell('\t=1+1')).toBe(`"'\t=1+1"`);
    expect(formCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
  });

  it('põe entre aspas o que tem separador, aspas ou quebra de linha', () => {
    expect(formCsvCell('a;b')).toBe('"a;b"');
    expect(formCsvCell('diz "oi"')).toBe('"diz ""oi"""');
    expect(formCsvCell('linha\nnova')).toBe('"linha\nnova"');
    expect(formCsvCell('Maria')).toBe('Maria');
  });
});
