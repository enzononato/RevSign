import {
  recordCampaignOutcome,
  scheduleConfirmationRetry,
} from '../../../server-only/revalle/signup/unconfirmed-accounts'; // REVALLE:
import {
  CONFIRMATION_EMAIL_SEND_FAILED,
  sendConfirmationToken,
} from '../../../server-only/user/send-confirmation-token';
import type { TSendConfirmationEmailJobDefinition } from './send-confirmation-email';

export const run = async ({ payload }: { payload: TSendConfirmationEmailJobDefinition }) => {
  try {
    await sendConfirmationToken({
      email: payload.email,
      force: payload.force,
    });

    if (payload.revalleCampaign) {
      await recordCampaignOutcome('sent');
    }
  } catch (error) {
    // REVALLE (v.56): o servidor de e-mail não aceitou. Em vez das 3 tentativas seguidas do job (gastas em minutos numa
    // queda do servidor, como em 22/12), a conta entra na fila de novas tentativas, com espera crescente por quase 5
    // horas (`sweepConfirmationResendQueue`). O job termina aqui.
    if (error instanceof Error && error.message === CONFIRMATION_EMAIL_SEND_FAILED) {
      await scheduleConfirmationRetry(payload.email);

      if (payload.revalleCampaign) {
        await recordCampaignOutcome('failed');
      }

      return;
    }

    throw error;
  }
};
