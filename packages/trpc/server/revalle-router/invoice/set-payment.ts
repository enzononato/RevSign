import { isFinanceMember } from '@documenso/lib/server-only/revalle/finance/members';
import {
  assertInvoiceEnvelopeAccess,
  assertInvoiceEnvelopeWritable,
} from '@documenso/lib/server-only/revalle/invoice/access';
import { getInvoiceState } from '@documenso/lib/server-only/revalle/invoice/classify';
import {
  sentPaymentForbiddenError,
  setInvoiceFilePayment,
  setSentInvoicePayment,
} from '@documenso/lib/server-only/revalle/invoice/payment';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';
import { assertInvoiceInUserScope } from '@documenso/lib/server-only/revalle/invoice/unit-scope';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';
import { DocumentStatus } from '@prisma/client';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoicePaymentRequestSchema, ZSetInvoicePaymentResponseSchema } from './set-payment.types';

/**
 * v.61: forma de pagamento da nota (Boleto ou PIX). No rascunho, por quem pode alterar o documento (v.70; a mesma
 * regra da descrição). Depois do envio, só o Financeiro das revendas da nota (ou o admin), nota por nota, na página da nota: a
 * nota que veio pela API sem a forma, ou com a forma errada (`setSentInvoicePayment`). Devolve o estado da nota fiscal.
 */
export const setInvoicePaymentRoute = authenticatedProcedure
  .input(ZSetInvoicePaymentRequestSchema)
  .output(ZSetInvoicePaymentResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const envelope = await prisma.envelope.findUnique({ where: { id: input.envelopeId }, select: { status: true } });

    // O Financeiro não é do time do documento: depois do envio, vale o perfil e a revenda da nota (404 fora dela).
    if (envelope && envelope.status !== DocumentStatus.DRAFT) {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { roles: true } });

      if (!isAdmin(user) && !(await isFinanceMember(ctx.user.id))) {
        // Quem não pode abrir o documento recebe 404 (não sabe que ele existe); o dono, a recusa.
        await assertInvoiceEnvelopeAccess({ envelopeId: input.envelopeId, userId: ctx.user.id });

        throw sentPaymentForbiddenError();
      }

      await assertInvoiceInUserScope({
        envelopeId: input.envelopeId,
        envelopeItemId: input.envelopeItemId,
        userId: ctx.user.id,
      });

      await setSentInvoicePayment({ ...input, user: ctx.user, requestMetadata: ctx.metadata });
    } else {
      await assertInvoiceEnvelopeWritable({ envelopeId: input.envelopeId, userId: ctx.user.id });
      await setInvoiceFilePayment(input);
    }

    const state = await getInvoiceState(input.envelopeId, {
      userId: ctx.user.id,
      ipAddress: ctx.metadata.requestMetadata.ipAddress,
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });
