import { getInvoiceMoveOptions, moveInvoiceToUnit } from '@documenso/lib/server-only/revalle/units/move-invoice-unit';

import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZInvoiceMoveUnitOptionsRequestSchema,
  ZInvoiceMoveUnitOptionsResponseSchema,
  ZInvoiceMoveUnitRequestSchema,
  ZInvoiceMoveUnitResponseSchema,
} from './move-unit.types';

/**
 * REVALLE (v.30): "Mudar de unidade" na página da nota. Só o admin do sistema: sem sessão 401, logado sem ADMIN 403.
 * A nota e todas as versões dela vão para o time escolhido de uma unidade (ver `moveInvoiceToUnit`).
 */
export const invoiceMoveUnitOptionsRoute = financeAdminProcedure
  .input(ZInvoiceMoveUnitOptionsRequestSchema)
  .output(ZInvoiceMoveUnitOptionsResponseSchema)
  .query(async ({ input }) => {
    const { envelopeId } = input;

    return await getInvoiceMoveOptions({ envelopeId });
  });

export const invoiceMoveUnitRoute = financeAdminProcedure
  .input(ZInvoiceMoveUnitRequestSchema)
  .output(ZInvoiceMoveUnitResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, teamId, reason } = input;

    return await moveInvoiceToUnit({
      envelopeId,
      teamId,
      reason,
      actorId: ctx.user.id,
      requestMetadata: ctx.metadata,
    });
  });
