import {
  getSolidesSyncStatus,
  isSolidesConfigured,
  syncSolides,
} from '@documenso/lib/server-only/revalle/solides/sync';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import { ZHrSyncRunResponseSchema, ZHrSyncStatusResponseSchema } from './hr-sync.types';

/**
 * REVALLE (v.55): `revalle.people.hrSync.{status,run}`. Só o admin do sistema (sem sessão 401, sem ADMIN 403). O
 * "Atualizar agora" começa a sincronização em segundo plano (leva perto de um minuto) e a tela acompanha pelo status.
 */
export const hrSyncRouter = router({
  status: financeAdminProcedure.output(ZHrSyncStatusResponseSchema).query(async () => await getSolidesSyncStatus()),

  run: financeAdminProcedure.output(ZHrSyncRunResponseSchema).mutation(async () => {
    if (!isSolidesConfigured()) {
      return { started: false, reason: 'NOT_CONFIGURED' as const };
    }

    const status = await getSolidesSyncStatus();

    if (status.running) {
      return { started: false, reason: 'RUNNING' as const };
    }

    void syncSolides().catch(() => console.error('[revalle] Sólides: "Atualizar agora" falhou.'));

    return { started: true, reason: 'STARTED' as const };
  }),
});
