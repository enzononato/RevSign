import { getLegacyLaunchSummary } from '@documenso/lib/server-only/revalle/finance/launch-backfill';
import { ZAdminLegacyLaunchesRequestSchema, ZAdminLegacyLaunchesResponseSchema } from './admin-legacy-launches.types';
import { financeAdminProcedure } from './admin-procedure';

/** v.61, admin: quantas notas estão como "Lançada (antes da v.61)" (a prévia do botão de voltar). */
export const adminLegacyLaunchesRoute = financeAdminProcedure
  .input(ZAdminLegacyLaunchesRequestSchema)
  .output(ZAdminLegacyLaunchesResponseSchema)
  .query(async () => await getLegacyLaunchSummary());
