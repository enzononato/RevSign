import { describe, expect, it } from 'vitest';

import { RELEASE_NOTES, releaseNotesOfMonth } from '../release-notes';
import { buildFarolCsv, FAROL_CSV_HEADER, farolCsvFileName } from './csv';
import { compareFarolValue, FAROL_METRICS, farolTrendTone, formatFarolTrend, formatFarolValue } from './metrics';
import {
  currentFarolMonth,
  farolMonthDays,
  farolMonthLabel,
  farolMonthOptions,
  farolMonthRange,
  farolMonthState,
  isFarolMonth,
  lastClosedFarolMonth,
  previousFarolMonth,
} from './month';
import { FAROL_DATA_VERSION, parseFarolData, type TFarolData } from './types';

const makeData = (overrides: Partial<TFarolData> = {}): TFarolData => ({
  version: FAROL_DATA_VERSION,
  month: '2026-11',
  unitKey: 'all',
  unitName: 'Todas as unidades',
  people: { activeAtEnd: 120, signedIn: 80, newAccounts: 5, inactivatedByHr: 2, inactivatedByAdmin: 1 },
  documents: { sent: 40, completed: 30, rejected: 2, cancelled: 1, avgHoursToComplete: 26.4 },
  invoices: {
    sent: 20,
    approved: 18,
    corrected: 1,
    avgHoursToApprove: 5.25,
    checkOk: 16,
    checkAttention: 3,
    checkIncomplete: 1,
    receitaValid: 4,
    receitaProblem: 1,
  },
  errors: { emailFailed: 0, bulkSendFailed: 0, unsealed: 1 },
  ranking: {
    units: [
      { key: 'org-1', name: 'Juazeiro', unitName: null, documentsSent: 25, invoicesSent: 12, peopleSignedIn: 40 },
    ],
    teams: [{ key: '7', name: 'Compras', unitName: 'Juazeiro', documentsSent: 10, invoicesSent: 9, peopleSignedIn: 6 }],
  },
  ...overrides,
});

describe('limites do mês no fuso da Bahia', () => {
  it('começa e termina à meia-noite de Bahia (03:00 UTC)', () => {
    const { start, end } = farolMonthRange('2026-11');

    expect(start.toISOString()).toBe('2026-11-01T03:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-01T03:00:00.000Z');
  });

  it('vira o ano em dezembro e anda para trás em janeiro', () => {
    expect(farolMonthRange('2026-12').end.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(previousFarolMonth('2027-01')).toBe('2026-12');
    expect(previousFarolMonth('2026-03')).toBe('2026-02');
  });

  it('a noite de 30/11 às 23:30 na Bahia ainda é novembro (já é dezembro em UTC)', () => {
    const lateNight = new Date('2026-12-01T02:30:00.000Z');

    expect(currentFarolMonth(lateNight)).toBe('2026-11');
    expect(lastClosedFarolMonth(lateNight)).toBe('2026-10');
    expect(currentFarolMonth(new Date('2026-12-01T03:00:00.000Z'))).toBe('2026-12');
  });

  it('mês corrente é parcial, o anterior fechado e o seguinte futuro', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');

    expect(farolMonthState('2026-12', now)).toBe('partial');
    expect(farolMonthState('2026-11', now)).toBe('closed');
    expect(farolMonthState('2025-12', now)).toBe('closed');
    expect(farolMonthState('2027-01', now)).toBe('future');
  });

  it('valida "AAAA-MM", dá o rótulo e os dias para o filtro', () => {
    expect(isFarolMonth('2026-11')).toBe(true);
    expect(isFarolMonth('2026-13')).toBe(false);
    expect(isFarolMonth('2026-1')).toBe(false);
    expect(() => farolMonthRange('x')).toThrow();
    expect(farolMonthLabel('2026-03')).toBe('março de 2026');
    expect(farolMonthDays('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('o seletor começa no mês corrente e anda para trás', () => {
    expect(farolMonthOptions(new Date('2026-12-02T12:00:00.000Z'), 3)).toEqual(['2026-12', '2026-11', '2026-10']);
  });
});

describe('comparação com o mês anterior', () => {
  it('sobe, desce e fica igual, com a % de uma casa', () => {
    expect(compareFarolValue(110, 100)).toEqual({ delta: 10, percent: 10, direction: 'up' });
    expect(compareFarolValue(2, 3)).toEqual({ delta: -1, percent: -33.3, direction: 'down' });
    expect(compareFarolValue(5, 5)).toEqual({ delta: 0, percent: 0, direction: 'same' });
  });

  it('sem mês anterior (ou de 0 para algo) não inventa %', () => {
    expect(compareFarolValue(4, 0)).toEqual({ delta: 4, percent: null, direction: 'up' });
    expect(compareFarolValue(4, null)).toEqual({ delta: null, percent: null, direction: null });
    expect(compareFarolValue(null, 3)).toEqual({ delta: null, percent: null, direction: null });
  });

  it('escreve ▲/▼ com a %', () => {
    expect(formatFarolTrend(compareFarolValue(110, 100))).toBe('▲ 10%');
    expect(formatFarolTrend(compareFarolValue(2, 3))).toBe('▼ 33,3%');
    expect(formatFarolTrend(compareFarolValue(5, 5))).toBe('igual');
    expect(formatFarolTrend(compareFarolValue(4, 0))).toBe('▲ novo');
    expect(formatFarolTrend(compareFarolValue(4, null))).toBe('—');
  });

  it('erro que sobe é ruim; uso que sobe é bom; neutro não tem cor', () => {
    const up = compareFarolValue(3, 1);

    expect(farolTrendTone(up, 'down')).toBe('bad');
    expect(farolTrendTone(up, 'up')).toBe('good');
    expect(farolTrendTone(up, 'neutral')).toBe('neutral');
    expect(farolTrendTone(compareFarolValue(1, 1), 'up')).toBe('neutral');
  });

  it('formata contagens e tempos', () => {
    expect(formatFarolValue(1234, 'count')).toBe('1.234');
    expect(formatFarolValue(5.25, 'hours')).toBe('5,3 h');
    expect(formatFarolValue(60, 'hours')).toBe('2,5 dias');
    expect(formatFarolValue(null, 'hours')).toBe('—');
  });

  it('v.41: o centro validado pela Contabilidade saiu da tela; o retrato antigo com a chave ainda é lido', () => {
    expect(FAROL_METRICS.map((metric) => metric.key)).not.toContain('costCenterValidated');
    expect(FAROL_METRICS.some((metric) => metric.label.includes('Contabilidade'))).toBe(false);

    const old = makeData();

    expect(parseFarolData({ ...old, invoices: { ...old.invoices, costCenterValidated: 15 } })).not.toBeNull();
    expect(parseFarolData(old)).not.toBeNull();
  });

  it('cada número tem uma chave única', () => {
    const keys = FAROL_METRICS.map((metric) => metric.key);

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('planilha do farol', () => {
  const previous = makeData({ month: '2026-10' });
  const data = makeData({ documents: { ...previous.documents, sent: 44 } });
  const csv = buildFarolCsv({
    month: '2026-11',
    state: 'closed',
    data,
    previous,
    generatedAt: new Date('2026-12-01T09:00:00.000Z'),
    releases: releaseNotesOfMonth('2026-11'),
  });
  const lines = csv.replace(/^﻿/, '').trimEnd().split('\r\n');

  it('começa com o BOM e o cabeçalho, separador ";"', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines[0]).toBe(FAROL_CSV_HEADER.join(';'));
  });

  it('traz o mês, a situação do retrato e cada número com o anterior e a variação', () => {
    expect(lines).toContain('Farol;;mês;novembro de 2026;;');
    expect(lines).toContain('Farol;;situação;fechado (retrato de 01/12/2026 06:00);;');
    expect(lines).toContain('Documentos;;Enviados;44;40;▲ 10%');
    expect(lines).toContain('Documentos;;Tempo médio do envio à conclusão (horas);26,4;26,4;igual');
    expect(lines).toContain('Unidades que mais usaram;Juazeiro;documentos enviados;25;;');
    expect(lines).toContain('Times que mais usaram;Compras (Juazeiro);notas enviadas;9;;');
    expect(lines.filter((line) => line.startsWith('Notas fiscais;')).length).toBeGreaterThan(5);
  });

  it('lista as versões do mês', () => {
    expect(lines.some((line) => line.startsWith('O que mudou no mês;v.27;'))).toBe(true);
    expect(lines.some((line) => line.startsWith('O que mudou no mês;v.30;'))).toBe(false);
  });

  it('não tem e-mail nem CPF', () => {
    expect(csv).not.toMatch(/@/);
    expect(csv).not.toMatch(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/);
  });

  it('mês corrente sai como parcial e sem anterior a variação fica "—"', () => {
    const partial = buildFarolCsv({
      month: '2026-12',
      state: 'partial',
      data,
      previous: null,
      generatedAt: null,
      releases: [],
    });

    expect(partial).toContain('Farol;;situação;parcial (mês corrente);;');
    expect(partial).toContain('Documentos;;Enviados;44;;—');
  });

  it('neutraliza fórmula no nome de unidade ou time', () => {
    const tricky = buildFarolCsv({
      month: '2026-11',
      state: 'closed',
      data: makeData({ unitName: '=HYPERLINK("x")' }),
      previous: null,
      generatedAt: null,
      releases: [],
    });

    expect(tricky).toContain(`Farol;;unidade;"'=HYPERLINK(""x"")";;`);
  });

  it('nome do arquivo sem acento', () => {
    expect(farolCsvFileName('2026-11', null)).toBe('farol-2026-11.csv');
    expect(farolCsvFileName('2026-11', 'Ribeira do Pombal')).toBe('farol-2026-11-ribeira-do-pombal.csv');
    expect(farolCsvFileName('2026-11', 'Petrolina • São')).toBe('farol-2026-11-petrolina-sao.csv');
  });
});

describe('retrato gravado', () => {
  it('lê o formato atual e recusa outro', () => {
    const data = makeData();

    expect(parseFarolData(JSON.parse(JSON.stringify(data)))).toEqual(data);
    expect(parseFarolData({ ...data, version: 0 })).toBeNull();
    expect(parseFarolData(null)).toBeNull();
  });
});

describe('registro de versões', () => {
  it('vai da mais nova à v.20, a mais recente primeiro, com 3 a 5 linhas cada', () => {
    expect(RELEASE_NOTES[0].version).toBe('v.74');
    expect(RELEASE_NOTES.at(-1)?.version).toBe('v.20');

    const numbers = RELEASE_NOTES.map((note) => Number(note.version.slice(2)));

    expect(numbers).toEqual([...numbers].sort((a, b) => b - a));

    for (const note of RELEASE_NOTES) {
      expect(note.changes.length).toBeGreaterThanOrEqual(3);
      expect(note.changes.length).toBeLessThanOrEqual(5);
      expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(note.tag).toBe(`v2.21.1-revalle.${note.version.slice(2)}`);
    }

    const dates = RELEASE_NOTES.map((note) => note.date);

    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('separa as versões por mês', () => {
    expect(releaseNotesOfMonth('2026-12').map((note) => note.version)).toEqual([
      'v.74',
      'v.73',
      'v.72',
      'v.71',
      'v.70',
      'v.69',
      'v.68',
      'v.67',
      'v.66',
      'v.65',
      'v.64',
      'v.63',
      'v.62',
      'v.61',
      'v.60',
      'v.59',
      'v.58',
      'v.57',
      'v.56',
      'v.55',
      'v.54',
      'v.53',
      'v.52',
      'v.51',
      'v.50',
      'v.49',
      'v.48',
      'v.47',
      'v.46',
      'v.45',
      'v.44',
      'v.43',
      'v.42',
      'v.41',
      'v.40',
      'v.39',
      'v.38',
      'v.37',
      'v.36',
      'v.35',
      'v.34',
      'v.33',
      'v.32',
      'v.31',
      'v.30',
      'v.29',
      'v.28',
    ]);
    expect(releaseNotesOfMonth('2026-10')).toEqual([]);
  });
});
