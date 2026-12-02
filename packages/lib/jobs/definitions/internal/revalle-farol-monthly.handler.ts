import { writeMonthlyFarolSnapshots } from '../../../server-only/revalle/farol/snapshot';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleFarolMonthlyJobDefinition } from './revalle-farol-monthly';

// REVALLE (v.30): farol mensal. Só contagens no log. Com falha em alguma unidade, o job falha para ser tentado de novo
// (os retratos já gravados ficam como estão).
export const run = async ({ io }: { payload: TRevalleFarolMonthlyJobDefinition; io: JobRunIO }) => {
  const { month, written, skipped, failed } = await writeMonthlyFarolSnapshots();

  io.logger.info(
    `Farol mensal ${month}: ${written} retrato(s) gravado(s), ${skipped} já existia(m), ${failed} falha(s)`,
  );

  if (failed > 0) {
    throw new Error(`Farol mensal ${month}: ${failed} retrato(s) não gravado(s)`);
  }
};
