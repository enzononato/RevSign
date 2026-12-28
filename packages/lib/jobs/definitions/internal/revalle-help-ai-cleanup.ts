import { z } from 'zod';

import type { JobDefinition } from '../../client/_internal/job';

// REVALLE (v.67): faxina do OAuth da Ajuda. Apaga códigos e tokens vencidos e marca como vencida a ligação sem token que
// valha. A linha da ligação fica (é o registro de quem conectou e desconectou).
const REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_ID = 'internal.revalle-help-ai-cleanup';

const REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_SCHEMA = z.object({});

export type TRevalleHelpAiCleanupJobDefinition = z.infer<typeof REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_SCHEMA>;

export const REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION = {
  id: REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_ID,
  name: 'Revalle Help AI Cleanup',
  version: '1.0.0',
  trigger: {
    name: REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_ID,
    schema: REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_SCHEMA,
    cron: '40 3 * * *', // Every day at 03:40.
  },
  handler: async ({ payload, io }) => {
    const handler = await import('./revalle-help-ai-cleanup.handler');

    await handler.run({ payload, io });
  },
} as const satisfies JobDefinition<
  typeof REVALLE_HELP_AI_CLEANUP_JOB_DEFINITION_ID,
  TRevalleHelpAiCleanupJobDefinition
>;
