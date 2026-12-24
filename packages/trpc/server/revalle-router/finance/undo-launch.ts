import { undoInvoiceLaunch } from '@documenso/lib/server-only/revalle/finance/launch';

import { financeProcedure } from './finance-procedure';
import { ZUndoFinanceLaunchRequestSchema, ZUndoFinanceLaunchResponseSchema } from './undo-launch.types';

/** v.61, "Desfazer lançamento": só o Financeiro das unidades da nota; quem e quando ficam no histórico. */
export const undoFinanceLaunchRoute = financeProcedure
  .input(ZUndoFinanceLaunchRequestSchema)
  .output(ZUndoFinanceLaunchResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await undoInvoiceLaunch({
      envelopeId: input.envelopeId,
      envelopeItemId: input.envelopeItemId,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata,
    });
  });
