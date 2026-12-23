import { prisma } from '@documenso/prisma';
import { DocumentStatus, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';

import { getReminderBatchSize } from '../../../server-only/revalle/smtp-budget'; // REVALLE:
import { jobs } from '../../client';
import type { JobRunIO } from '../../client/_internal/job';
import type { TSendSigningRemindersSweepJobDefinition } from './send-signing-reminders-sweep';

export const run = async ({ io }: { payload: TSendSigningRemindersSweepJobDefinition; io: JobRunIO }) => {
  const now = new Date();

  // REVALLE (v.56): os lembretes são envio em massa. Em 22/12 a varredura disparou centenas de uma vez e o servidor de
  // e-mail cortou o RevSign por 2 horas. Agora vão poucos por minuto (NEXT_PRIVATE_REVALLE_REMINDERS_PER_MINUTE, padrão
  // 2, 120 por hora) e, com NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR, só com o que sobra do limite; o resto fica para os
  // próximos minutos.
  const revalleBatchSize = await getReminderBatchSize(now);

  if (revalleBatchSize === 0) {
    return;
  }

  const recipients = await prisma.recipient.findMany({
    where: {
      nextReminderAt: { lte: now },
      signingStatus: SigningStatus.NOT_SIGNED,
      sendStatus: SendStatus.SENT,
      role: { not: RecipientRole.CC },
      // Skip recipients whose signing deadline has passed. `expiresAt`
      // is the source of truth — the expiration sweep asynchronously
      // sets `expirationNotifiedAt`, so filtering on `expiresAt` also
      // covers the window before the expiration sweep runs.
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      envelope: {
        status: DocumentStatus.PENDING,
        deletedAt: null,
      },
    },
    select: { id: true },
    orderBy: [{ nextReminderAt: 'asc' }, { id: 'asc' }], // REVALLE: os mais atrasados primeiro
    take: revalleBatchSize, // REVALLE: era 1000
  });

  if (recipients.length === 0) {
    io.logger.info('No recipients need signing reminders');
    return;
  }

  io.logger.info(`Found ${recipients.length} recipients needing signing reminders`);

  await Promise.allSettled(
    recipients.map(async (recipient) => {
      await jobs.triggerJob({
        name: 'internal.process-signing-reminder',
        payload: {
          recipientId: recipient.id,
        },
      });
    }),
  );
};
