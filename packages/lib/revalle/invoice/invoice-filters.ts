import { DateTime } from 'luxon';
import { z } from 'zod';

import { REVALLE_TIME_ZONE } from '../date-format';
import { FINANCE_FILTERS } from '../finance/finance-status';
import { INVOICE_CHECK_FILTERS } from './invoice-check';

export const INVOICE_EXPORT_LIMIT = 10_000;

/** v.50: quantas unidades cabem no filtro "Revenda" (são 7). */
export const INVOICE_UNIT_FILTER_LIMIT = 20;

export const INVOICE_EXPORT_LIMIT_MESSAGE = 'Filtre por período para exportar menos de 10.000 notas.';

export const INVOICE_DATE_ORDER_MESSAGE = 'A data inicial é depois da data final.';

/** Status mostrado (tela e planilha) para a NF que o remetente excluiu; só o admin a vê. */
export const INVOICE_DELETED_LABEL = 'excluído pelo remetente';

export const isOverInvoiceExportLimit = (count: number) => count > INVOICE_EXPORT_LIMIT;

/**
 * Status do filtro da página: as NFs já enviadas. Rascunho só entra na lista quando está com o Financeiro (nova versão
 * de uma troca de conta, aprovada e com o envio ainda não saído): ver `INVOICE_ROW_STATUSES`.
 */
export const INVOICE_LIST_STATUSES = ['PENDING', 'COMPLETED', 'REJECTED', 'CANCELLED'] as const;

export type InvoiceListStatus = (typeof INVOICE_LIST_STATUSES)[number];

/** Status de uma linha da lista (Fase 6: inclui o rascunho que está com o Financeiro). */
export const INVOICE_ROW_STATUSES = [...INVOICE_LIST_STATUSES, 'DRAFT'] as const;

export type InvoiceRowStatus = (typeof INVOICE_ROW_STATUSES)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceRowStatus, string> = {
  PENDING: 'Pendente',
  COMPLETED: 'Concluído',
  REJECTED: 'Recusado',
  CANCELLED: 'Cancelado',
  DRAFT: 'Não enviado',
};

const ZDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => DateTime.fromISO(value, { zone: REVALLE_TIME_ZONE }).isValid);

export const ZInvoiceFiltersSchema = z.object({
  from: ZDaySchema.optional(),
  to: ZDaySchema.optional(),
  status: z.enum(INVOICE_LIST_STATUSES).optional(),
  accountCode: z.string().trim().min(1).max(64).optional(),
  /** v.41: busca por fornecedor, número, título, remetente ou CNPJ/chave (v.50: também a descrição de quem enviou). */
  query: z.string().trim().min(2).max(100).optional(),
  /** Situação no Financeiro (Fase 6). */
  finance: z.enum(FINANCE_FILTERS).optional(),
  /** v.29: "Com atenção na conferência". */
  check: z.enum(INVOICE_CHECK_FILTERS).optional(),
  /**
   * v.50: "Revenda": os ids das unidades (organizações) escolhidas. Vale a unidade de cada nota. O servidor ignora a que
   * não está no escopo da pessoa (nunca amplia o que ela vê).
   */
  units: z.array(z.string().trim().min(1).max(64)).min(1).max(INVOICE_UNIT_FILTER_LIMIT).optional(),
});

export type TInvoiceFilters = z.infer<typeof ZInvoiceFiltersSchema>;

/**
 * Nomes dos filtros na URL da página e da planilha (a planilha usa os mesmos da tela). v.41: `contabilidade` saiu; o
 * link antigo com ele é ignorado (na planilha também, sem 400).
 */
export const INVOICE_FILTER_PARAMS = {
  from: 'de',
  to: 'ate',
  status: 'status',
  accountCode: 'conta',
  query: 'busca',
  finance: 'financeiro',
  check: 'conferencia',
  /** v.50: ids separados por vírgula. */
  units: 'revenda',
} as const;

/** v.50: `?revenda=a,b` → `['a', 'b']` (sem vazios nem repetidos); nada → `undefined`. */
const splitUnitIds = (raw: string | undefined) => {
  const ids = [
    ...new Set(
      (raw ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];

  return ids.length > 0 ? ids : undefined;
};

const readParams = (params: URLSearchParams) => {
  const value = (name: string) => {
    const raw = params.get(name)?.trim();

    return raw ? raw : undefined;
  };

  return {
    from: value(INVOICE_FILTER_PARAMS.from),
    to: value(INVOICE_FILTER_PARAMS.to),
    status: value(INVOICE_FILTER_PARAMS.status),
    accountCode: value(INVOICE_FILTER_PARAMS.accountCode),
    query: value(INVOICE_FILTER_PARAMS.query),
    finance: value(INVOICE_FILTER_PARAMS.finance),
    check: value(INVOICE_FILTER_PARAMS.check),
    units: splitUnitIds(value(INVOICE_FILTER_PARAMS.units)),
  };
};

/** Filtros da URL. Um valor inválido torna o resultado inválido (a planilha responde 400). */
export const parseInvoiceFilterParams = (params: URLSearchParams) =>
  ZInvoiceFiltersSchema.safeParse(readParams(params));

/** Erro de combinação dos filtros (cada um válido sozinho), ou `null`. Datas `AAAA-MM-DD` comparam como texto. */
export const invoiceFiltersError = ({ from, to }: Pick<TInvoiceFilters, 'from' | 'to'>) =>
  from && to && from > to ? INVOICE_DATE_ORDER_MESSAGE : null;

/**
 * Filtros com que a página "Notas fiscais" abre, sem filtro na URL: quem é do Financeiro abre na fila dele. v.41: a
 * Contabilidade não tem fila (só consulta) e abre sem filtro, como quem não tem perfil. As chaves são os nomes na URL.
 */
export const invoicesDefaultFilters = (profiles: {
  isFinance: boolean;
  isAccounting: boolean;
}): { financeiro?: 'pendentes' } => (profiles.isFinance ? { financeiro: 'pendentes' } : {});

/** Mesma leitura, mas para a tela: o filtro inválido é ignorado em vez de quebrar a página. */
export const readInvoiceFilterParams = (params: URLSearchParams): TInvoiceFilters => {
  const raw = readParams(params);
  const filters: TInvoiceFilters = {};

  for (const key of Object.keys(raw) as (keyof TInvoiceFilters)[]) {
    const parsed = ZInvoiceFiltersSchema.shape[key].safeParse(raw[key]);

    if (parsed.success && parsed.data !== undefined) {
      Object.assign(filters, { [key]: parsed.data });
    }
  }

  return filters;
};

export const invoiceFiltersToParams = (filters: TInvoiceFilters) => {
  const params = new URLSearchParams();

  if (filters.from) {
    params.set(INVOICE_FILTER_PARAMS.from, filters.from);
  }

  if (filters.to) {
    params.set(INVOICE_FILTER_PARAMS.to, filters.to);
  }

  if (filters.status) {
    params.set(INVOICE_FILTER_PARAMS.status, filters.status);
  }

  if (filters.accountCode) {
    params.set(INVOICE_FILTER_PARAMS.accountCode, filters.accountCode);
  }

  if (filters.query) {
    params.set(INVOICE_FILTER_PARAMS.query, filters.query);
  }

  if (filters.finance) {
    params.set(INVOICE_FILTER_PARAMS.finance, filters.finance);
  }

  if (filters.check) {
    params.set(INVOICE_FILTER_PARAMS.check, filters.check);
  }

  if (filters.units && filters.units.length > 0) {
    params.set(INVOICE_FILTER_PARAMS.units, filters.units.join(','));
  }

  return params;
};

/**
 * Período em dias do calendário de Brasília: `from` desde 00:00 e `to` até o fim do dia (limite exclusivo no início do
 * dia seguinte). Sem nenhum dos dois, `null`.
 */
export const invoiceDayRange = ({ from, to }: Pick<TInvoiceFilters, 'from' | 'to'>) => {
  if (!from && !to) {
    return null;
  }

  const startOf = (day: string) => DateTime.fromISO(day, { zone: REVALLE_TIME_ZONE }).startOf('day');

  return {
    ...(from ? { gte: startOf(from).toJSDate() } : {}),
    ...(to ? { lt: startOf(to).plus({ days: 1 }).toJSDate() } : {}),
  };
};

/** "AAAA-MM-DD" de hoje em Brasília, para o nome da planilha. */
export const brasiliaToday = (now: Date = new Date()) =>
  DateTime.fromJSDate(now).setZone(REVALLE_TIME_ZONE).toFormat('yyyy-MM-dd');
