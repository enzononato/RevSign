import { createInvoiceNewVersion } from '@documenso/lib/server-only/revalle/finance/new-version';
import {
  assertPixHolderBeforeCorrection,
  recordPixHolderAfterCorrection,
} from '@documenso/lib/server-only/revalle/invoice/supplier-pix';
import { assertInvoiceInUserScope } from '@documenso/lib/server-only/revalle/invoice/unit-scope';

import { ZCorrectFinanceInvoiceRequestSchema, ZCorrectFinanceInvoiceResponseSchema } from './correct.types';
import { financeProcedure } from './finance-procedure';

/**
 * "Corrigir conta ou centro" (só membro do Financeiro; v.41, no lugar de `changeAccount`): a NF ganha UMA nova versão com
 * a conta nova, o centro novo ou os dois, que todos assinam de novo.
 */
export const correctFinanceInvoiceRoute = financeProcedure
  .input(ZCorrectFinanceInvoiceRequestSchema)
  .output(ZCorrectFinanceInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId, accountCode, costCenterCode, reason, pixHolderChecked } = input;
    const user = { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email };

    await assertInvoiceInUserScope({ envelopeId, envelopeItemId, userId: ctx.user.id });

    // v.65: a correção de um envio com uma nota aprova a nova versão: confere o titular da chave PIX como a aprovação.
    await assertPixHolderBeforeCorrection({ envelopeId, envelopeItemId, pixHolderChecked });

    const result = await createInvoiceNewVersion({
      envelopeId,
      envelopeItemId,
      change: { accountCode, costCenterCode },
      reason,
      user,
      requestMetadata: ctx.metadata,
    });

    await recordPixHolderAfterCorrection({
      newEnvelopeId: result.newEnvelopeId,
      pixHolderChecked,
      user,
      requestMetadata: ctx.metadata,
    });

    return result;
  });
