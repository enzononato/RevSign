import DocumentInviteEmailTemplate from '@documenso/email/templates/document-invite';
import { isRecipientEmailValidForSending } from '@documenso/lib/utils/recipients';
import { prisma } from '@documenso/prisma';
import { msg } from '@lingui/core/macro';
import {
  DocumentSource,
  DocumentStatus,
  EnvelopeType,
  OrganisationType,
  RecipientRole,
  SendStatus,
} from '@prisma/client';
import { createElement } from 'react';

import { getI18nInstance } from '../../../client-only/providers/i18n-server';
import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { RECIPIENT_ROLE_TO_EMAIL_TYPE, RECIPIENT_ROLES_DESCRIPTION } from '../../../constants/recipient-roles';
import { revalleInviteReplyTo, revalleInviteSubject } from '../../../revalle/invite-email'; // REVALLE:
import { greetingName } from '../../../revalle/recipient-name'; // REVALLE:
import { buildEnvelopeEmailHeaders } from '../../../server-only/email/build-envelope-email-headers';
import { getEmailContext } from '../../../server-only/email/get-email-context';
import { assertOrganisationRatesAndLimits } from '../../../server-only/rate-limit/assert-organisation-rates-and-limits';
import { updateRecipientNextReminder } from '../../../server-only/recipient/update-recipient-next-reminder';
import { findCollaboratorContractEmailSender } from '../../../server-only/revalle/collaborator-contract/sender'; // REVALLE:
import { holdFailedInvite, sendInviteOnce } from '../../../server-only/revalle/email-health/held-emails'; // REVALLE: v.71
import { recordSendReceipt } from '../../../server-only/revalle/receipts/record-send-receipt'; // REVALLE:
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { extractDerivedDocumentEmailSettings } from '../../../types/document-email';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { unsafeBuildEnvelopeIdQuery } from '../../../utils/envelope';
import { renderCustomEmailTemplate } from '../../../utils/render-custom-email-template';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';
import { shouldShowNewAccountWarning } from '../../../utils/sender-trust';
import type { JobRunIO } from '../../client/_internal/job';
import type { TSendSigningEmailJobDefinition } from './send-signing-email';

export const run = async ({
  payload,
  io,
  revalleFromQueue = false,
}: {
  payload: TSendSigningEmailJobDefinition;
  io: JobRunIO;
  /** REVALLE: (v.71) a fila da volta do e-mail chama direto: a falha volta para ela, que decide. */
  revalleFromQueue?: boolean;
}) => {
  const { userId, documentId, recipientId, requestMetadata } = payload;

  const [user, envelope, recipient] = await Promise.all([
    prisma.user.findFirstOrThrow({
      where: {
        id: userId,
      },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
      },
    }),
    prisma.envelope.findFirstOrThrow({
      where: {
        ...unsafeBuildEnvelopeIdQuery(
          {
            type: 'documentId',
            id: documentId,
          },
          EnvelopeType.DOCUMENT,
        ),
        status: DocumentStatus.PENDING,
      },
      include: {
        documentMeta: true,
        user: {
          select: {
            disabled: true,
          },
        },
        team: {
          select: {
            teamEmail: true,
            name: true,
          },
        },
      },
    }),
    prisma.recipient.findFirstOrThrow({
      where: {
        id: recipientId,
      },
    }),
  ]);

  const { documentMeta, team } = envelope;

  if (recipient.role === RecipientRole.CC) {
    return;
  }

  const isRecipientSigningRequestEmailEnabled = extractDerivedDocumentEmailSettings(
    envelope.documentMeta,
  ).recipientSigningRequest;

  if (!isRecipientSigningRequestEmailEnabled) {
    return;
  }

  const {
    branding,
    emailLanguage,
    settings,
    organisationType,
    senderEmail,
    replyToEmail,
    organisationId,
    claims,
    emailsDisabled,
    emailTransport,
  } = await getEmailContext({
    emailType: 'RECIPIENT',
    source: {
      type: 'team',
      teamId: envelope.teamId,
    },
    meta: envelope.documentMeta,
  });

  // Don't send signing invitations if the organisation has email sending disabled or the owner is disabled (e.g. banned).
  if (envelope.user.disabled || emailsDisabled) {
    return;
  }

  const customEmail = envelope?.documentMeta;
  const isDirectTemplate = envelope.source === DocumentSource.TEMPLATE_DIRECT_LINK;

  const recipientEmailType = RECIPIENT_ROLE_TO_EMAIL_TYPE[recipient.role];

  const { email, name } = recipient;
  const selfSigner = email === user.email;

  const i18n = await getI18nInstance(emailLanguage);

  const recipientActionVerb = i18n._(RECIPIENT_ROLES_DESCRIPTION[recipient.role].actionVerb).toLowerCase();

  let emailMessage = customEmail?.message || '';
  let emailSubject = i18n._(msg`Please ${recipientActionVerb} this document`);

  if (selfSigner) {
    emailMessage = i18n._(
      msg`You have initiated the document ${`"${envelope.title}"`} that requires you to ${recipientActionVerb} it.`,
    );
    emailSubject = i18n._(msg`Please ${recipientActionVerb} your document`);
  }

  if (isDirectTemplate) {
    emailMessage = i18n._(
      msg`A document was created by your direct template that requires you to ${recipientActionVerb} it.`,
    );
    emailSubject = i18n._(msg`Please ${recipientActionVerb} this document created by your direct template`);
  }

  if (organisationType === OrganisationType.ORGANISATION) {
    emailSubject = i18n._(msg`${team.name} invited you to ${recipientActionVerb} a document`);
    emailMessage = customEmail?.message ?? '';

    if (!emailMessage) {
      const inviterName = user.name || '';

      emailMessage = i18n._(
        settings.includeSenderDetails
          ? msg`${inviterName} on behalf of "${team.name}" has invited you to ${recipientActionVerb} the document "${envelope.title}".`
          : msg`${team.name} has invited you to ${recipientActionVerb} the document "${envelope.title}".`,
      );
    }
  }

  // REVALLE: v.22, contrato para colaboradores: o remetente fixo do contrato no assunto e no corpo, e a resposta vai
  // para o admin que criou o contrato.
  const revalleContractSender = await findCollaboratorContractEmailSender(envelope.id);

  // REVALLE: assunto padrão do convite (envio simplificado): `{quem enviou} enviou "{título}" para você {verbo}`, com o
  // nome do time se quem enviou não tiver nome. O assunto gravado no documento (`documentMeta.subject`) continua valendo.
  emailSubject = i18n._(
    revalleInviteSubject({
      role: recipient.role,
      senderName: revalleContractSender?.senderName ?? user.name, // REVALLE:
      teamName: team.name,
      documentTitle: envelope.title,
    }),
  );

  // REVALLE: e-mail em formato de carta (24/11/2026): a 1ª frase do corpo já diz quem enviou o quê. As frases padrão do
  // upstream (quem assina o próprio documento; organização sem mensagem) repetiriam a mesma coisa logo abaixo.
  if (organisationType === OrganisationType.ORGANISATION ? !customEmail?.message : selfSigner && !isDirectTemplate) {
    emailMessage = '';
  }

  const customEmailTemplate = {
    'signer.name': greetingName(name, email), // REVALLE: sem nome ainda, o e-mail
    'signer.email': email,
    'document.name': envelope.title,
  };

  const assetBaseUrl = NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000';
  const signDocumentLink = `${NEXT_PUBLIC_WEBAPP_URL()}/sign/${recipient.token}`;
  const reportUrl = `${NEXT_PUBLIC_WEBAPP_URL()}/report/${recipient.token}`;

  const showNewAccountWarning =
    !selfSigner &&
    shouldShowNewAccountWarning({
      userCreatedAt: user.createdAt,
      organisationClaim: claims,
    });

  const template = createElement(DocumentInviteEmailTemplate, {
    documentName: envelope.title,
    inviterName: revalleContractSender?.senderName ?? (user.name || undefined), // REVALLE: remetente fixo (v.22)
    revalleHideInviterEmail: revalleContractSender !== null, // REVALLE: só o nome do remetente fixo
    recipientName: name, // REVALLE: "Olá, {nome}," (vazio, só "Olá,")
    inviterEmail:
      organisationType === OrganisationType.ORGANISATION ? team?.teamEmail?.email || user.email : user.email,
    assetBaseUrl,
    signDocumentLink,
    customBody: renderCustomEmailTemplate(emailMessage, customEmailTemplate),
    role: recipient.role,
    selfSigner,
    organisationType,
    teamName: team?.name,
    teamEmail: team?.teamEmail?.email,
    includeSenderDetails: settings.includeSenderDetails,
    reportUrl,
    // REVALLE: contrato para colaboradores (v.22): o e-mail do admin nunca aparece no convite.
    newAccountWarningSenderEmail: showNewAccountWarning && revalleContractSender === null ? user.email : undefined,
  });

  if (isRecipientEmailValidForSending(recipient)) {
    try {
      await assertOrganisationRatesAndLimits({
        organisationId,
        organisationClaim: claims,
        type: 'email',
        count: 1,
      });
    } catch (_err) {
      io.logger.warn({
        msg: 'Recipient signing email dropped: org rate limit exceeded',
        organisationId,
        recipientId: recipient.id,
        envelopeId: envelope.id,
      });

      // Job is consumed and NOT retried.
      return;
    }

    // REVALLE: (v.71) o erro do envio, que a tarefa do job esconde.
    let revalleSendError: unknown = null;
    let revalleIsLeavingNow = false;

    const revalleSendTask = io.runTask('send-signing-email', async () => {
      const [html, text] = await Promise.all([
        renderEmailWithI18N(template, { lang: emailLanguage, branding }),
        renderEmailWithI18N(template, {
          lang: emailLanguage,
          branding,
          plainText: true,
        }),
      ]);

      const revalleSend = async () =>
        emailTransport
          .sendMail({
            to: {
              name: recipient.name,
              address: recipient.email,
            },
            from: senderEmail,
            // REVALLE: sem resposta configurada, quem enviou; contrato para colaboradores (v.22), quem criou o contrato.
            replyTo: revalleContractSender?.replyTo ?? revalleInviteReplyTo(replyToEmail, user.email),
            subject: renderCustomEmailTemplate(documentMeta?.subject || emailSubject, customEmailTemplate),
            html,
            text,
            headers: buildEnvelopeEmailHeaders({
              userId,
              envelopeId: envelope.id,
              teamId: envelope.teamId,
            }),
          })
          .catch((error: unknown) => {
            revalleSendError = error;

            throw error;
          });

      if (revalleFromQueue) {
        await revalleSend();

        return;
      }

      revalleIsLeavingNow =
        (await sendInviteOnce({ envelopeId: envelope.id, recipientId: recipient.id }, revalleSend)) === 'LEAVING_NOW';
    });

    try {
      await revalleSendTask;
    } catch (error) {
      // REVALLE: (v.71) o RevSign não alcançou o servidor de e-mail: o convite fica na fila (ou, em dúvida, só à mão), a
      // pessoa volta a "não enviado" e o job termina, sem as 3 tentativas seguidas.
      const isHeld =
        !revalleFromQueue &&
        (await holdFailedInvite(revalleSendError, {
          kind: 'INVITE',
          envelopeId: envelope.id,
          recipientId: recipient.id,
          email: recipient.email,
          userId,
          requestMetadata,
        }));

      if (isHeld) {
        return;
      }

      throw error;
    }

    // REVALLE: (v.71) este convite está saindo agora pela fila da volta, que registra o envio.
    if (revalleIsLeavingNow) {
      return;
    }

    // REVALLE: comprovante de envio, só depois que o servidor de e-mail aceitou a mensagem. Tarefa própria: se falhar,
    // o job tenta de novo sem reenviar o e-mail (a tarefa acima fica concluída).
    await io.runTask('revalle-send-receipt', async () => {
      await recordSendReceipt({
        envelopeId: envelope.id,
        recipient: { id: recipient.id, name: recipient.name, email: recipient.email, role: recipient.role },
        kind: 'SEND',
        user,
        requestMetadata,
      });
    });
  }

  const sentAt = new Date();

  await io.runTask('update-recipient', async () => {
    await prisma.recipient.update({
      where: {
        id: recipient.id,
      },
      data: {
        sendStatus: SendStatus.SENT,
        sentAt,
      },
    });
  });

  // Compute the first reminder time based on the envelope's effective settings.
  await updateRecipientNextReminder({
    recipientId: recipient.id,
    envelopeId: envelope.id,
    sentAt,
    lastReminderSentAt: null,
  });

  await prisma.documentAuditLog.create({
    data: createDocumentAuditLogData({
      type: DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT,
      envelopeId: envelope.id,
      user,
      requestMetadata,
      data: {
        emailType: recipientEmailType,
        recipientId: recipient.id,
        recipientName: recipient.name,
        recipientEmail: recipient.email,
        recipientRole: recipient.role,
        isResending: false,
      },
    }),
  });

  return 'SENT' as const; // REVALLE: (v.71) para a fila da volta: o convite saiu mesmo
};
