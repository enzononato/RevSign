import { recordUnitChoiceAttempt } from '@documenso/lib/server-only/revalle/unit-choice/attempts';
import { getUnitChoiceForm } from '@documenso/lib/server-only/revalle/unit-choice/form';
import { saveUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/save';

import { authenticatedProcedure, router } from '../../trpc';
import {
  ZUnitChoiceGetResponseSchema,
  ZUnitChoiceRecordAttemptRequestSchema,
  ZUnitChoiceRecordAttemptResponseSchema,
  ZUnitChoiceSaveRequestSchema,
  ZUnitChoiceSaveResponseSchema,
} from './schema';

/**
 * REVALLE (v.27, Task 3): `revalle.unitChoice.{get,save,recordAttempt}`, a tela "Suas unidades" da própria pessoa (sem
 * sessão 401). Conta de fora da empresa: `get` vem vazio, `save` dá 403 e `recordAttempt` não grava. Depois de
 * confirmada, `save` dá 403 `UNIT_CHOICE_LOCKED`. Nada de nome, e-mail ou CPF nos logs.
 */
export const unitChoiceRouter = router({
  get: authenticatedProcedure
    .output(ZUnitChoiceGetResponseSchema)
    .query(async ({ ctx }) => await getUnitChoiceForm(ctx.user.id)),

  save: authenticatedProcedure
    .input(ZUnitChoiceSaveRequestSchema)
    .output(ZUnitChoiceSaveResponseSchema)
    .mutation(
      async ({ ctx, input }) => await saveUnitChoice({ userId: ctx.user.id, input, requestMetadata: ctx.metadata }),
    ),

  // O aviso de setor sem time que a tela mostrou, para o TI: uma vez por unidade e setor por dia, com teto e limite de
  // chamadas.
  recordAttempt: authenticatedProcedure
    .input(ZUnitChoiceRecordAttemptRequestSchema)
    .output(ZUnitChoiceRecordAttemptResponseSchema)
    .mutation(
      async ({ ctx, input }) =>
        await recordUnitChoiceAttempt({
          userId: ctx.user.id,
          setor: input.setor,
          primaryOrganisationId: input.primaryOrganisationId,
          organisationIds: input.organisationIds,
          requestMetadata: ctx.metadata.requestMetadata,
        }),
    ),
});
