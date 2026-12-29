import { sendOutageSummaries } from '../../../server-only/revalle/email-health/outage-summary';
import { releaseHeldEmails } from '../../../server-only/revalle/email-health/release-held-emails';
import { isEmailDown, probeEmailWhenDue } from '../../../server-only/revalle/email-health/state';
import { revalleErrorCode } from '../../../server-only/revalle/error-code';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleEmailHealthSweepJobDefinition } from './revalle-email-health-sweep';

// REVALLE (v.71): só contagens no log. Um passo que falha não derruba os outros, e o job não repete na hora.
export const run = async ({ io }: { payload: TRevalleEmailHealthSweepJobDefinition; io: JobRunIO }) => {
  await probeEmailWhenDue().catch((error) =>
    io.logger.error(`E-mail: a conferência falhou (${revalleErrorCode(error)})`),
  );

  if (!(await isEmailDown())) {
    await sendOutageSummaries().catch((error) =>
      io.logger.error(`E-mail: o resumo da queda falhou (${revalleErrorCode(error)})`),
    );
  }

  try {
    const result = await releaseHeldEmails();

    if (result.sent > 0 || result.dropped > 0 || result.manual > 0) {
      io.logger.info(
        `E-mail, fila da volta: ${result.sent} enviado(s), ${result.dropped} fora sem envio, ${result.manual} só à mão, ${result.waiting} esperando`,
      );
    }
  } catch (error) {
    io.logger.error(`E-mail, fila da volta: a varredura falhou (${revalleErrorCode(error)})`);
  }
};
