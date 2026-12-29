import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { describeEmailDownCounts, emailDownAdvice } from '@documenso/lib/revalle/email-health';
import { countWaitingEmails } from '@documenso/lib/server-only/revalle/email-health/held-emails';
import { readEmailHealth, testEmailNow } from '@documenso/lib/server-only/revalle/email-health/state';
import { z } from 'zod';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';

/** Nulo = no ar. Nunca leva host, usuário nem senha. */
const ZEmailHealthSchema = z
  .object({
    kind: z.enum(['CONNECTION', 'AUTH']),
    since: z.string(),
    counts: z.string(),
    advice: z.string(),
  })
  .nullable();

const describe = async (): Promise<z.infer<typeof ZEmailHealthSchema>> => {
  const { downSince, downKind, failedSends } = await readEmailHealth();

  if (!downSince) {
    return null;
  }

  const kind = downKind ?? 'CONNECTION';

  return {
    kind,
    since: formatRevalleDateTime(downSince),
    counts: describeEmailDownCounts({ failedSends, ...(await countWaitingEmails()) }),
    advice: emailDownAdvice(kind),
  };
};

/** REVALLE (v.71): o aviso "o envio de e-mails está fora do ar", só para o administrador do sistema. */
export const emailHealthRouter = router({
  get: financeAdminProcedure.input(z.void()).output(ZEmailHealthSchema).query(describe),

  test: financeAdminProcedure
    .input(z.void())
    .output(z.object({ result: z.enum(['UP', 'DOWN', 'TOO_SOON']), health: ZEmailHealthSchema }))
    .mutation(async () => {
      const result = await testEmailNow();

      return { result, health: await describe() };
    }),
});
