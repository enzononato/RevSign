import { describe, expect, it } from 'vitest';

import {
  hrNameKey,
  isSuspiciousDrop,
  mapSolidesRecords,
  parseSolidesDate,
  solidesSector,
  solidesStatus,
  todayInBahia,
} from './solides-person';

// CPFs válidos e fictícios.
const CPF_A = '11144477735';
const CPF_B = '52998224725';

const record = (extra: Record<string, unknown> = {}) => ({
  id: 10,
  name: 'Maria  da Silva',
  idNumber: '111.444.777-35',
  birthDate: '03/02/1991',
  email: ' Maria@Revalle.com.br ',
  active: true,
  dateAdmission: '10/01/2020',
  registration: null,
  position: { id: 1, name: 'Auxiliar de Entrega', minimumWage: 1 },
  unity: { id: 2, name: 'Juazeiro' },
  department: { id: 3, name: '[JUAZEIRO] - Entrega' },
  gender: 'F',
  ethnicity: 'x',
  reasonDismissal: 'y',
  ...extra,
});

describe('parseSolidesDate', () => {
  it('aceita dd/mm/aaaa e aaaa-mm-dd, com ou sem hora', () => {
    expect(parseSolidesDate('03/02/1991')).toBe('1991-02-03');
    expect(parseSolidesDate('1991-02-03')).toBe('1991-02-03');
    expect(parseSolidesDate('1991-02-03T00:00:00Z')).toBe('1991-02-03');
    expect(parseSolidesDate('03/02/1991 10:00')).toBe('1991-02-03');
  });

  it('recusa vazio, texto e data impossível', () => {
    expect(parseSolidesDate('')).toBeNull();
    expect(parseSolidesDate(null)).toBeNull();
    expect(parseSolidesDate('ontem')).toBeNull();
    expect(parseSolidesDate('31/02/1991')).toBeNull();
  });
});

describe('solidesStatus', () => {
  const today = '2026-12-22';

  it('active false é desligado', () => {
    expect(solidesStatus({ active: false }, today)).toBe('Desligado');
  });

  it('desligamento hoje ou antes desliga; no futuro, não', () => {
    expect(solidesStatus({ active: true, dateDismissal: '22/12/2026' }, today)).toBe('Desligado');
    expect(solidesStatus({ active: true, dateDismissal: '01/12/2026' }, today)).toBe('Desligado');
    expect(solidesStatus({ active: true, dateDismissal: '23/12/2026' }, today)).toBe('Ativo');
  });

  it('data ilegível vale o active', () => {
    expect(solidesStatus({ active: true, dateDismissal: 'x' }, today)).toBe('Ativo');
  });

  it('active falso em texto ou número também desliga', () => {
    for (const active of ['false', 'FALSE', 0, '0']) {
      expect(solidesStatus({ active }, today)).toBe('Desligado');
    }

    expect(solidesStatus({ active: 'true' }, today)).toBe('Ativo');
  });

  it('recontratado na mesma ficha (admissão depois do desligamento) é ativo', () => {
    expect(solidesStatus({ active: true, dateDismissal: '31/12/2021', dateAdmission: '01/03/2023' }, today)).toBe(
      'Ativo',
    );
    expect(solidesStatus({ active: true, dateDismissal: '31/12/2021', dateAdmission: '01/03/2019' }, today)).toBe(
      'Desligado',
    );
  });
});

describe('todayInBahia', () => {
  it('usa o fuso da Bahia (UTC-3)', () => {
    expect(todayInBahia(new Date('2026-12-23T02:30:00Z'))).toBe('2026-12-22');
    expect(todayInBahia(new Date('2026-12-23T03:30:00Z'))).toBe('2026-12-23');
  });
});

describe('solidesSector', () => {
  it('tira o prefixo da cidade e troca os nomes que viram time padrão', () => {
    expect(solidesSector({ name: '[JUAZEIRO] - Entrega' })).toBe('Distribuição');
    expect(solidesSector({ name: '[SERRINHA] - Armazém' })).toBe('Armazém');
    expect(solidesSector({ name: '[CSC] - Marketing e Cultura' })).toBe('Cultura e Marketing');
    expect(solidesSector({ name: '[PETROLINA] - Jovem  Aprendiz' })).toBe('Jovem Aprendiz');
    expect(solidesSector({ name: 'Vendas' })).toBe('Vendas');
  });

  it('vazio vira null', () => {
    expect(solidesSector(null)).toBeNull();
    expect(solidesSector({ name: '[JUAZEIRO] - ' })).toBeNull();
  });
});

describe('mapSolidesRecords', () => {
  const today = '2026-12-22';

  it('mapeia os campos usados e nada mais', () => {
    const { people, skipped } = mapSolidesRecords([record()], today);

    expect(skipped).toBe(0);
    expect(people).toEqual([
      {
        cpf: CPF_A,
        solidesId: 10,
        name: 'Maria da Silva',
        birthDate: '1991-02-03',
        position: 'Auxiliar de Entrega',
        sector: 'Distribuição',
        department: '[JUAZEIRO] - Entrega',
        unit: 'Juazeiro',
        registration: null,
        email: 'maria@revalle.com.br',
        status: 'Ativo',
      },
    ]);
  });

  it('pula CPF inválido, nome vazio e o que não é objeto', () => {
    const { people, skipped } = mapSolidesRecords(
      [record({ idNumber: '12345678900' }), record({ name: '  ' }), 'x', null, record({ idNumber: CPF_B })],
      today,
    );

    expect(people.map((person) => person.cpf)).toEqual([CPF_B]);
    expect(skipped).toBe(4);
  });

  it('CPF em número volta a ter o zero da frente', () => {
    const { people, skipped } = mapSolidesRecords([record({ idNumber: Number('01234567890') })], today);

    expect(skipped).toBe(0);
    expect(people.map((person) => person.cpf)).toEqual(['01234567890']);
  });

  it('o mesmo CPF vira uma pessoa: o ativo vence, depois a admissão mais recente', () => {
    const old = record({ id: 1, active: false, dateAdmission: '01/01/2025', unity: { name: 'Serrinha' } });
    const current = record({ id: 2, active: true, dateAdmission: '01/01/2019', unity: { name: 'Juazeiro' } });

    expect(mapSolidesRecords([current, old], today).people[0].solidesId).toBe(2);
    expect(mapSolidesRecords([old, current], today).people[0].solidesId).toBe(2);
    expect(mapSolidesRecords([old, current], today).skipped).toBe(1);

    const first = record({ id: 3, dateAdmission: '01/01/2019' });
    const later = record({ id: 4, dateAdmission: '01/06/2020' });

    expect(mapSolidesRecords([later, first], today).people[0].solidesId).toBe(4);
  });

  it('e-mail sem @ e data de nascimento vazia viram null', () => {
    const [person] = mapSolidesRecords([record({ email: 'sem-email', birthDate: '' })], today).people;

    expect(person.email).toBeNull();
    expect(person.birthDate).toBeNull();
  });

  it('aceita departament (grafia da documentação) e cargo em texto', () => {
    const [person] = mapSolidesRecords(
      [record({ department: undefined, departament: { name: '[BONFIM] - Vendas' }, position: 'Vendedor' })],
      today,
    ).people;

    expect(person.sector).toBe('Vendas');
    expect(person.position).toBe('Vendedor');
  });
});

describe('isSuspiciousDrop', () => {
  it('lista vazia nunca serve', () => {
    expect(isSuspiciousDrop(0, 0, 0)).toBe(true);
    expect(isSuspiciousDrop(100, 0, 0)).toBe(true);
  });

  it('sem cópia anterior aceita qualquer número', () => {
    expect(isSuspiciousDrop(0, 3, 5)).toBe(false);
  });

  it('recusa queda maior que 10 pessoas e 20% (o maior dos dois)', () => {
    expect(isSuspiciousDrop(1381, 1381 - 277, 2323)).toBe(false);
    expect(isSuspiciousDrop(1381, 1381 - 278, 2323)).toBe(true);
    expect(isSuspiciousDrop(30, 20, 40)).toBe(false);
    expect(isSuspiciousDrop(30, 19, 40)).toBe(true);
  });
});

describe('hrNameKey', () => {
  it('sem acento, minúsculas, espaços simples', () => {
    expect(hrNameKey('  JOÃO  da Conceição ')).toBe('joao da conceicao');
  });
});
