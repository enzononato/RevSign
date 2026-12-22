import { syncSolides } from '../../../server-only/revalle/solides/sync';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleHrSolidesSyncJobDefinition } from './revalle-hr-solides-sync';

// REVALLE (v.55): só contagens e o código do erro no log. Uma falha não é relançada: a próxima hora tenta de novo e a
// cópia anterior continua valendo.
export const run = async ({ io }: { payload: TRevalleHrSolidesSyncJobDefinition; io: JobRunIO }) => {
  const result = await syncSolides();

  if (result.status === 'SKIPPED') {
    io.logger.info(`Sólides sync: pulada (${result.reason})`);

    return;
  }

  if (result.status === 'ERROR') {
    io.logger.warn(`Sólides sync: ${result.code}, a cópia anterior continua valendo`);

    return;
  }

  io.logger.info(`Sólides sync: ${result.people} pessoa(s), ${result.active} ativa(s), ${result.skipped} pulada(s)`);
};
