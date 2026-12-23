import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.56): fila do e-mail de confirmação de conta. A cada minuto: as novas tentativas depois de falha do servidor
// de e-mail e o "Reenviar para todos" (Admin → Pessoas), 1 por minuto ou até 5 dentro do que sobra de
// NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR.
const REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_ID = 'internal.revalle-confirmation-resend-sweep';

const REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleConfirmationResendSweepJobDefinition = z.infer<
  typeof REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_SCHEMA
>;

export const REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION = {
  id: REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_ID,
  name: 'Revalle Confirmation Resend Sweep',
  version: '1.0.0',
  trigger: {
    name: REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_ID,
    schema: REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_SCHEMA,
    cron: '* * * * *', // Every minute.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-confirmation-resend-sweep.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_CONFIRMATION_RESEND_SWEEP_JOB_DEFINITION_ID,
  TRevalleConfirmationResendSweepJobDefinition
>;
