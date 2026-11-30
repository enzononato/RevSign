import { getUnitChoiceForm } from '@documenso/lib/server-only/revalle/unit-choice/form';
import { saveUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/save';

import { authenticatedProcedure, router } from '../../trpc';
import { ZUnitChoiceGetResponseSchema, ZUnitChoiceSaveRequestSchema, ZUnitChoiceSaveResponseSchema } from './schema';

/**
 * REVALLE (v.27, Task 3): `revalle.unitChoice.{get,save}`, a tela "Suas unidades" da própria pessoa (sem sessão 401).
 * Conta de fora da empresa: `get` vem vazio e `save` dá 403. Depois de confirmada, `save` dá 403 `UNIT_CHOICE_LOCKED`.
 * Nada de nome, e-mail ou CPF nos logs.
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
});
