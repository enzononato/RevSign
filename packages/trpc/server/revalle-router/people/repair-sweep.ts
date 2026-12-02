import { previewSweepRepair, runSweepRepair } from '@documenso/lib/server-only/revalle/units/repair-sweep';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import { ZRepairSweepPreviewResponseSchema, ZRepairSweepRunResponseSchema } from './repair-sweep.types';

/**
 * REVALLE (v.30): `revalle.people.repairSweep.{preview,run}`, "Reparar a mudança de 01/12". Só o admin do sistema: sem
 * sessão 401, logado sem ADMIN 403. A prévia só lê; o reparo roda um por vez, junto com o "Organizar pelo RH".
 */
export const repairSweepRouter = router({
  preview: financeAdminProcedure
    .output(ZRepairSweepPreviewResponseSchema)
    .query(async () => await previewSweepRepair()),

  run: financeAdminProcedure
    .output(ZRepairSweepRunResponseSchema)
    .mutation(async ({ ctx }) => await runSweepRepair({ actorId: ctx.user.id, requestMetadata: ctx.metadata })),
});
