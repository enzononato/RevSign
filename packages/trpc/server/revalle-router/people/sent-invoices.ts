import { listSentInvoicesOutsideUnit } from '@documenso/lib/server-only/revalle/units/move-invoice-unit';

import { financeAdminProcedure } from '../finance/admin-procedure';
import { ZPeopleSentInvoicesRequestSchema, ZPeopleSentInvoicesResponseSchema } from './sent-invoices.types';

/**
 * REVALLE (v.30): as notas que a pessoa enviou por times de outras unidades que não a escolhida (quantas e as mais
 * recentes). Só o admin do sistema (401/403 como o resto da página Pessoas). Só leitura; nada de título em log.
 */
export const sentInvoicesRoute = financeAdminProcedure
  .input(ZPeopleSentInvoicesRequestSchema)
  .output(ZPeopleSentInvoicesResponseSchema)
  .query(async ({ input }) => {
    const { userId, organisationId } = input;

    return await listSentInvoicesOutsideUnit({ userId, organisationId });
  });
