import {
  countConfirmationResendQueue,
  enqueueConfirmationResendAll,
  getConfirmationCampaign,
  listUnconfirmedAccounts,
  resendConfirmationNow,
} from '@documenso/lib/server-only/revalle/signup/unconfirmed-accounts';
import { getSmtpPerHour, getSmtpStatus } from '@documenso/lib/server-only/revalle/smtp-budget';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZUnconfirmedListResponseSchema,
  ZUnconfirmedResendAllResponseSchema,
  ZUnconfirmedResendRequestSchema,
  ZUnconfirmedResendResponseSchema,
} from './unconfirmed.types';

/**
 * REVALLE (v.56): `revalle.people.unconfirmed.{list,resend,resendAll}`. Só o admin do sistema (sem sessão 401, sem ADMIN
 * 403). O "Reenviar" manda agora; o "Reenviar para todos" põe as contas na fila que o job de cada minuto esvazia.
 */
export const unconfirmedRouter = router({
  list: financeAdminProcedure.output(ZUnconfirmedListResponseSchema).query(async () => {
    const [{ accounts, total }, { queued, retrying }, smtp, campaign] = await Promise.all([
      listUnconfirmedAccounts(),
      countConfirmationResendQueue(),
      getSmtpStatus(),
      getConfirmationCampaign(),
    ]);

    return { accounts, total, queueSize: queued, retrying, smtpPerHour: getSmtpPerHour(), smtp, campaign };
  }),

  resend: financeAdminProcedure
    .input(ZUnconfirmedResendRequestSchema)
    .output(ZUnconfirmedResendResponseSchema)
    .mutation(async ({ input, ctx }) => {
      const result = await resendConfirmationNow(input.userId);

      ctx.logger.info({ msg: '[RevSign] confirmação reenviada pelo admin', userId: input.userId, result });

      return { result };
    }),

  resendAll: financeAdminProcedure.output(ZUnconfirmedResendAllResponseSchema).mutation(async ({ ctx }) => {
    const result = await enqueueConfirmationResendAll();

    ctx.logger.info({ msg: '[RevSign] confirmação: reenviar para todos', queued: result.queued, total: result.total });

    return result;
  }),
});
