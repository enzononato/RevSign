import { previewOrganizeByHr, runOrganizeByHr } from '@documenso/lib/server-only/revalle/units/organize-by-hr';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import { ZOrganizeByHrPreviewResponseSchema, ZOrganizeByHrRunResponseSchema } from './organize-by-hr.types';

/**
 * REVALLE (v.27, Task 4): `revalle.people.organizeByHr.{preview,run}`. Substitui `revalle.units.legacyInvoices` da
 * v.26. Só o admin do sistema: sem sessão 401, logado sem ADMIN 403. Nada de nome, e-mail ou CPF nos logs.
 */
export const organizeByHrRouter = router({
  preview: financeAdminProcedure
    .output(ZOrganizeByHrPreviewResponseSchema)
    .query(async () => await previewOrganizeByHr()),

  run: financeAdminProcedure
    .output(ZOrganizeByHrRunResponseSchema)
    .mutation(async ({ ctx }) => await runOrganizeByHr({ actorId: ctx.user.id, requestMetadata: ctx.metadata })),
});
