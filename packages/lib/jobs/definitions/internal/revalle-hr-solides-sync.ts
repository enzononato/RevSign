import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.55): a cópia local do cadastro do Sólides é atualizada a cada hora (no minuto 17). Sem o token do Sólides
// (NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN), não faz nada.
const REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_ID = 'internal.revalle-hr-solides-sync';

const REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleHrSolidesSyncJobDefinition = z.infer<typeof REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_SCHEMA>;

export const REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION = {
  id: REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_ID,
  name: 'Revalle HR Solides Sync',
  version: '1.0.0',
  trigger: {
    name: REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_ID,
    schema: REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_SCHEMA,
    cron: '17 * * * *', // Every hour at minute 17.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-hr-solides-sync.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_HR_SOLIDES_SYNC_JOB_DEFINITION_ID,
  TRevalleHrSolidesSyncJobDefinition
>;
