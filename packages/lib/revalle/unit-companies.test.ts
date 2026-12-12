import { describe, expect, it } from 'vitest';

import { findUnitCompany, UNIT_COMPANIES, unitCompanyWordValues } from './unit-companies';
import { buildWordDataIndex, isBuiltinWordKey, wordDataKeys, wordRowData } from './word-fields';
import { foldPlaceholderKey } from './word-template';

describe('unit companies (v.42)', () => {
  it('has the 7 revendas of the DP terms', () => {
    expect(UNIT_COMPANIES).toHaveLength(7);
  });

  it.each([
    ['Revalle Juazeiro', '04.690.106/0001-15', 'JUAZEIRO/BA'],
    ['Revalle Senhor do Bonfim', '04.690.106/0003-87', 'SENHOR DO BONFIM/BA'],
    ['Revalle Alagoinhas', '54.677.520/0001-62', 'ALAGOINHAS/BA'],
    ['Revalle Serrinha', '54.677.520/0002-43', 'SERRINHA/BA'],
    ['Revalle Ribeira do Pombal', '28.098.474/0001-37', 'RIBEIRA DO POMBAL/BA'],
    ['Revalle Paulo Afonso', '28.098.474/0002-18', 'PAULO AFONSO/BA'],
    ['Revalle Petrolina', '07.717.961/0001-60', 'PETROLINA/PE'],
    ['JUAZEIRO', '04.690.106/0001-15', 'JUAZEIRO/BA'],
    ['Ribeira do Pombal', '28.098.474/0001-37', 'RIBEIRA DO POMBAL/BA'],
    ['  revalle   paulo   afonso ', '28.098.474/0002-18', 'PAULO AFONSO/BA'],
  ])('maps the HR unit "%s"', (unidade, cnpj, city) => {
    const company = findUnitCompany(unidade);

    expect(company?.cnpj).toBe(cnpj);
    expect(company?.city).toBe(city);
  });

  it('returns null for an empty, unknown or ambiguous unit', () => {
    expect(findUnitCompany(null)).toBeNull();
    expect(findUnitCompany(undefined)).toBeNull();
    expect(findUnitCompany('   ')).toBeNull();
    expect(findUnitCompany('RV-TS')).toBeNull();
    expect(findUnitCompany('Revalle Salvador')).toBeNull();
    expect(findUnitCompany('Juazeiro e Petrolina')).toBeNull();
  });

  it('gives the 4 Word values by the comparable keys of the placeholders', () => {
    const company = findUnitCompany('Revalle Petrolina');

    expect(company).not.toBeNull();

    const values = company ? unitCompanyWordValues(company) : {};

    expect(values).toEqual({
      EMPRESA: 'BEIRA RIO REVENDA DE BEBIDAS LTDA',
      CNPJEMPRESA: '07.717.961/0001-60',
      ENDERECOEMPRESA: 'AV MARIO RODRIGUES COELHO, 99, COHAB MASSANGANO, PETROLINA/PE, CEP: 56310-780',
      CIDADEEMPRESA: 'PETROLINA/PE',
    });
    expect(Object.keys(values)).toEqual(
      ['EMPRESA', 'CNPJ EMPRESA', 'ENDEREÇO EMPRESA', 'CIDADE EMPRESA'].map(foldPlaceholderKey),
    );
  });
});

describe('company fields in the Word contract (v.42)', () => {
  const placeholders = [
    { key: 'NOME', label: 'NOME', optional: false },
    { key: 'RG', label: 'RG', optional: false },
    { key: 'EMPRESA', label: 'EMPRESA', optional: false },
    { key: 'ENDERECOEMPRESA', label: 'ENDEREÇO EMPRESA', optional: false },
  ];

  it('are builtin: no spreadsheet column is asked for them', () => {
    for (const key of ['EMPRESA', 'CNPJEMPRESA', 'ENDERECOEMPRESA', 'CIDADEEMPRESA']) {
      expect(isBuiltinWordKey(key)).toBe(true);
    }

    expect(wordDataKeys(placeholders)).toEqual(['RG']);
    expect(buildWordDataIndex([[['CPF', 'Empresa', 'RG']]], wordDataKeys(placeholders)).foundKeys).toEqual(['RG']);
  });

  it('come from the HR unit, never from the spreadsheet', () => {
    expect(
      wordRowData(placeholders, { RG: '1', EMPRESA: 'Outra empresa', CIDADEEMPRESA: 'x' }, { unidade: 'Serrinha' }),
    ).toEqual({
      issues: [],
      fields: {
        RG: '1',
        EMPRESA: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
        ENDERECOEMPRESA: 'LOMANTO JUNIOR VARGENS, 0, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
      },
    });
  });

  it('a unit without a company is an issue only when the Word uses (and requires) a company field', () => {
    expect(wordRowData(placeholders, { RG: '1', EMPRESA: 'Outra' }, { unidade: 'RV-TS' })).toEqual({
      issues: ['Revenda do RH sem dados da empresa'],
      fields: { RG: '1' },
    });
    expect(wordRowData(placeholders, undefined, { unidade: null }).issues).toEqual([
      'Sem dados na planilha de dados',
      'Revenda do RH sem dados da empresa',
    ]);
    // Fora do RH, a linha já tem o erro do RH.
    expect(wordRowData(placeholders, { RG: '1' }, null)).toEqual({ issues: [], fields: { RG: '1' } });
    expect(wordRowData([placeholders[1]], { RG: '1' }, { unidade: 'RV-TS' }).issues).toEqual([]);
    expect(
      wordRowData([{ key: 'EMPRESA', label: 'EMPRESA', optional: true }], undefined, { unidade: 'RV-TS' }).issues,
    ).toEqual([]);
  });
});
