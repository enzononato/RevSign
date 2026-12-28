import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import type { TRecipientAccessAuthTypes } from '@documenso/lib/types/document-auth';
import { type TRecipientActionAuthTypes, ZRecipientAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import type { ApiRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import { createDocumentAuditLogData, diffRecipientChanges } from '@documenso/lib/utils/document-audit-logs';
import { createRecipientAuthOptions } from '@documenso/lib/utils/document-auth';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { keepPersistedName, nameFromAccount } from '../../revalle/recipient-name'; // REVALLE:
import { extractLegacyIds, nanoid } from '../../universal/id'; // REVALLE: nanoid
import type { EnvelopeIdOptions } from '../../utils/envelope';
import { mapFieldToLegacyField } from '../../utils/fields';
import { canRecipientBeModified } from '../../utils/recipients';
import { assertEnvelopeMutable } from '../envelope/assert-envelope-mutable';
import { getEnvelopeWhereInput } from '../envelope/get-envelope-by-id';
import { assertRecipientEmailsAllowed } from '../revalle/assert-recipient-domains'; // REVALLE:
import { assertCanChangeDocument } from '../revalle/document-permission/guard'; // REVALLE: v.70
import { hasRevalleEmailChanged } from '../revalle/email-change'; // REVALLE:
import { assertSentInvoiceRecipientEmails } from '../revalle/invoice/external-recipients'; // REVALLE:
import { findAccountNamesFor, findHrConfirmedRecipientIds } from '../revalle/recipients/fill-recipient-names'; // REVALLE:
import { assertCompatibleRecipientGrouping } from '../signature-level/assert-compatible-recipient-grouping';
import { assertCompatibleRecipientRole } from '../signature-level/assert-compatible-recipient-role';

export interface UpdateEnvelopeRecipientsOptions {
  userId: number;
  teamId: number;
  id: EnvelopeIdOptions;
  recipients: {
    id: number;
    email?: string;
    name?: string;
    role?: RecipientRole;
    signingOrder?: number | null;
    accessAuth?: TRecipientAccessAuthTypes[];
    actionAuth?: TRecipientActionAuthTypes[];
  }[];
  requestMetadata: ApiRequestMetadata;
}

export const updateEnvelopeRecipients = async ({
  userId,
  teamId,
  id,
  recipients,
  requestMetadata,
}: UpdateEnvelopeRecipientsOptions) => {
  await assertCanChangeDocument({ id, userId, teamId }); // REVALLE: v.70

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id,
    type: null,
    userId,
    teamId,
  });

  const envelope = await prisma.envelope.findFirst({
    where: envelopeWhereInput,
    include: {
      fields: true,
      recipients: true,
      team: {
        select: {
          organisation: {
            select: {
              organisationClaim: true,
            },
          },
        },
      },
    },
  });

  if (!envelope) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Envelope not found',
    });
  }

  assertEnvelopeMutable(envelope);

  assertRecipientEmailsAllowed(
    recipients.map((r) => r.email),
    { allowTemplatePlaceholders: envelope.type === EnvelopeType.TEMPLATE },
  ); // REVALLE:
  await assertSentInvoiceRecipientEmails(
    envelope.id,
    recipients.map((r) => r.email),
  ); // REVALLE: NF enviada, só e-mail da empresa

  if (envelope.completedAt) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Envelope already complete',
    });
  }

  const recipientsHaveActionAuth = recipients.some(
    (recipient) => recipient.actionAuth && recipient.actionAuth.length > 0,
  );

  // Check if user has permission to set the global action auth.
  if (recipientsHaveActionAuth && !envelope.team.organisation.organisationClaim.flags.cfr21) {
    throw new AppError(AppErrorCode.UNAUTHORIZED, {
      message: 'You do not have permission to set the action auth',
    });
  }

  for (const recipient of recipients) {
    if (recipient.role === undefined) {
      continue;
    }

    assertCompatibleRecipientRole({
      signatureLevel: envelope.signatureLevel,
      role: recipient.role,
    });
  }

  const orderUpdates = recipients.flatMap((update) => {
    const existingRecipient = envelope.recipients.find((recipient) => recipient.id === update.id);

    if (!existingRecipient || update.signingOrder === undefined) {
      return [];
    }

    return [{ ...existingRecipient, ...update }];
  });

  const orderUpdateIds = new Set(orderUpdates.map((recipient) => recipient.id));

  assertCompatibleRecipientGrouping({
    signatureLevel: envelope.signatureLevel,
    recipients: orderUpdates,
    existingRecipients: envelope.recipients.filter((recipient) => !orderUpdateIds.has(recipient.id)),
  });

  const revalleHrConfirmed = await findHrConfirmedRecipientIds(envelope.recipients); // REVALLE:

  const recipientsToUpdate = recipients.map((recipient) => {
    const originalRecipient = envelope.recipients.find((existingRecipient) => existingRecipient.id === recipient.id);

    if (!originalRecipient) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: `Recipient with id ${recipient.id} not found`,
      });
    }

    if (!canRecipientBeModified(originalRecipient, envelope.fields)) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'Cannot modify a recipient who has already interacted with the document',
      });
    }

    return {
      originalRecipient,
      // REVALLE: nome e e-mail resolvidos antes de juntar (a API v1 manda `name: undefined`, que apagaria o nome). Nome
      // vazio para o mesmo e-mail não apaga o gravado; com o portão já passado, o nome do RH fica.
      updateData: {
        ...recipient,
        email: recipient.email ?? originalRecipient.email,
        name: keepPersistedName(
          { name: recipient.name ?? originalRecipient.name, email: recipient.email ?? originalRecipient.email },
          originalRecipient,
          { hrConfirmed: revalleHrConfirmed.has(originalRecipient.id) },
        ),
      },
    };
  });

  // REVALLE: destinatário que fica sem nome e cujo e-mail tem conta recebe o nome da conta (nome existente nunca muda).
  const revalleAccountNames = await findAccountNamesFor(
    recipientsToUpdate.map(({ originalRecipient, updateData }) => ({ ...originalRecipient, ...updateData })),
  );

  const updatedRecipients = await prisma.$transaction(async (tx) => {
    await assertEnvelopeMutable(envelope, tx, { userId }); // REVALLE: quem altera (contrato para colaboradores)

    return await Promise.all(
      recipientsToUpdate.map(async ({ originalRecipient, updateData }) => {
        let authOptions = ZRecipientAuthOptionsSchema.parse(originalRecipient.authOptions);

        if (updateData.actionAuth !== undefined || updateData.accessAuth !== undefined) {
          authOptions = createRecipientAuthOptions({
            accessAuth: updateData.accessAuth || authOptions.accessAuth,
            actionAuth: updateData.actionAuth || authOptions.actionAuth,
          });
        }

        const mergedRecipient = {
          ...originalRecipient,
          ...updateData,
        };

        const updatedRecipient = await tx.recipient.update({
          where: {
            id: originalRecipient.id,
            envelopeId: envelope.id,
          },
          data: {
            name: nameFromAccount(mergedRecipient.name, mergedRecipient.email, revalleAccountNames), // REVALLE:
            email: mergedRecipient.email,
            // REVALLE: e-mail trocado ganha link novo; o link antigo (já enviado ao e-mail anterior) deixa de abrir.
            ...(hasRevalleEmailChanged(originalRecipient.email, mergedRecipient.email) ? { token: nanoid() } : {}),
            role: mergedRecipient.role,
            signingOrder: mergedRecipient.signingOrder,
            envelopeId: envelope.id,
            sendStatus: mergedRecipient.role === RecipientRole.CC ? SendStatus.SENT : SendStatus.NOT_SENT,
            signingStatus: mergedRecipient.role === RecipientRole.CC ? SigningStatus.SIGNED : SigningStatus.NOT_SIGNED,
            authOptions,
          },
          include: {
            fields: true,
          },
        });

        // Clear all fields if the recipient role is changed to a type that cannot have fields.
        if (
          originalRecipient.role !== updatedRecipient.role &&
          (updatedRecipient.role === RecipientRole.CC || updatedRecipient.role === RecipientRole.VIEWER)
        ) {
          await tx.field.deleteMany({
            where: {
              recipientId: updatedRecipient.id,
            },
          });
        }

        // Handle recipient updated audit log.
        if (envelope.type === EnvelopeType.DOCUMENT) {
          const changes = diffRecipientChanges(originalRecipient, updatedRecipient);

          if (changes.length > 0) {
            await tx.documentAuditLog.create({
              data: createDocumentAuditLogData({
                type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
                envelopeId: envelope.id,
                metadata: requestMetadata,
                data: {
                  recipientEmail: updatedRecipient.email,
                  recipientName: updatedRecipient.name,
                  recipientId: updatedRecipient.id,
                  recipientRole: updatedRecipient.role,
                  changes,
                },
              }),
            });
          }
        }

        return updatedRecipient;
      }),
    );
  });

  return {
    recipients: updatedRecipients.map((recipient) => ({
      ...recipient,
      ...extractLegacyIds(envelope),
      fields: recipient.fields.map((field) => mapFieldToLegacyField(field, envelope)),
    })),
  };
};
