import { prisma } from '@documenso/prisma';
import { RevalleContentAccessKind, SigningStatus } from '@prisma/client';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { canViewAllContent } from '../../../revalle/content-access/rules';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { hasRevalleEmailChanged } from '../email-change';
import { recordContentEvent } from './log';
import { contentAccountSelect, contentStandingOf, isContentControlled } from './permission';

const ADMIN_RECIPIENT_MESSAGE =
  'Este e-mail é de um administrador que não vê o conteúdo de todos os documentos. Peça a quem enviou o documento para trocar.';

/**
 * REVALLE (v.33): em Admin → Documentos o admin troca o e-mail de um destinatário que ainda não assinou. Quem recebe passa
 * a abrir o documento, então: nunca para o e-mail de um admin sem a permissão (nem o próprio), e toda troca fica
 * registrada, antes de valer. Sem a variável, nada muda.
 */
export const assertAndRecordRecipientEmailChange = async ({
  recipientId,
  nextEmail,
  actorId,
  requestMetadata,
}: {
  recipientId: number;
  nextEmail: string | undefined;
  actorId: number;
  requestMetadata: RequestMetadata | undefined;
}): Promise<void> => {
  if (!nextEmail || !isContentControlled()) {
    return;
  }

  const recipient = await prisma.recipient.findUnique({
    where: { id: recipientId },
    select: { email: true, envelopeId: true, signingStatus: true },
  });

  // Quem já assinou não muda (o `updateRecipient` recusa logo depois): nada a registrar.
  if (
    !recipient ||
    recipient.signingStatus === SigningStatus.SIGNED ||
    !hasRevalleEmailChanged(recipient.email, nextEmail)
  ) {
    return;
  }

  const account = await prisma.user.findFirst({
    where: { email: insensitiveEquals(nextEmail.trim()) },
    select: contentAccountSelect,
  });

  if (account && contentStandingOf(account) !== 'NONE' && !canViewAllContent(contentStandingOf(account))) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: ADMIN_RECIPIENT_MESSAGE,
      userMessage: ADMIN_RECIPIENT_MESSAGE,
      statusCode: 403,
    });
  }

  await recordContentEvent({
    kind: RevalleContentAccessKind.RECIPIENT_EMAIL_CHANGED,
    actorId,
    envelopeId: recipient.envelopeId,
    detail: `${recipient.email} → ${nextEmail}`,
    requestMetadata,
  });
};
