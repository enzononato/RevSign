import { describe, expect, it } from 'vitest';

import { formHrLabels, formUnitLabel } from '../../server-only/revalle/forms/hr-labels';
import { formSectorLabel } from './hr-labels';
import { foldFormValue } from './rules';

describe('formSectorLabel', () => {
  it('tira a unidade do setor do Sólides e da base antiga', () => {
    expect(formSectorLabel('[JUAZEIRO] - Administrativo', 'Juazeiro')).toBe('Administrativo');
    expect(formSectorLabel('ARMAZEM - AL', 'RV-AL')).toBe('Armazém');
    expect(formSectorLabel('ARMAZEM - TS', 'RV-TS')).toBe('Armazém');
    expect(formSectorLabel('COMERCIAL - TE', 'RV-TE')).toBe('Comercial');
  });

  it('usa o nome dos times padrão (v.55)', () => {
    expect(formSectorLabel('[JUAZEIRO] - Entrega', 'Juazeiro')).toBe('Distribuição');
    expect(formSectorLabel('ENTREGA - JZ', 'RV-JZ')).toBe('Distribuição');
    expect(formSectorLabel('[PETROLINA] - Marketing e Cultura', 'Petrolina')).toBe('Cultura e Marketing');
  });

  it('o mesmo setor de unidades diferentes vira um só', () => {
    const labels = [
      formSectorLabel('[JUAZEIRO] - Vendas', 'Juazeiro'),
      formSectorLabel('[SERRINHA] - Vendas', 'Serrinha'),
      formSectorLabel('VENDAS - AL', 'RV-AL'),
    ];

    expect(new Set(labels.map((label) => foldFormValue(label))).size).toBe(1);
  });

  it('vazio é null; sufixo que não é a unidade fica', () => {
    expect(formSectorLabel(null)).toBeNull();
    expect(formSectorLabel('  ')).toBeNull();
    expect(formSectorLabel('[JUAZEIRO] - ')).toBeNull();
    expect(formSectorLabel('Equipe - A', 'RV-JZ')).toBe('Equipe - A');
  });
});

describe('formUnitLabel', () => {
  const units = [
    { name: 'Alagoinhas', hrUnitName: 'RV-AL' },
    { name: 'Juazeiro', hrUnitName: 'Juazeiro' },
  ];

  it('código do RH e nome da cidade viram a mesma unidade do RevSign', () => {
    expect(formUnitLabel('RV-AL', units)).toBe('Alagoinhas');
    expect(formUnitLabel('Alagoinhas', units)).toBe('Alagoinhas');
    expect(formUnitLabel('Juazeiro', units)).toBe('Juazeiro');
  });

  it('sem ligação, pela revenda do código; vazio é null', () => {
    expect(formUnitLabel('RV-SE', [])).toBe('Serrinha');
    expect(formUnitLabel('', units)).toBeNull();
    expect(formUnitLabel(null, units)).toBeNull();
  });

  it('formHrLabels junta os dois', () => {
    expect(formHrLabels({ unidade: 'RV-AL', setor: 'ENTREGA - AL' }, units)).toEqual({
      unit: 'Alagoinhas',
      sector: 'Distribuição',
    });
  });
});
