import { prisma } from '@documenso/prisma';
import { Role } from '@prisma/client';

import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { formatRevalleDateTime } from '../../../revalle/date-format';
import { classifyEmailFailure } from '../../../revalle/email-health';
import { logger } from '../../../utils/logger';
import { revalleErrorCode } from '../error-code';
import { sendFormMail } from '../forms/email-code';
import { countWaitingEmails } from './held-emails';

/** REVALLE (v.71): o resumo da queda, para os administradores do sistema, quando o e-mail volta. Uma vez por queda. */
export const sendOutageSummaries = async (now = new Date()) => {
  const outage = await prisma.revalleSmtpOutage.findFirst({
    where: { summaryClaimedAt: null },
    orderBy: { endedAt: 'asc' },
  });

  if (!outage) {
    return;
  }

  const { count } = await prisma.revalleSmtpOutage.updateMany({
    where: { id: outage.id, summaryClaimedAt: null },
    data: { summaryClaimedAt: now },
  });

  if (count === 0) {
    return;
  }

  const [admins, { waitingInvites, waitingCopies }] = await Promise.all([
    prisma.user.findMany({
      where: { roles: { has: Role.ADMIN }, disabled: false, emailVerified: { not: null } },
      select: { email: true },
    }),
    countWaitingEmails(),
  ]);

  const queued = waitingInvites + waitingCopies;
  let sent = 0;

  for (const { email } of admins) {
    try {
      await sendFormMail({
        to: email,
        subject: 'O envio de e-mails do RevSign voltou',
        heading: 'O envio de e-mails do RevSign voltou',
        paragraphs: [
          `Ficou fora do ar de ${formatRevalleDateTime(outage.startedAt)} a ${formatRevalleDateTime(outage.endedAt)}.`,
          outage.kind === 'AUTH'
            ? 'Motivo: o servidor de e-mail recusou o usuário ou a senha.'
            : 'Motivo: o RevSign não conseguia falar com o servidor de e-mail.',
          `Envios que não saíram nesse período: ${outage.failedSends}.`,
          queued > 0
            ? `Na fila agora: ${waitingInvites} convite(s) e ${waitingCopies} aviso(s) de conclusão. Eles saem sozinhos, aos poucos.`
            : 'Não há convites nem avisos de conclusão na fila.',
          'Os outros e-mails desse período não saem de novo. Quem pediu um código precisa pedir outro.',
          `Situação do e-mail: ${NEXT_PUBLIC_WEBAPP_URL()}/admin/pessoas`,
        ],
      });
      sent += 1;
    } catch (error) {
      logger.warn({ msg: '[RevSign] resumo da queda do e-mail não saiu', code: revalleErrorCode(error) });

      // Caiu de novo antes do primeiro: a próxima volta manda.
      if (sent === 0 && classifyEmailFailure(error).neverDelivered) {
        await prisma.revalleSmtpOutage.update({ where: { id: outage.id }, data: { summaryClaimedAt: null } });

        return;
      }
    }
  }

  await prisma.revalleSmtpOutage.update({ where: { id: outage.id }, data: { summarySentAt: new Date() } });
};
