import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.71): a cada minuto, confere se o e-mail voltou (tentativas espaçadas), manda o resumo da queda aos
// administradores e solta, aos poucos, os convites e avisos de conclusão que ficaram na fila.
const REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_ID = 'internal.revalle-email-health-sweep';

const REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleEmailHealthSweepJobDefinition = z.infer<typeof REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_SCHEMA>;

export const REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION = {
  id: REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_ID,
  name: 'Revalle Email Health Sweep',
  version: '1.0.0',
  trigger: {
    name: REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_ID,
    schema: REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_SCHEMA,
    cron: '* * * * *', // Every minute.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-email-health-sweep.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_EMAIL_HEALTH_SWEEP_JOB_DEFINITION_ID,
  TRevalleEmailHealthSweepJobDefinition
>;
