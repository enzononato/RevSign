import { moveOwnDraftToUnitTeam } from '@documenso/lib/server-only/revalle/units/move-invoice-unit';

import { authenticatedProcedure } from '../../trpc';
import { ZInvoiceMoveDraftUnitRequestSchema, ZInvoiceMoveDraftUnitResponseSchema } from './move-draft-unit.types';

/**
 * REVALLE (v.38): quem está em mais de uma unidade escolhe, no envio, de que unidade é a nota. O rascunho vai junto para
 * o time da pessoa na unidade escolhida (ver `moveOwnDraftToUnitTeam`).
 */
export const invoiceMoveDraftUnitRoute = authenticatedProcedure
  .input(ZInvoiceMoveDraftUnitRequestSchema)
  .output(ZInvoiceMoveDraftUnitResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, teamId } = input;

    return await moveOwnDraftToUnitTeam({
      envelopeId,
      teamId,
      userId: ctx.user.id,
      requestMetadata: ctx.metadata,
    });
  });
