import { cleanupHelpAi } from '../../../server-only/revalle/help-ai/tokens';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleHelpAiCleanupJobDefinition } from './revalle-help-ai-cleanup';

// REVALLE (v.67): só contagens no log.
export const run = async ({ io }: { payload: TRevalleHelpAiCleanupJobDefinition; io: JobRunIO }) => {
  const { expired, codes, tokens } = await cleanupHelpAi();

  io.logger.info(`Help AI cleanup: ${expired} connections expired, ${codes} codes and ${tokens} tokens removed`);
};
