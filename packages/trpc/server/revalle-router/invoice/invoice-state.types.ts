import { FINANCE_STATUSES } from '@documenso/lib/revalle/finance/finance-status';
import { INVOICE_PAYMENT_METHODS } from '@documenso/lib/revalle/invoice/payment';
import { PIX_HOLDER_CODES } from '@documenso/lib/revalle/invoice/pix-holder';
import { PIX_KEY_TYPES } from '@documenso/lib/revalle/invoice/pix-key';
import { z } from 'zod';

/** Fase 8: fornecedor, número e valor que a IA leu da NF (podem estar errados; a tela diz que vieram da IA). */
export const ZInvoiceDataSummarySchema = z.object({
  supplierName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  totalAmountCents: z.number().nullable(),
});

/**
 * Fase 8: outra NF viva com uma chave em comum ou o mesmo arquivo. Sem título nem id de propósito: quem vê o estado (o
 * remetente que vai enviar) pode não ter acesso à outra nota.
 */
export const ZInvoiceDuplicateSummarySchema = z.object({
  sentAt: z.date().nullable(),
  senderName: z.string(),
  status: z.enum(['PENDING', 'COMPLETED']),
});

export const ZInvoiceEnvelopeRequestSchema = z.object({ envelopeId: z.string().min(1) });

/**
 * Fase 9: as rotas que gravam "da nota" aceitam o arquivo da nota. Sem ele, valem quando o envio tem uma nota só; com 2+
 * notas, 400 `INVOICE_FILE_REQUIRED`.
 */
export const ZInvoiceFileRequestSchema = ZInvoiceEnvelopeRequestSchema.extend({
  envelopeItemId: z.string().min(1).optional(),
});

const ZInvoiceSuggestionSchema = z
  .object({
    accountCode: z.string(),
    accountName: z.string(),
    confidence: z.enum(['alta', 'media', 'baixa']),
    reason: z.string(),
  })
  .nullable();

const ZInvoiceFailureReasonSchema = z
  .enum([
    'TIMEOUT',
    'INVALID_RESPONSE',
    'UNKNOWN_ACCOUNT',
    'PROVIDER_ERROR',
    'NO_ACCOUNTS',
    'RATE_LIMITED',
    'NO_CONTENT',
  ])
  .nullable();

const ZInvoiceChoiceSchema = z.object({ code: z.string(), name: z.string().optional() }).nullable();

const ZInvoiceCostCenterSchema = z.object({ code: z.string(), name: z.string() }).nullable();

const ZSuggestionStatusSchema = z.enum(['PENDING', 'DONE', 'FAILED', 'SKIPPED']);

/** Fase 9: o que se sabe do boleto: a linha digitável (valor, vencimento) junto com o que a IA leu. */
export const ZBoletoDataSchema = z.object({
  beneficiaryName: z.string().nullable(),
  beneficiaryCnpj: z.string().nullable(),
  amountCents: z.number().nullable(),
  /** AAAA-MM-DD. */
  dueDate: z.string().nullable(),
  /** 47 dígitos. */
  digitableLine: z.string().nullable(),
});

/** Fase 9: aviso da conferência do boleto com as notas do envio (só aviso, nunca trava), com a mensagem pronta. */
export const ZBoletoWarningSchema = z.discriminatedUnion('code', [
  z.object({ code: z.literal('AMOUNT_MISMATCH'), amountCents: z.number(), message: z.string() }),
  // v.62: o boleto cobra o bruto (ou o total) de uma nota com retenção de impostos (o líquido é menor).
  z.object({ code: z.literal('GROSS_WITH_WITHHOLDING'), netAmountCents: z.number(), message: z.string() }),
  z.object({ code: z.literal('BENEFICIARY_MISMATCH'), message: z.string() }),
  z.object({ code: z.literal('OVERDUE'), dueDate: z.string(), message: z.string() }),
]);

/** v.61: com qual valor da nota o boleto bateu, com a frase pronta. */
export const ZBoletoAmountMatchSchema = z.object({
  kind: z.enum(['NET', 'PAYABLE', 'GROSS', 'DISPLAY']),
  via: z.enum(['NOTE', 'SUM', 'INSTALLMENTS']),
  message: z.string(),
});

/** Fase 9: o boleto no estado (só nos arquivos BOLETO). `status` SKIPPED = não foi para a IA (envio sem nota). */
export const ZInvoiceBoletoStateSchema = z.object({
  status: ZSuggestionStatusSchema,
  data: ZBoletoDataSchema.nullable(),
  warnings: z.array(ZBoletoWarningSchema),
  /** v.61: nulo se não bateu com nenhum valor (o aviso diz) ou se falta valor. */
  amountMatch: ZBoletoAmountMatchSchema.nullable(),
  /** v.61: as notas (`envelopeItemId`) que este boleto paga. */
  invoiceItemIds: z.array(z.string()),
});

/** v.61: os valores que a nota mostra, lidos pela IA (centavos). */
export const ZInvoiceAmountsSchema = z.object({
  grossAmountCents: z.number().nullable(),
  netAmountCents: z.number().nullable(),
  payableAmountCents: z.number().nullable(),
});

/** v.61: a forma de pagamento da nota no rascunho (quem envia vê a chave inteira: foi ele quem digitou). */
export const ZInvoicePaymentStateSchema = z.object({
  method: z.enum(INVOICE_PAYMENT_METHODS).nullable(),
  pixKey: z.string().nullable(),
  pixKeyType: z.enum(PIX_KEY_TYPES).nullable(),
  /** AAAA-MM-DD. */
  dueDate: z.string().nullable(),
  dueDateFromBoleto: z.boolean(),
  /** O vencimento lido dos boletos ligados à nota (AAAA-MM-DD). */
  suggestedDueDate: z.string().nullable(),
  boletoItemIds: z.array(z.string()),
  /** O boleto está no mesmo PDF da nota (a pessoa marcou). */
  boletoInInvoicePdf: z.boolean(),
  /** O envio tem algum arquivo de boleto. v.62: a exigência é por nota (`boletoItemIds`). */
  hasBoletoFile: z.boolean(),
  /** v.62: os boletos que quem enviou ligou a esta nota ("Boleto desta nota"), fora do casamento pelo valor. */
  pickedBoletoItemIds: z.array(z.string()),
  /** O que falta para o envio (nulo = pronta). */
  problem: z.string().nullable(),
  /** v.65: a chave veio da chave aprovada do fornecedor (quem envia vê só o resumo, nunca a chave inteira). */
  pixKeyFromSupplier: z.boolean(),
  /** v.65: o CNPJ do fornecedor lido da nota (o emitente na chave de acesso) e o nome lido. */
  supplierCnpj: z.string().nullable(),
  supplierName: z.string().nullable(),
  /** v.65: o titular da chave comparado com o fornecedor (nulo sem PIX ou sem chave). */
  pixHolder: z
    .object({
      code: z.enum(PIX_HOLDER_CODES),
      level: z.enum(['OK', 'LIGHT', 'STRONG', 'INFO']),
      requiresCheck: z.boolean(),
      checkedAt: z.date().nullable(),
      checkedByName: z.string().nullable(),
    })
    .nullable(),
  /** v.65: a chave aprovada guardada para o fornecedor: só o resumo ("CNPJ ••••0181") e a data. */
  supplierPixKey: z.object({ hint: z.string(), approvedAt: z.date() }).nullable(),
});

/** Fase 9: um arquivo do envio (na ordem dos arquivos), com o tipo e o que é "da nota". */
export const ZInvoiceDocumentStateSchema = z.object({
  envelopeItemId: z.string(),
  title: z.string(),
  order: z.number(),
  kind: z.enum(['NF', 'BOLETO', 'OTHER', 'UNKNOWN']),
  detectedBy: z.enum(['TEXT', 'SENDER']),
  /** Só NF: a posição entre as notas do envio. */
  position: z.object({ index: z.number(), total: z.number() }).nullable(),
  suggestionStatus: z.enum(['PENDING', 'DONE', 'FAILED', 'SKIPPED']),
  suggestion: ZInvoiceSuggestionSchema,
  failureReason: ZInvoiceFailureReasonSchema,
  invoiceData: ZInvoiceDataSummarySchema.nullable(),
  /** Só NF: as NFs vivas de outros envios com uma chave em comum ou o mesmo arquivo desta nota. */
  duplicates: z.array(ZInvoiceDuplicateSummarySchema),
  /** Só NF: a mesma nota já está antes neste envio (a posição da primeira). */
  duplicateInEnvelope: z.object({ index: z.number() }).nullable(),
  choice: ZInvoiceChoiceSchema,
  costCenter: ZInvoiceCostCenterSchema,
  /** Só NF: a situação desta nota no Financeiro (nulo nos outros tipos). */
  financeStatus: z.enum(FINANCE_STATUSES).nullable(),
  /** Só BOLETO (nulo nos outros tipos). */
  boleto: ZInvoiceBoletoStateSchema.nullable(),
  /** v.50: só NF: a unidade achada pelo CNPJ na nota, quando é outra que a do envio (nulo nos outros casos). */
  otherUnitName: z.string().nullable(),
  /** v.50: só NF e BOLETO: a "Descrição da nota" de quem enviou (nula sem descrição). */
  description: z.string().nullable(),
  /** v.61: só NF (nulo nos outros tipos). */
  amounts: ZInvoiceAmountsSchema.nullable(),
  /** v.61: só NF (nulo nos outros tipos). */
  payment: ZInvoicePaymentStateSchema.nullable(),
});

export const ZInvoiceStateSchema = z.object({
  isInvoice: z.enum(['YES', 'NO', 'UNKNOWN']),
  detectedBy: z.enum(['TEXT', 'SENDER']),
  suggestionStatus: z.enum(['PENDING', 'DONE', 'FAILED', 'SKIPPED']),
  suggestion: ZInvoiceSuggestionSchema,
  failureReason: ZInvoiceFailureReasonSchema,
  /** Nulo quando os três estão vazios. */
  invoiceData: ZInvoiceDataSummarySchema.nullable(),
  /** Fase 8: as outras notas que esta parece repetir (do envio mais antigo ao mais novo, até 5); vazio se não há. */
  duplicates: z.array(ZInvoiceDuplicateSummarySchema),
  choice: ZInvoiceChoiceSchema,
  /** Fase 7: centro de custo (lista fixa), exigido junto com a conta no primeiro envio. */
  costCenter: ZInvoiceCostCenterSchema,
  financeStatus: z.enum(FINANCE_STATUSES).nullable(),
  /** Nova versão em rascunho cujo envio falhou: o rascunho pode ser enviado, com a conta e o centro travados. */
  isFinanceSendReleased: z.boolean(),
  /** Versão substituída: a nova versão (link no cartão do remetente) e o que mudou. */
  supersededByEnvelopeId: z.string().nullable(),
  supersedeKind: z.enum(['ACCOUNT', 'COST_CENTER']).nullable(),
  aiAvailable: z.boolean(),
  /**
   * Fase 9: cada arquivo do envio. Os campos de cima: com uma nota, os dela (como antes); com 2+ notas, a situação da IA
   * agregada, a união das duplicadas e o resto nulo.
   */
  documents: z.array(ZInvoiceDocumentStateSchema),
  /** Envio de antes do bloco (ou nova versão dele): a selagem escreve a conta e o centro sozinha, acima da assinatura. */
  autoAnnotation: z.boolean(),
  /** Os blocos "Conta e centro de custo" postos no editor: o arquivo e a página (um por arquivo, de qualquer tipo). */
  annotationBoxes: z.array(z.object({ envelopeItemId: z.string(), page: z.number() })),
});

export type TInvoiceState = z.infer<typeof ZInvoiceStateSchema>;
