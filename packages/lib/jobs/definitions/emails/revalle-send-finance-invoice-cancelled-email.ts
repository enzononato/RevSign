import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.50): o Financeiro cancelou a nota fiscal: aviso a quem enviou.
const REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_ID = 'send.revalle.finance.invoice.cancelled.email';

const REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_SCHEMA = z.object({
  envelopeId: z.string(),
});

export type TRevalleSendFinanceInvoiceCancelledEmailJobDefinition = z.infer<
  typeof REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_SCHEMA
>;

export const REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION = {
  id: REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_ID,
  name: 'Revalle Send Finance Invoice Cancelled Email',
  version: '1.0.0',
  trigger: {
    name: REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_ID,
    schema: REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_SCHEMA,
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-send-finance-invoice-cancelled-email.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_SEND_FINANCE_INVOICE_CANCELLED_EMAIL_JOB_DEFINITION_ID,
  TRevalleSendFinanceInvoiceCancelledEmailJobDefinition
>;
