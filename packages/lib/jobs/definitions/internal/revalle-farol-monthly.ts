import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.30): farol mensal. No dia 1, às 06:00, grava o retrato do mês que fechou (todas as unidades e cada uma). O
// horário segue o TZ do processo: o container precisa de TZ=America/Bahia (sem ele, 06:00 UTC = 03:00 na Bahia, ainda
// dia 1, e o mês gravado é o mesmo). Retrato que já existe não muda.
const REVALLE_FAROL_MONTHLY_JOB_DEFINITION_ID = 'internal.revalle-farol-monthly';

const REVALLE_FAROL_MONTHLY_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleFarolMonthlyJobDefinition = z.infer<typeof REVALLE_FAROL_MONTHLY_JOB_DEFINITION_SCHEMA>;

export const REVALLE_FAROL_MONTHLY_JOB_DEFINITION = {
  id: REVALLE_FAROL_MONTHLY_JOB_DEFINITION_ID,
  name: 'Revalle Farol Monthly',
  version: '1.0.0',
  trigger: {
    name: REVALLE_FAROL_MONTHLY_JOB_DEFINITION_ID,
    schema: REVALLE_FAROL_MONTHLY_JOB_DEFINITION_SCHEMA,
    cron: '0 6 1 * *', // Day 1 of every month at 06:00.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-farol-monthly.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<typeof REVALLE_FAROL_MONTHLY_JOB_DEFINITION_ID, TRevalleFarolMonthlyJobDefinition>;
