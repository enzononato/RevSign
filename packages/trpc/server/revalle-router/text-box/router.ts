import {
  createRevalleTextBox,
  deleteRevalleTextBox,
  findRevalleTextBoxesForUser,
  updateRevalleTextBox,
} from '@documenso/lib/server-only/revalle/text-box/text-box';

import { authenticatedProcedure, router } from '../../trpc';
import {
  ZCreateTextBoxRequestSchema,
  ZDeleteTextBoxRequestSchema,
  ZDeleteTextBoxResponseSchema,
  ZFindTextBoxesRequestSchema,
  ZFindTextBoxesResponseSchema,
  ZTextBoxResponseSchema,
  ZUpdateTextBoxRequestSchema,
} from './text-box.types';

/**
 * As caixas de texto de quem envia (v.50; várias por arquivo, em qualquer documento). Mesma regra de edição dos campos e
 * do bloco "Conta e centro de custo": o envelope que a pessoa abre no time da sessão, só em rascunho. Sem acesso ou
 * arquivo de outro envelope: 404; já enviado: 400. Ler (`find`) vale em qualquer situação do envelope.
 */
export const textBoxRouter = router({
  find: authenticatedProcedure
    .input(ZFindTextBoxesRequestSchema)
    .output(ZFindTextBoxesResponseSchema)
    .query(async ({ input, ctx }) => ({
      boxes: await findRevalleTextBoxesForUser({
        userId: ctx.user.id,
        teamId: ctx.teamId,
        envelopeId: input.envelopeId,
      }),
    })),

  create: authenticatedProcedure
    .input(ZCreateTextBoxRequestSchema)
    .output(ZTextBoxResponseSchema)
    .mutation(async ({ input, ctx }) =>
      createRevalleTextBox({
        userId: ctx.user.id,
        teamId: ctx.teamId,
        envelopeId: input.envelopeId,
        envelopeItemId: input.envelopeItemId,
        id: input.id,
        rect: input.rect,
        text: input.text,
      }),
    ),

  update: authenticatedProcedure
    .input(ZUpdateTextBoxRequestSchema)
    .output(ZTextBoxResponseSchema)
    .mutation(async ({ input, ctx }) =>
      updateRevalleTextBox({
        userId: ctx.user.id,
        teamId: ctx.teamId,
        envelopeId: input.envelopeId,
        envelopeItemId: input.envelopeItemId,
        id: input.id,
        rect: input.rect,
        text: input.text,
      }),
    ),

  delete: authenticatedProcedure
    .input(ZDeleteTextBoxRequestSchema)
    .output(ZDeleteTextBoxResponseSchema)
    .mutation(async ({ input, ctx }) => {
      await deleteRevalleTextBox({
        userId: ctx.user.id,
        teamId: ctx.teamId,
        envelopeId: input.envelopeId,
        envelopeItemId: input.envelopeItemId,
        id: input.id,
      });

      return { ok: true as const };
    }),
});
