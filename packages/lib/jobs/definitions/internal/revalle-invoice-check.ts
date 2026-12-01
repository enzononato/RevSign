import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.29): conferência automática de uma nota fiscal (chave, número, CNPJ do emitente na Receita, fornecedor e
// Revalle como destinatária). O payload só leva ids: o handler relê a nota (o log do job mostra o payload).
const REVALLE_INVOICE_CHECK_JOB_DEFINITION_ID = 'internal.revalle-invoice-check';

const REVALLE_INVOICE_CHECK_JOB_DEFINITION_SCHEMA = z.object({
  /** A linha do arquivo da nota (`RevalleInvoiceFile.id`). */
  invoiceFileId: z.string(),
  /** O que entrou na conferência quando ela foi pedida: se mudou, o job sai sem gravar (outro já foi pedido). */
  inputKey: z.string(),
});

export type TRevalleInvoiceCheckJobDefinition = z.infer<typeof REVALLE_INVOICE_CHECK_JOB_DEFINITION_SCHEMA>;

export const REVALLE_INVOICE_CHECK_JOB_DEFINITION = {
  id: REVALLE_INVOICE_CHECK_JOB_DEFINITION_ID,
  name: 'Revalle Invoice Check',
  version: '1.0.0',
  trigger: {
    name: REVALLE_INVOICE_CHECK_JOB_DEFINITION_ID,
    schema: REVALLE_INVOICE_CHECK_JOB_DEFINITION_SCHEMA,
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-invoice-check.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<typeof REVALLE_INVOICE_CHECK_JOB_DEFINITION_ID, TRevalleInvoiceCheckJobDefinition>;
