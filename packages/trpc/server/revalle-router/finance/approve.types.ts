import { z } from 'zod';

export const ZApproveFinanceAccountRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** Fase 9: a nota (o arquivo). Obrigatório com 2+ notas (senão 400 `INVOICE_FILE_REQUIRED`); sem ele, a nota única. */
  envelopeItemId: z.string().min(1).optional(),
  /** "Definir e aprovar": a conta de uma NF enviada que ainda não tem conta (marcada depois do envio). */
  code: z.string().trim().min(1).max(50).optional(),
  /**
   * v.41: o centro de custo da nota que ainda não tem (obrigatório nela: senão 400 `COST_CENTER_REQUIRED`), gravado junto
   * com a aprovação. Ignorado na nota que já tem centro (corrigir é `finance.correct`).
   */
  costCenterCode: z.string().trim().min(1).max(10).optional(),
  /**
   * v.65: "Conferi o titular da chave PIX". Exigido (senão 400 `PIX_HOLDER_CHECK_REQUIRED`) quando a chave PIX é de outro
   * CNPJ (fora da raiz do fornecedor) ou de CPF e ainda não foi conferida; fica no histórico com quem marcou e quando.
   */
  pixHolderChecked: z.boolean().optional(),
});

export const ZApproveFinanceAccountResponseSchema = z.object({
  /** `false`: a NF já estava aprovada (clique duplo ou repetição); nada foi gravado nem disparado. */
  approved: z.boolean(),
});

export type TApproveFinanceAccountResponse = z.infer<typeof ZApproveFinanceAccountResponseSchema>;
