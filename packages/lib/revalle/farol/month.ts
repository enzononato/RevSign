import { DateTime } from 'luxon';

import { REVALLE_TIME_ZONE } from '../date-format';

/**
 * REVALLE (v.30): o mês do farol mensal é "AAAA-MM" e os limites são meia-noite do dia 1 em America/Bahia (UTC−3, sem
 * horário de verão), independente do TZ do processo. Puro, com Vitest.
 */
export type FarolMonth = string;

export const FAROL_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const isFarolMonth = (value: string): value is FarolMonth => FAROL_MONTH_PATTERN.test(value);

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const startOfMonth = (month: FarolMonth) => {
  if (!isFarolMonth(month)) {
    throw new Error('mês do farol inválido');
  }

  return DateTime.fromFormat(month, 'yyyy-MM', { zone: REVALLE_TIME_ZONE }).startOf('month');
};

/** Início (inclusivo) e fim (exclusivo) do mês no fuso da Bahia. */
export const farolMonthRange = (month: FarolMonth): { start: Date; end: Date } => {
  const start = startOfMonth(month);

  return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() };
};

/** Primeiro e último dia do mês ("AAAA-MM-DD"), para os filtros de data da lista de notas. */
export const farolMonthDays = (month: FarolMonth): { from: string; to: string } => {
  const start = startOfMonth(month);

  return { from: start.toFormat('yyyy-MM-dd'), to: start.endOf('month').toFormat('yyyy-MM-dd') };
};

export const previousFarolMonth = (month: FarolMonth): FarolMonth =>
  startOfMonth(month).minus({ months: 1 }).toFormat('yyyy-MM');

export const currentFarolMonth = (now: Date = new Date()): FarolMonth =>
  DateTime.fromJSDate(now).setZone(REVALLE_TIME_ZONE).toFormat('yyyy-MM');

/** O mês fechado mais recente (o padrão da página e o que o job do dia 1 grava). */
export const lastClosedFarolMonth = (now: Date = new Date()): FarolMonth => previousFarolMonth(currentFarolMonth(now));

export type FarolMonthState = 'closed' | 'partial' | 'future';

/** `partial` = o mês corrente (números até agora); `future` não tem números. "AAAA-MM" compara como texto. */
export const farolMonthState = (month: FarolMonth, now: Date = new Date()): FarolMonthState => {
  const current = currentFarolMonth(now);

  if (month === current) {
    return 'partial';
  }

  return month < current ? 'closed' : 'future';
};

/** "novembro de 2026". */
export const farolMonthLabel = (month: FarolMonth): string => {
  const start = startOfMonth(month);

  return `${MONTH_NAMES[start.month - 1]} de ${start.year}`;
};

/** Meses do seletor, do corrente para trás (`count` meses ao todo). */
export const farolMonthOptions = (now: Date = new Date(), count = 24): FarolMonth[] => {
  const current = startOfMonth(currentFarolMonth(now));

  return Array.from({ length: count }, (_, index) => current.minus({ months: index }).toFormat('yyyy-MM'));
};

/** O dia (no fuso da Bahia) de uma data ISO "AAAA-MM-DD" cai dentro do mês? Para a lista "O que mudou no mês". */
export const isDayInFarolMonth = (day: string, month: FarolMonth) => day.slice(0, 7) === month;
