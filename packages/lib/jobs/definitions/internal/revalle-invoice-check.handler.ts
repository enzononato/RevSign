import { runInvoiceCheck } from '../../../server-only/revalle/invoice/check';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleInvoiceCheckJobDefinition } from './revalle-invoice-check';

// REVALLE (v.29): nunca lança. Falha ou consulta sem resposta vira "—" na conferência (a tela não trava).
export const run = async ({ payload, io: _io }: { payload: TRevalleInvoiceCheckJobDefinition; io: JobRunIO }) => {
  await runInvoiceCheck({ invoiceFileId: payload.invoiceFileId, inputKey: payload.inputKey });
};
