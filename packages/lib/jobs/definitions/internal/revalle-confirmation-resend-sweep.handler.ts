import { sweepConfirmationResendQueue } from '../../../server-only/revalle/signup/unconfirmed-accounts';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleConfirmationResendSweepJobDefinition } from './revalle-confirmation-resend-sweep';

// REVALLE (v.56): só contagens no log (nada de e-mail).
export const run = async ({ io }: { payload: TRevalleConfirmationResendSweepJobDefinition; io: JobRunIO }) => {
  const result = await sweepConfirmationResendQueue();

  if (result.retried > 0 || result.sent > 0 || result.skipped > 0) {
    io.logger.info(
      `Confirmação de conta: ${result.retried} nova(s) tentativa(s), ${result.sent} reenvio(s), ${result.skipped} fora da fila sem envio, ${result.remaining} na fila`,
    );
  }
};
