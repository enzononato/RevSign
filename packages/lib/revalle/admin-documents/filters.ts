import { DateTime } from 'luxon';
import { z } from 'zod';

import { REVALLE_TIME_ZONE } from '../date-format';

/** REVALLE (v.33): filtros de Admin → Documentos, os mesmos na tela (URL), na rota e na planilha. */

export const ADMIN_DOCUMENT_EXPORT_LIMIT = 10_000;

export const ADMIN_DOCUMENT_EXPORT_LIMIT_MESSAGE = 'Filtre por período para baixar menos de 10.000 documentos.';

export const ADMIN_DOCUMENT_DATE_ORDER_MESSAGE = 'A data inicial é depois da data final.';

export const ADMIN_DOCUMENT_TYPES = ['NOTA_FISCAL', 'APENAS_ASSINAR', 'CONTRATO', 'PATRIMONIO', 'FORMULARIO'] as const;

export type AdminDocumentType = (typeof ADMIN_DOCUMENT_TYPES)[number];

export const ADMIN_DOCUMENT_TYPE_LABELS: Record<AdminDocumentType, string> = {
  NOTA_FISCAL: 'Nota fiscal',
  APENAS_ASSINAR: 'Apenas assinar',
  CONTRATO: 'Contrato para colaboradores',
  PATRIMONIO: 'Patrimônio',
  // v.58: o termo com assinatura de um formulário (sai do time interno dos contratos, mas não é contrato).
  FORMULARIO: 'Termo de formulário',
};

/** Rascunhos e excluídos ficam fora sem filtro; `TODOS` mostra tudo. */
export const ADMIN_DOCUMENT_SITUATIONS = [
  'PENDING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'DRAFT',
  'DELETED',
  // v.69: só leitura: os assinados que alguém excluiu antes da trava (a versão de nota substituída não entra).
  'DELETED_SIGNED',
  'TODOS',
] as const;

export type AdminDocumentSituation = (typeof ADMIN_DOCUMENT_SITUATIONS)[number];

export const ADMIN_DOCUMENT_SITUATION_LABELS: Record<Exclude<AdminDocumentSituation, 'TODOS'>, string> = {
  PENDING: 'Pendente',
  COMPLETED: 'Concluído',
  REJECTED: 'Recusado',
  CANCELLED: 'Cancelado',
  DRAFT: 'Rascunho',
  DELETED: 'Excluído',
  DELETED_SIGNED: 'Assinado e excluído (antes da trava)',
};

/** Valor do filtro de unidade para os documentos do espaço pessoal (fora das unidades). */
export const ADMIN_DOCUMENT_PERSONAL_UNIT = 'pessoal';

const ZDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => DateTime.fromISO(value, { zone: REVALLE_TIME_ZONE }).isValid);

export const ZAdminDocumentFiltersSchema = z.object({
  query: z.string().trim().min(1).max(200).optional(),
  from: ZDaySchema.optional(),
  to: ZDaySchema.optional(),
  /**
   * v.60: "Revenda": o id ou o `url` da organização da unidade (ou `pessoal`, o espaço pessoal). Vale o time do envio. O
   * nome da chave é o de antes (v.33), para quem já chama a rota.
   */
  organisationId: z.string().trim().min(1).max(64).optional(),
  /** Pelo nome: os times padrão são os mesmos em todas as unidades. */
  team: z.string().trim().min(1).max(100).optional(),
  situation: z.enum(ADMIN_DOCUMENT_SITUATIONS).optional(),
  type: z.enum(ADMIN_DOCUMENT_TYPES).optional(),
});

export type TAdminDocumentFilters = z.infer<typeof ZAdminDocumentFiltersSchema>;

export const ADMIN_DOCUMENT_FILTER_PARAMS: Record<keyof TAdminDocumentFilters, string> = {
  query: 'busca',
  from: 'de',
  to: 'ate',
  organisationId: 'revenda', // v.60: era `unidade` (ainda lido, ver LEGACY_PARAMS)
  team: 'time',
  situation: 'situacao',
  type: 'tipo',
};

/**
 * Os parâmetros antigos, ainda lidos quando o novo não vem: a busca geral do painel (`?term=user:12`) e o filtro de
 * unidade de antes da v.60 (`?unidade=<id>`, links salvos).
 */
const LEGACY_PARAMS: Partial<Record<keyof TAdminDocumentFilters, string>> = {
  query: 'term',
  organisationId: 'unidade',
};

const FILTER_KEYS = Object.keys(ADMIN_DOCUMENT_FILTER_PARAMS) as (keyof TAdminDocumentFilters)[];

const readParams = (params: URLSearchParams) =>
  Object.fromEntries(
    FILTER_KEYS.map((key) => {
      const legacy = LEGACY_PARAMS[key];
      const raw =
        params.get(ADMIN_DOCUMENT_FILTER_PARAMS[key])?.trim() || (legacy ? params.get(legacy)?.trim() : undefined);

      return [key, raw || undefined];
    }),
  );

/** v.60: a unidade do filtro "Revenda", pelo id ou pelo `url` da organização. */
export const isAdminDocumentUnit = (unit: { organisationId: string; url: string }, value: string | undefined) =>
  value !== undefined && (unit.organisationId === value || unit.url === value);

/** Filtros da URL. Um valor inválido torna o resultado inválido (a planilha responde 400). */
export const parseAdminDocumentParams = (params: URLSearchParams) =>
  ZAdminDocumentFiltersSchema.safeParse(readParams(params));

/** A mesma leitura para a tela: o filtro inválido é ignorado. */
export const readAdminDocumentParams = (params: URLSearchParams): TAdminDocumentFilters => {
  const raw = readParams(params);
  const filters: TAdminDocumentFilters = {};

  for (const key of FILTER_KEYS) {
    const parsed = ZAdminDocumentFiltersSchema.shape[key].safeParse(raw[key]);

    if (parsed.success && parsed.data !== undefined) {
      Object.assign(filters, { [key]: parsed.data });
    }
  }

  return filters;
};

export const adminDocumentFiltersToParams = (filters: TAdminDocumentFilters): URLSearchParams => {
  const params = new URLSearchParams();

  for (const key of FILTER_KEYS) {
    const value = filters[key];

    if (value) {
      params.set(ADMIN_DOCUMENT_FILTER_PARAMS[key], value);
    }
  }

  return params;
};

/** Datas `AAAA-MM-DD` comparam como texto. */
export const adminDocumentFiltersError = ({ from, to }: Pick<TAdminDocumentFilters, 'from' | 'to'>): string | null =>
  from && to && from > to ? ADMIN_DOCUMENT_DATE_ORDER_MESSAGE : null;

const MAX_POSTGRES_INT = 2147483647;

const positiveInt = (value: string): number | null => {
  const number = Number(value.trim());

  return /^\d+$/.test(value.trim()) && number > 0 && number <= MAX_POSTGRES_INT ? number : null;
};

/** A busca por código que a tela já tinha. `null`: texto livre. `NOTHING`: código que não pode existir. */
export type AdminDocumentCode =
  | { kind: 'USER' | 'TEAM' | 'RECIPIENT_ID'; id: number }
  | { kind: 'RECIPIENT_TEXT' | 'ENVELOPE' | 'DOCUMENT'; value: string }
  | { kind: 'NOTHING' };

export const parseAdminDocumentCode = (query: string): AdminDocumentCode | null => {
  const text = query.trim();

  for (const [prefix, kind] of [
    ['user:', 'USER'],
    ['team:', 'TEAM'],
  ] as const) {
    if (text.startsWith(prefix)) {
      const id = positiveInt(text.slice(prefix.length));

      return id === null ? { kind: 'NOTHING' } : { kind, id };
    }
  }

  if (text.startsWith('recipient:')) {
    const value = text.slice('recipient:'.length).trim();
    const id = positiveInt(value);

    if (value.length === 0) {
      return { kind: 'NOTHING' };
    }

    return id === null ? { kind: 'RECIPIENT_TEXT', value } : { kind: 'RECIPIENT_ID', id };
  }

  if (text.startsWith('envelope_')) {
    return { kind: 'ENVELOPE', value: text };
  }

  if (text.startsWith('document_')) {
    return { kind: 'DOCUMENT', value: text };
  }

  return null;
};
