import { sweepCollaboratorSendQueue } from '../../../server-only/revalle/collaborator-contract/sweep';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleCollaboratorSendSweepJobDefinition } from './revalle-collaborator-send-sweep';

// REVALLE (v.21): contrato para colaboradores. Envia o próximo lote da fila (só contagens no log).
export const run = async ({ io }: { payload: TRevalleCollaboratorSendSweepJobDefinition; io: JobRunIO }) => {
  const { sent, retried, failed, emailResent, emailResendFailed } = await sweepCollaboratorSendQueue();

  if (sent + retried + failed + emailResent + emailResendFailed > 0) {
    // v.47: também os convites cujo e-mail não tinha saído (saíram agora / falharam de novo).
    io.logger.info(
      `Collaborator contract send sweep: ${sent} enviado(s), ${retried} de novo na fila, ${failed} falha(s), ` +
        `${emailResent} e-mail(s) que não tinham saído enviado(s), ${emailResendFailed} e-mail(s) recusado(s) de novo`,
    );
  }
};
