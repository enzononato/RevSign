import { type FarolMonth, farolMonthDays } from './month';
import type { TFarolData } from './types';

/**
 * REVALLE (v.30): os números do farol, na ordem da página e da planilha, com a comparação com o mês anterior. Os textos
 * ficam aqui (o app é só pt-BR) para a página e a planilha dizerem a mesma coisa. Puro, com Vitest.
 */

export type FarolBlock = 'people' | 'documents' | 'invoices' | 'errors';

export const FAROL_BLOCK_LABELS: Record<FarolBlock, string> = {
  people: 'Pessoas',
  documents: 'Documentos',
  invoices: 'Notas fiscais',
  errors: 'Erros encontrados',
};

/** `up` = subir é bom; `down` = descer é bom (erros, tempo); `neutral` = só informa. */
export type FarolGoodWhen = 'up' | 'down' | 'neutral';

export type FarolMetric = {
  block: FarolBlock;
  key: string;
  label: string;
  format: 'count' | 'hours';
  goodWhen: FarolGoodWhen;
  value: (data: TFarolData) => number | null;
  /** Link para a lista correspondente, quando existe. */
  link?: (month: FarolMonth) => string;
};

const invoicesOfMonth = (month: FarolMonth, extra: Record<string, string>) => {
  const { from, to } = farolMonthDays(month);
  const params = new URLSearchParams({ ...extra, de: from, ate: to });

  return `/notas-fiscais?${params.toString()}`;
};

export const FAROL_METRICS: FarolMetric[] = [
  {
    block: 'people',
    key: 'activeAtEnd',
    label: 'Usuários ativos no fim do mês',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.people.activeAtEnd,
  },
  {
    block: 'people',
    key: 'signedIn',
    label: 'Pessoas que entraram no mês',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.people.signedIn,
  },
  {
    block: 'people',
    key: 'newAccounts',
    label: 'Contas novas',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.people.newAccounts,
  },
  {
    block: 'people',
    key: 'inactivatedByHr',
    label: 'Contas inativadas pela folha',
    format: 'count',
    goodWhen: 'neutral',
    value: (d) => d.people.inactivatedByHr,
  },
  {
    block: 'people',
    key: 'inactivatedByAdmin',
    label: 'Contas inativadas à mão',
    format: 'count',
    goodWhen: 'neutral',
    value: (d) => d.people.inactivatedByAdmin,
  },
  {
    block: 'documents',
    key: 'documentsSent',
    label: 'Enviados',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.documents.sent,
  },
  {
    block: 'documents',
    key: 'documentsCompleted',
    label: 'Concluídos (selados)',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.documents.completed,
  },
  {
    block: 'documents',
    key: 'documentsRejected',
    label: 'Recusados',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.documents.rejected,
  },
  {
    block: 'documents',
    key: 'documentsCancelled',
    label: 'Cancelados',
    format: 'count',
    goodWhen: 'neutral',
    value: (d) => d.documents.cancelled,
  },
  {
    block: 'documents',
    key: 'avgHoursToComplete',
    label: 'Tempo médio do envio à conclusão',
    format: 'hours',
    goodWhen: 'down',
    value: (d) => d.documents.avgHoursToComplete,
  },
  {
    block: 'invoices',
    key: 'invoicesSent',
    label: 'Enviadas',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.invoices.sent,
    link: (month) => invoicesOfMonth(month, {}),
  },
  {
    block: 'invoices',
    key: 'invoicesApproved',
    label: 'Aprovadas pelo Financeiro',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.invoices.approved,
  },
  {
    block: 'invoices',
    key: 'costCenterValidated',
    label: 'Centro validado pela Contabilidade',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.invoices.costCenterValidated,
  },
  {
    block: 'invoices',
    key: 'invoicesCorrected',
    label: 'Corrigidas (nova versão)',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.corrected,
  },
  {
    block: 'invoices',
    key: 'avgHoursToApprove',
    label: 'Tempo médio do envio à aprovação',
    format: 'hours',
    goodWhen: 'down',
    value: (d) => d.invoices.avgHoursToApprove,
  },
  {
    block: 'invoices',
    key: 'checkOk',
    label: 'Conferência: ok',
    format: 'count',
    goodWhen: 'up',
    value: (d) => d.invoices.checkOk,
  },
  {
    block: 'invoices',
    key: 'checkAttention',
    label: 'Conferência: atenção',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.checkAttention,
  },
  {
    block: 'invoices',
    key: 'checkIncomplete',
    label: 'Conferência: incompleta',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.checkIncomplete,
  },
  {
    block: 'invoices',
    key: 'receitaValid',
    label: 'Conferida na Receita: válida',
    format: 'count',
    goodWhen: 'neutral',
    value: (d) => d.invoices.receitaValid,
  },
  {
    block: 'invoices',
    key: 'receitaProblem',
    label: 'Conferida na Receita: problema',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.receitaProblem,
  },
  {
    block: 'errors',
    key: 'emailFailed',
    label: 'E-mails que não saíram (erro de envio)',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.errors.emailFailed,
  },
  {
    block: 'errors',
    key: 'bulkSendFailed',
    label: 'Contrato para colaboradores: convites com falha',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.errors.bulkSendFailed,
    link: () => '/contratos-colaboradores',
  },
  {
    block: 'errors',
    key: 'unsealed',
    label: 'Documentos não selados',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.errors.unsealed,
    link: () => '/admin/unsealed-documents',
  },
  {
    block: 'errors',
    key: 'errorsCheckAttention',
    label: 'Notas com atenção na conferência',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.checkAttention,
    link: (month) => invoicesOfMonth(month, { conferencia: 'atencao' }),
  },
  {
    block: 'errors',
    key: 'errorsReceitaProblem',
    label: 'Notas marcadas com problema na Receita',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.invoices.receitaProblem,
  },
  {
    block: 'errors',
    key: 'errorsRejected',
    label: 'Recusas',
    format: 'count',
    goodWhen: 'down',
    value: (d) => d.documents.rejected,
  },
];

export type FarolDirection = 'up' | 'down' | 'same';

export type FarolTrend = {
  delta: number | null;
  /** Variação em %, com uma casa. Nulo quando o mês anterior é 0 ou falta um dos números. */
  percent: number | null;
  direction: FarolDirection | null;
};

/** Comparação com o mês anterior. */
export const compareFarolValue = (current: number | null, previous: number | null): FarolTrend => {
  if (current === null || previous === null) {
    return { delta: null, percent: null, direction: null };
  }

  const delta = Math.round((current - previous) * 10) / 10;
  const direction: FarolDirection = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
  const percent = previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10;

  return { delta, percent, direction };
};

/** O sentido da variação é bom, ruim ou só informativo (para a cor). */
export const farolTrendTone = (trend: FarolTrend, goodWhen: FarolGoodWhen): 'good' | 'bad' | 'neutral' => {
  if (!trend.direction || trend.direction === 'same' || goodWhen === 'neutral') {
    return 'neutral';
  }

  return trend.direction === goodWhen ? 'good' : 'bad';
};

const decimal = (value: number) => value.toFixed(1).replace('.', ',').replace(/,0$/, '');

const integer = (value: number) => String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** "▲ 12,5%", "▼ 3%", "igual", "▲ novo" (de 0 para mais), "—" (sem comparação). */
export const formatFarolTrend = (trend: FarolTrend): string => {
  if (!trend.direction || trend.delta === null) {
    return '—';
  }

  if (trend.direction === 'same') {
    return 'igual';
  }

  const arrow = trend.direction === 'up' ? '▲' : '▼';

  if (trend.percent === null) {
    return `${arrow} novo`;
  }

  return `${arrow} ${decimal(Math.abs(trend.percent))}%`;
};

/** Número da página: "1.234", "36,5 h", "2,5 dias"; "—" quando não se aplica. */
export const formatFarolValue = (value: number | null, format: FarolMetric['format']): string => {
  if (value === null) {
    return '—';
  }

  if (format === 'count') {
    return integer(value);
  }

  return value >= 48 ? `${decimal(value / 24)} dias` : `${decimal(value)} h`;
};
