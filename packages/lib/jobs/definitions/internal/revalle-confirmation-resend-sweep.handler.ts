import { sweepFormLinkQueue } from '../../../server-only/revalle/forms/link-notice';
import { sweepConfirmationResendQueue } from '../../../server-only/revalle/signup/unconfirmed-accounts';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleConfirmationResendSweepJobDefinition } from './revalle-confirmation-resend-sweep';

// REVALLE (v.56): só contagens no log (nada de e-mail).
// REVALLE (v.63): na mesma varredura, o "Avisar quem falta" dos formulários (depois da confirmação, com o que sobrou do
// lote do minuto). Uma fila não derruba a outra.
export const run = async ({ io }: { payload: TRevalleConfirmationResendSweepJobDefinition; io: JobRunIO }) => {
  const result = await sweepConfirmationResendQueue();

  if (result.retried > 0 || result.sent > 0 || result.skipped > 0) {
    io.logger.info(
      `Confirmação de conta: ${result.retried} nova(s) tentativa(s), ${result.sent} reenvio(s), ${result.skipped} fora da fila sem envio, ${result.remaining} na fila`,
    );
  }

  try {
    const links = await sweepFormLinkQueue({ alreadyUsed: result.sent });

    if (links.sent > 0 || links.skipped > 0 || links.failed > 0) {
      io.logger.info(
        `Formulários, avisar quem falta: ${links.sent} link(s) enviado(s), ${links.skipped} fora sem envio, ${links.failed} falha(s)`,
      );
    }
  } catch (error) {
    io.logger.error(
      `Formulários, avisar quem falta: a varredura falhou (${error instanceof Error ? error.name : 'unknown'})`,
    );
  }
};
