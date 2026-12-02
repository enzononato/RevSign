import { formatRevalleDateTime } from '../date-format';
import { escapeCsvCell } from '../invoice/export-csv';
import type { ReleaseNote } from '../release-notes';
import { compareFarolValue, FAROL_BLOCK_LABELS, FAROL_METRICS, formatFarolTrend } from './metrics';
import { type FarolMonth, type FarolMonthState, farolMonthLabel } from './month';
import type { TFarolData, TFarolRankRow } from './types';

/**
 * REVALLE (v.30): planilha do farol mensal (separador ";", BOM e fórmulas neutralizadas, como a planilha de notas). Uma
 * linha por número: bloco, item, indicador, valor, mês anterior e variação. Só contagens e nomes de unidade e time, nunca
 * dado de pessoa. Puro, com Vitest.
 */
export const FAROL_CSV_HEADER = ['bloco', 'item', 'indicador', 'valor', 'mes_anterior', 'variacao'];

const BOM = '﻿';

export type FarolCsvInput = {
  month: FarolMonth;
  state: FarolMonthState;
  data: TFarolData;
  previous: TFarolData | null;
  /** Quando o retrato foi gravado (nulo = calculado agora). */
  generatedAt: Date | null;
  releases: ReleaseNote[];
};

// Valor da planilha: número sem separador de milhar e com vírgula decimal (o Excel em pt-BR lê como número).
const csvNumber = (value: number | null) =>
  value === null ? '' : String(Math.round(value * 10) / 10).replace('.', ',');

const situation = ({ state, generatedAt }: Pick<FarolCsvInput, 'state' | 'generatedAt'>) => {
  if (state === 'partial') {
    return 'parcial (mês corrente)';
  }

  return generatedAt ? `fechado (retrato de ${formatRevalleDateTime(generatedAt)})` : 'fechado (calculado agora)';
};

const rankRows = (block: string, rows: TFarolRankRow[]) =>
  rows.flatMap((row) => {
    const item = row.unitName ? `${row.name} (${row.unitName})` : row.name;

    return [
      [block, item, 'documentos enviados', csvNumber(row.documentsSent), '', ''],
      [block, item, 'notas enviadas', csvNumber(row.invoicesSent), '', ''],
      [block, item, 'pessoas que acessaram', csvNumber(row.peopleSignedIn), '', ''],
    ];
  });

export const buildFarolCsv = (input: FarolCsvInput): string => {
  const { data, previous, month, releases } = input;

  const rows: string[][] = [
    ['Farol', '', 'mês', farolMonthLabel(month), '', ''],
    ['Farol', '', 'unidade', data.unitName, '', ''],
    ['Farol', '', 'situação', situation(input), '', ''],
  ];

  for (const metric of FAROL_METRICS) {
    const value = metric.value(data);
    const previousValue = previous ? metric.value(previous) : null;
    const unit = metric.format === 'hours' ? ' (horas)' : '';

    rows.push([
      FAROL_BLOCK_LABELS[metric.block],
      '',
      `${metric.label}${unit}`,
      csvNumber(value),
      csvNumber(previousValue),
      formatFarolTrend(compareFarolValue(value, previousValue)),
    ]);
  }

  rows.push(...rankRows('Unidades que mais usaram', data.ranking.units));
  rows.push(...rankRows('Times que mais usaram', data.ranking.teams));

  for (const note of releases) {
    rows.push(['O que mudou no mês', note.version, note.title, note.date.split('-').reverse().join('/'), '', '']);
  }

  const lines = [FAROL_CSV_HEADER, ...rows].map((row) => row.map(escapeCsvCell).join(';'));

  return `${BOM}${lines.join('\r\n')}\r\n`;
};

/** Nome do arquivo: "farol-2026-11.csv" ou "farol-2026-11-juazeiro.csv" (sem acento nem espaço). */
export const farolCsvFileName = (month: FarolMonth, unitName: string | null) => {
  const slug = (unitName ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  return slug ? `farol-${month}-${slug}.csv` : `farol-${month}.csv`;
};
