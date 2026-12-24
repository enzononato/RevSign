import { getFormsActor, setFormCreator } from '@documenso/lib/server-only/revalle/forms/access';
import {
  deleteForm,
  getForm,
  getFormAudienceOptions,
  getFormTeamOptions,
  listForms,
  saveForm,
  setFormClosed,
  setFormTrackingTeams,
} from '@documenso/lib/server-only/revalle/forms/forms';
import {
  getFormLinkBulkPlan,
  getFormLinkBulkStatus,
  sendFormLinkToPerson,
  startFormLinkBulk,
} from '@documenso/lib/server-only/revalle/forms/link-notice';
import {
  assertFormIpRateLimit,
  confirmFormCode,
  getPublicForm,
  sendFormCode,
  submitForm,
  verifyFormIdentity,
} from '@documenso/lib/server-only/revalle/forms/public';
import { getFormMissing, getFormResults } from '@documenso/lib/server-only/revalle/forms/results';

import { authenticatedProcedure, procedure, router } from '../../trpc';
import {
  ZFormIdRequestSchema,
  ZFormLinkSendRequestSchema,
  ZFormResultsRequestSchema,
  ZPublicConfirmCodeRequestSchema,
  ZPublicFormRequestSchema,
  ZPublicSendCodeRequestSchema,
  ZPublicSubmitRequestSchema,
  ZPublicVerifyRequestSchema,
  ZSaveFormRequestSchema,
  ZSetFormClosedRequestSchema,
  ZSetFormCreatorRequestSchema,
  ZSetFormTrackingTeamsRequestSchema,
} from './forms.types';

/**
 * REVALLE (v.57): aba Formulários. Logado: o admin do sistema vê todos; quem tem o perfil "Criador de formulários", só os
 * dele (403 para os outros, 404 para formulário de outra pessoa, conferido na camada de baixo). `public.*`: a página
 * `/f/<código>`, sem login, com limite por IP (e por CPF na conferência).
 * v.63: quem está num time que acompanha um formulário lê esse formulário (get, results, missing); mudar continua do dono
 * e do admin (403 para quem acompanha).
 */
export const formsRouter = router({
  me: authenticatedProcedure.query(async ({ ctx }) => {
    const actor = await getFormsActor(ctx.user.id);

    return { canUse: actor.isAdmin || actor.isCreator, isAdmin: actor.isAdmin };
  }),

  list: authenticatedProcedure.query(async ({ ctx }) => await listForms({ userId: ctx.user.id })),

  get: authenticatedProcedure
    .input(ZFormIdRequestSchema)
    .query(async ({ ctx, input }) => await getForm({ userId: ctx.user.id, formId: input.formId })),

  options: authenticatedProcedure.query(async ({ ctx }) => await getFormAudienceOptions({ userId: ctx.user.id })),

  // v.63: os times padrão para "Times que acompanham" (quem cria e o admin).
  teamOptions: authenticatedProcedure.query(async ({ ctx }) => await getFormTeamOptions({ userId: ctx.user.id })),

  save: authenticatedProcedure.input(ZSaveFormRequestSchema).mutation(
    async ({ ctx, input }) =>
      await saveForm({
        userId: ctx.user.id,
        id: input.id,
        definition: input.definition,
        trackingTeamIds: input.trackingTeamIds,
      }),
  ),

  setTrackingTeams: authenticatedProcedure.input(ZSetFormTrackingTeamsRequestSchema).mutation(
    async ({ ctx, input }) =>
      await setFormTrackingTeams({
        userId: ctx.user.id,
        formId: input.formId,
        standardTeamIds: input.standardTeamIds,
      }),
  ),

  setClosed: authenticatedProcedure.input(ZSetFormClosedRequestSchema).mutation(async ({ ctx, input }) => {
    await setFormClosed({ userId: ctx.user.id, formId: input.formId, closed: input.closed });

    return { ok: true };
  }),

  delete: authenticatedProcedure.input(ZFormIdRequestSchema).mutation(async ({ ctx, input }) => {
    await deleteForm({ userId: ctx.user.id, formId: input.formId });

    return { ok: true };
  }),

  results: authenticatedProcedure
    .input(ZFormResultsRequestSchema)
    .query(
      async ({ ctx, input }) =>
        await getFormResults({ userId: ctx.user.id, formId: input.formId, filters: input.filters ?? {} }),
    ),

  missing: authenticatedProcedure
    .input(ZFormResultsRequestSchema)
    .query(
      async ({ ctx, input }) =>
        await getFormMissing({ userId: ctx.user.id, formId: input.formId, filters: input.filters ?? {} }),
    ),

  // v.63: o link a quem falta. Dono, admin e quem acompanha (só as pessoas das revendas dele); nunca o código.
  linkSend: authenticatedProcedure
    .input(ZFormLinkSendRequestSchema)
    .mutation(
      async ({ ctx, input }) =>
        await sendFormLinkToPerson({ userId: ctx.user.id, formId: input.formId, ref: input.ref }),
    ),

  linkBulkPlan: authenticatedProcedure
    .input(ZFormResultsRequestSchema)
    .query(
      async ({ ctx, input }) =>
        await getFormLinkBulkPlan({ userId: ctx.user.id, formId: input.formId, filters: input.filters ?? {} }),
    ),

  linkBulkStart: authenticatedProcedure
    .input(ZFormResultsRequestSchema)
    .mutation(
      async ({ ctx, input }) =>
        await startFormLinkBulk({ userId: ctx.user.id, formId: input.formId, filters: input.filters ?? {} }),
    ),

  linkBulkStatus: authenticatedProcedure
    .input(ZFormIdRequestSchema)
    .query(async ({ ctx, input }) => await getFormLinkBulkStatus({ userId: ctx.user.id, formId: input.formId })),

  setCreator: authenticatedProcedure.input(ZSetFormCreatorRequestSchema).mutation(async ({ ctx, input }) => {
    await setFormCreator({ userId: input.userId, isCreator: input.isCreator, adminId: ctx.user.id });

    return { ok: true };
  }),

  public: router({
    get: procedure.input(ZPublicFormRequestSchema).query(async ({ ctx, input }) => {
      await assertFormIpRateLimit(ctx.metadata.requestMetadata);

      return await getPublicForm(input.code);
    }),

    verify: procedure.input(ZPublicVerifyRequestSchema).mutation(async ({ ctx, input }) => {
      await assertFormIpRateLimit(ctx.metadata.requestMetadata);

      return await verifyFormIdentity({ ...input, requestMetadata: ctx.metadata.requestMetadata });
    }),

    // v.60: o código no e-mail pessoal, entre a conferência e as respostas.
    sendCode: procedure.input(ZPublicSendCodeRequestSchema).mutation(async ({ ctx, input }) => {
      await assertFormIpRateLimit(ctx.metadata.requestMetadata);

      return await sendFormCode({ ...input, requestMetadata: ctx.metadata.requestMetadata });
    }),

    confirmCode: procedure.input(ZPublicConfirmCodeRequestSchema).mutation(async ({ ctx, input }) => {
      await assertFormIpRateLimit(ctx.metadata.requestMetadata);

      return await confirmFormCode(input);
    }),

    submit: procedure.input(ZPublicSubmitRequestSchema).mutation(async ({ ctx, input }) => {
      await assertFormIpRateLimit(ctx.metadata.requestMetadata);

      return await submitForm({ ...input, requestMetadata: ctx.metadata.requestMetadata });
    }),
  }),
});
