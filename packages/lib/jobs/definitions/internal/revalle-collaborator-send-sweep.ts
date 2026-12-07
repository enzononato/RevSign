import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.21): contrato para colaboradores. Varredura da fila de envio. v.34: a cada minuto, repartindo
// `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` (padrão 60 = 1 por minuto) pelos 60 minutos, sem rajadas no SMTP. O poller do
// app confere os horários a cada 30 a 35 s, então cada envio sai em um ponto diferente do minuto.
const REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_ID = 'internal.revalle-collaborator-send-sweep';

const REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleCollaboratorSendSweepJobDefinition = z.infer<
  typeof REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_SCHEMA
>;

export const REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION = {
  id: REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_ID,
  name: 'Revalle Collaborator Send Sweep',
  version: '1.0.0',
  trigger: {
    name: REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_ID,
    schema: REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_SCHEMA,
    cron: '* * * * *', // REVALLE (v.34): every minute.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-collaborator-send-sweep.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_COLLABORATOR_SEND_SWEEP_JOB_DEFINITION_ID,
  TRevalleCollaboratorSendSweepJobDefinition
>;
