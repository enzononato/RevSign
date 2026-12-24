import { FINANCE_STATUSES } from '@documenso/lib/revalle/finance/finance-status';
import { INVOICE_CHECK_MARKS } from '@documenso/lib/revalle/invoice/invoice-check';
import { INVOICE_ROW_STATUSES, ZInvoiceFiltersSchema } from '@documenso/lib/revalle/invoice/invoice-filters';
import { INVOICE_PAYMENT_METHODS } from '@documenso/lib/revalle/invoice/payment';
import { PIX_KEY_TYPES } from '@documenso/lib/revalle/invoice/pix-key';
import { ReadStatus, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';
import { z } from 'zod';

import { ZInvoiceDataSummarySchema } from './invoice-state.types';

export const ZFindInvoicesRequestSchema = ZInvoiceFiltersSchema.extend({
  page: z.number().int().min(1).default(1),
  perPage: z.number().int().min(1).max(100).default(20),
});

/** Fase 9: uma linha por nota. `id`, `title`, `link`, `recipients` e `version` são do envio; o resto, da nota. */
export const ZInvoiceListRowSchema = z.object({
  id: z.string(),
  /** Fase 9: o arquivo da nota (a página da NF tem a âncora `#nota-{envelopeItemId}`). */
  envelopeItemId: z.string(),
  /** Fase 9: o nome do arquivo da nota. */
  documentTitle: z.string(),
  /** Fase 9: a posição da nota entre as notas do envio (1 de 1 no envio de uma nota). */
  position: z.object({ index: z.number(), total: z.number() }),
  title: z.string(),
  senderName: z.string(),
  senderEmail: z.string(),
  /** Nula para o rascunho que está com o Financeiro (ainda não enviado). */
  sentAt: z.date().nullable(),
  completedAt: z.date().nullable(),
  status: z.enum(INVOICE_ROW_STATUSES),
  deleted: z.boolean(),
  account: z.object({ code: z.string(), name: z.string().nullable() }).nullable(),
  accountKind: z.enum(['PAYABLE', 'RECEIVABLE']).nullable(),
  suggestion: z.object({ code: z.string(), confidence: z.string() }).nullable(),
  /** Fase 8: lido pela IA; nulo quando os três estão vazios. */
  invoiceData: ZInvoiceDataSummarySchema.nullable(),
  /** Fase 8: outra NF viva (Fase 9: de outro envio) tem uma chave em comum ou o mesmo arquivo desta nota. `false` para quem não é do Financeiro, da Contabilidade nem admin. */
  isPossibleDuplicate: z.boolean(),
  acceptedSuggestion: z.boolean().nullable(),
  financeStatus: z.enum(FINANCE_STATUSES).nullable(),
  version: z.number(),
  approvedBy: z.string().nullable(),
  costCenterCode: z.string().nullable(),
  costCenterLabel: z.string().nullable(),
  link: z.string().nullable(),
  /** v.29: a marca da conferência da nota; nula sem conferência pronta. */
  checkMark: z.enum(INVOICE_CHECK_MARKS).nullable(),
  /**
   * v.41: cancelada pelo Financeiro (o envio inteiro): quando, quem (nome congelado), o motivo e se alguma nota já estava
   * aprovada (a marca discreta "já aprovada"). Nula se não foi cancelada.
   */
  cancelled: z
    .object({ at: z.date(), byName: z.string().nullable(), reason: z.string(), afterApproval: z.boolean() })
    .nullable(),
  /** v.50: a revenda (unidade efetiva) da nota: a achada pelo CNPJ nela, ou a do envio. Nula fora das unidades. */
  unitName: z.string().nullable(),
  /** v.50: a "Descrição da nota" de quem enviou (nula sem descrição). */
  description: z.string().nullable(),
  /** v.61: a forma de pagamento (nula = "não informada"); a chave inteira só para o Financeiro e o admin. */
  payment: z.object({
    method: z.enum(INVOICE_PAYMENT_METHODS).nullable(),
    pixKeyType: z.enum(PIX_KEY_TYPES).nullable(),
    pixKey: z.string().nullable(),
    /** AAAA-MM-DD. */
    dueDate: z.string().nullable(),
  }),
  /** v.61: "A lançar" ou "Lançada", só para o Financeiro, a Contabilidade e o admin. */
  launch: z
    .object({
      stage: z.enum(['TO_LAUNCH', 'LAUNCHED']),
      launchedAt: z.date().nullable(),
      launchedByName: z.string().nullable(),
      isLegacy: z.boolean(),
    })
    .nullable(),
  /** REVALLE (redesign v3): quem assina, na ordem de assinatura; sem cópia nem visualizador. */
  recipients: z.array(
    z.object({
      name: z.string(),
      email: z.string(),
      signingStatus: z.nativeEnum(SigningStatus),
      role: z.nativeEnum(RecipientRole),
      sendStatus: z.nativeEnum(SendStatus), // REVALLE: estágio no tooltip dos encaixes
      readStatus: z.nativeEnum(ReadStatus), // REVALLE:
    }),
  ),
});

export const ZFindInvoicesResponseSchema = z.object({
  data: z.array(ZInvoiceListRowSchema),
  count: z.number(),
  currentPage: z.number(),
  perPage: z.number(),
  totalPages: z.number(),
});

export type TFindInvoicesResponse = z.infer<typeof ZFindInvoicesResponseSchema>;
