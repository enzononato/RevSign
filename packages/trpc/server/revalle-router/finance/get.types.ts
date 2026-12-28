import { FINANCE_STATUSES } from '@documenso/lib/revalle/finance/finance-status';
import { PIX_HOLDER_CODES } from '@documenso/lib/revalle/invoice/pix-holder';
import { PIX_KEY_TYPES } from '@documenso/lib/revalle/invoice/pix-key';
import { z } from 'zod';

export const ZGetFinanceCardRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** Fase 9: a nota (o arquivo). Obrigatório com 2+ notas (senão 400 `INVOICE_FILE_REQUIRED`); sem ele, a nota única. */
  envelopeItemId: z.string().min(1).optional(),
});

export const ZGetFinanceCardResponseSchema = z.object({
  envelopeId: z.string(),
  /** Fase 9: a nota do cartão (o arquivo), o título dele e a posição entre as notas do envio. */
  envelopeItemId: z.string(),
  documentTitle: z.string(),
  position: z.object({ index: z.number(), total: z.number() }),
  envelopeStatus: z.enum(['DRAFT', 'PENDING', 'COMPLETED', 'REJECTED', 'CANCELLED']),
  financeStatus: z.enum(FINANCE_STATUSES).nullable(),
  account: z.object({ code: z.string(), name: z.string().nullable() }).nullable(),
  /** v.41: o código do centro da nota (o diálogo de correção parte dele; nulo = "Aprovar" exige `costCenterCode`). */
  costCenterCode: z.string().nullable(),
  costCenterLabel: z.string().nullable(),
  choiceBy: z.string().nullable(),
  choiceAt: z.date().nullable(),
  suggestion: z
    .object({ code: z.string(), name: z.string().nullable(), confidence: z.string(), reason: z.string() })
    .nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.date().nullable(),
  version: z.number(),
  previousEnvelopeId: z.string().nullable(),
  supersededByEnvelopeId: z.string().nullable(),
  supersedeReason: z.string().nullable(),
  supersedeKind: z.enum(['ACCOUNT', 'COST_CENTER']).nullable(),
  canRetakeChange: z.boolean(),
  rejected: z.boolean(),
  /** v.29: a última marcação de "Conferir na Receita" foi "problema": o motivo (o alerta ao aprovar). */
  receitaProblem: z.object({ reason: z.string() }).nullable(),
  /** v.65: o titular da chave PIX (o cartão é do Financeiro da revenda da nota: a chave vem inteira em `keyLabel`). */
  pixHolder: z
    .object({
      code: z.enum(PIX_HOLDER_CODES),
      level: z.enum(['OK', 'LIGHT', 'STRONG', 'INFO']),
      requiresCheck: z.boolean(),
      checkedAt: z.date().nullable(),
      checkedByName: z.string().nullable(),
      keyLabel: z.string(),
      pixKeyType: z.enum(PIX_KEY_TYPES),
      supplier: z.string(),
    })
    .nullable(),
  /** v.65: a última chave aprovada para o fornecedor (só o resumo) e se a chave desta nota é outra. */
  supplierKey: z
    .object({ hint: z.string(), approvedAt: z.date(), differs: z.boolean(), isFromThisNote: z.boolean() })
    .nullable(),
});

export type TGetFinanceCardResponse = z.infer<typeof ZGetFinanceCardResponseSchema>;
