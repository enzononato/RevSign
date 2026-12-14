import { describe, expect, it } from 'vitest';

import { findUnitCompany, UNIT_COMPANIES, unitCompanyWordValues } from './unit-companies';
import { buildWordDataIndex, isBuiltinWordKey, wordDataKeys, wordRowData } from './word-fields';
import { foldPlaceholderKey } from './word-template';

describe('unit companies (v.42)', () => {
  it('has the 7 revendas of the DP terms', () => {
    expect(UNIT_COMPANIES).toHaveLength(7);
  });

  it('uses the full legal names of the Receita (v.43: no "LTD" cut at 40 letters)', () => {
    expect(findUnitCompany('RV-RP')?.name).toBe('REVENDA REVALLE DO NORDESTE DA BAHIA LTDA');
    expect(findUnitCompany('RV-PA')?.name).toBe('REVENDA REVALLE DO NORDESTE DA BAHIA LTDA');

    for (const company of UNIT_COMPANIES) {
      expect(company.name).toMatch(/ LTDA$/);
    }
  });

  it('writes S/N where the DP terms had the number 0 (v.44)', () => {
    expect(findUnitCompany('RV-JZ')?.address).toBe('01, S/N, DISTRITO INDUSTRIAL, JUAZEIRO/BA, CEP: 48909-733');
    expect(findUnitCompany('RV-SE')?.address).toBe(
      'LOMANTO JUNIOR VARGENS, S/N, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
    );
    expect(findUnitCompany('RV-PA')?.address).toBe('423, S/N, TANCREDO NEVES II, PAULO AFONSO/BA, CEP: 48609-275');

    for (const company of UNIT_COMPANIES) {
      expect(company.address).not.toMatch(/, 0,/);
    }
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
  ])('maps the HR unit name "%s" by the city', (unidade, cnpj, city) => {
    const company = findUnitCompany(unidade);

    expect(company?.cnpj).toBe(cnpj);
    expect(company?.city).toBe(city);
  });

  it.each([
    ['RV-JZ', 'JUAZEIRO/BA'],
    ['RV-BF', 'SENHOR DO BONFIM/BA'],
    ['RV-AL', 'ALAGOINHAS/BA'],
    ['rv-se', 'SERRINHA/BA'],
    ['RV RP', 'RIBEIRA DO POMBAL/BA'],
    ['RVPA', 'PAULO AFONSO/BA'],
    ['RV-PE', 'PETROLINA/PE'],
  ])('maps the HR code "%s" (the real HR base)', (unidade, city) => {
    expect(findUnitCompany(unidade)?.city).toBe(city);
  });

  it('prefers the RevSign unit linked to the HR value, then the code, then the city', () => {
    // A unidade de teste ligada a um código que não é de nenhuma revenda.
    expect(findUnitCompany('RV-TE', 'Unidade Empresa x1 Petrolina')?.city).toBe('PETROLINA/PE');
    // Os 7 nomes padrão das unidades.
    for (const [name, city] of [
      ['Juazeiro', 'JUAZEIRO/BA'],
      ['Bonfim', 'SENHOR DO BONFIM/BA'],
      ['Petrolina', 'PETROLINA/PE'],
      ['Ribeira do Pombal', 'RIBEIRA DO POMBAL/BA'],
      ['Paulo Afonso', 'PAULO AFONSO/BA'],
      ['Alagoinhas', 'ALAGOINHAS/BA'],
      ['Serrinha', 'SERRINHA/BA'],
    ]) {
      expect(findUnitCompany('RV-XX', name)?.city).toBe(city);
    }
    expect(findUnitCompany('RV-JZ', 'Serrinha')?.city).toBe('SERRINHA/BA');
    // A unidade ligada sem revenda no nome: vale o código.
    expect(findUnitCompany('RV-JZ', 'Matriz')?.city).toBe('JUAZEIRO/BA');
    expect(findUnitCompany('Revalle Alagoinhas', null)?.city).toBe('ALAGOINHAS/BA');
  });

  it('returns null for an empty, unknown or other-city unit', () => {
    expect(findUnitCompany(null)).toBeNull();
    expect(findUnitCompany(undefined)).toBeNull();
    expect(findUnitCompany('   ')).toBeNull();
    expect(findUnitCompany('RV-TS')).toBeNull();
    expect(findUnitCompany('RV-TS', 'Unidade Codigo A x1')).toBeNull();
    expect(findUnitCompany('Revalle Salvador')).toBeNull();
    // Palavra inteira no fim, como a ligação ao RH: outra cidade com o mesmo começo não é a revenda.
    expect(findUnitCompany('Juazeiro do Norte')).toBeNull();
    expect(findUnitCompany('Bonfim de Feira')).toBeNull();
    expect(findUnitCompany('Petrolinas')).toBeNull();
    expect(findUnitCompany('XRV-JZ')).toBeNull();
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
        ENDERECOEMPRESA: 'LOMANTO JUNIOR VARGENS, S/N, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
      },
    });
  });

  it('a unit without a company is always an issue when the Word uses a company field (also with ?)', () => {
    expect(wordRowData(placeholders, { RG: '1', EMPRESA: 'Outra' }, { unidade: 'RV-TS' })).toEqual({
      issues: ['Revenda do RH sem dados da empresa'],
      fields: { RG: '1' },
    });
    expect(wordRowData(placeholders, undefined, { unidade: null }).issues).toEqual([
      'Sem dados na planilha de dados',
      'Revenda do RH sem dados da empresa',
    ]);
    expect(
      wordRowData([{ key: 'EMPRESA', label: 'EMPRESA', optional: true }], undefined, { unidade: 'RV-TS' }).issues,
    ).toEqual(['Revenda do RH sem dados da empresa']);
    // Fora do RH, a linha já tem o erro do RH.
    expect(wordRowData(placeholders, { RG: '1' }, null)).toEqual({ issues: [], fields: { RG: '1' } });
    expect(wordRowData([placeholders[1]], { RG: '1' }, { unidade: 'RV-TS' }).issues).toEqual([]);
  });

  it('use the RevSign unit linked to the HR code', () => {
    expect(wordRowData(placeholders, { RG: '1' }, { unidade: 'RV-TE', unitName: 'Alagoinhas' }).fields.EMPRESA).toBe(
      'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
    );
  });
});
