import type { I18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type { DocumentAuditLog, DocumentMeta, Field, Recipient } from '@prisma/client';
import { RecipientRole } from '@prisma/client';
import { isDeepEqual } from 'remeda';
import { match } from 'ts-pattern';

import { formatInvoiceAccount } from '../revalle/finance/account-change'; // REVALLE:
import { costCenterLabel } from '../revalle/invoice/cost-centers'; // REVALLE:
import { receitaProblemLabel } from '../revalle/invoice/invoice-check'; // REVALLE: v.29
import type {
  TDocumentAuditLog,
  TDocumentAuditLogDocumentMetaDiffSchema,
  TDocumentAuditLogFieldDiffSchema,
  TDocumentAuditLogRecipientDiffSchema,
} from '../types/document-audit-logs';
import {
  DOCUMENT_AUDIT_LOG_TYPE,
  DOCUMENT_META_DIFF_TYPE,
  FIELD_DIFF_TYPE,
  RECIPIENT_DIFF_TYPE,
  ZDocumentAuditLogSchema,
} from '../types/document-audit-logs';
import { ZRecipientAuthOptionsSchema } from '../types/document-auth';
import type { ApiRequestMetadata, RequestMetadata } from '../universal/extract-request-metadata';

type CreateDocumentAuditLogDataOptions<T = TDocumentAuditLog['type']> = {
  envelopeId: string;
  type: T;
  data: Extract<TDocumentAuditLog, { type: T }>['data'];
  user?: { email?: string | null; id?: number | null; name?: string | null } | null;
  requestMetadata?: RequestMetadata;
  metadata?: ApiRequestMetadata;
};

export type CreateDocumentAuditLogDataResponse = Pick<
  DocumentAuditLog,
  'type' | 'ipAddress' | 'userAgent' | 'email' | 'userId' | 'name' | 'envelopeId'
> & {
  data: TDocumentAuditLog['data'];
};

export const createDocumentAuditLogData = <T extends TDocumentAuditLog['type']>({
  envelopeId,
  type,
  data,
  user,
  requestMetadata,
  metadata,
}: CreateDocumentAuditLogDataOptions<T>): CreateDocumentAuditLogDataResponse => {
  let userId: number | null = metadata?.auditUser?.id || null;
  let email: string | null = metadata?.auditUser?.email || null;
  let name: string | null = metadata?.auditUser?.name || null;

  // Prioritize explicit user parameter over metadata audit user.
  if (user) {
    userId = user.id || null;
    email = user.email || null;
    name = user.name || null;
  }

  const ipAddress = metadata?.requestMetadata.ipAddress ?? requestMetadata?.ipAddress ?? null;
  const userAgent = metadata?.requestMetadata.userAgent ?? requestMetadata?.userAgent ?? null;

  return {
    type,
    data,
    envelopeId,
    userId,
    email,
    name,
    userAgent,
    ipAddress,
  };
};

/**
 * Parse a raw document audit log from Prisma, to a typed audit log.
 *
 * @param auditLog raw audit log from Prisma.
 */
export const parseDocumentAuditLogData = (auditLog: DocumentAuditLog): TDocumentAuditLog => {
  const data = ZDocumentAuditLogSchema.safeParse(auditLog);

  // Handle any required migrations here.
  if (!data.success) {
    // Todo: Alert us.
    console.error(data.error);
    throw new Error('Migration required');
  }

  return data.data;
};

type PartialRecipient = Pick<Recipient, 'email' | 'name' | 'role' | 'authOptions'>;

export const diffRecipientChanges = (
  oldRecipient: PartialRecipient,
  newRecipient: PartialRecipient,
): TDocumentAuditLogRecipientDiffSchema[] => {
  const diffs: TDocumentAuditLogRecipientDiffSchema[] = [];

  const oldAuthOptions = ZRecipientAuthOptionsSchema.parse(oldRecipient.authOptions);
  const oldAccessAuth = oldAuthOptions.accessAuth;
  const oldActionAuth = oldAuthOptions.actionAuth;

  const newAuthOptions = ZRecipientAuthOptionsSchema.parse(newRecipient.authOptions);
  const newAccessAuth = newAuthOptions?.accessAuth === undefined ? oldAccessAuth : newAuthOptions.accessAuth;
  const newActionAuth = newAuthOptions?.actionAuth === undefined ? oldActionAuth : newAuthOptions.actionAuth;

  if (!isDeepEqual(oldAccessAuth, newAccessAuth)) {
    diffs.push({
      type: RECIPIENT_DIFF_TYPE.ACCESS_AUTH,
      from: oldAccessAuth ?? '',
      to: newAccessAuth ?? '',
    });
  }

  if (!isDeepEqual(oldActionAuth, newActionAuth)) {
    diffs.push({
      type: RECIPIENT_DIFF_TYPE.ACTION_AUTH,
      from: oldActionAuth ?? '',
      to: newActionAuth ?? '',
    });
  }

  if (oldRecipient.email !== newRecipient.email) {
    diffs.push({
      type: RECIPIENT_DIFF_TYPE.EMAIL,
      from: oldRecipient.email,
      to: newRecipient.email,
    });
  }

  if (oldRecipient.role !== newRecipient.role) {
    diffs.push({
      type: RECIPIENT_DIFF_TYPE.ROLE,
      from: oldRecipient.role,
      to: newRecipient.role,
    });
  }

  if (oldRecipient.name !== newRecipient.name) {
    diffs.push({
      type: RECIPIENT_DIFF_TYPE.NAME,
      from: oldRecipient.name,
      to: newRecipient.name,
    });
  }

  return diffs;
};

export const diffFieldChanges = (oldField: Field, newField: Field): TDocumentAuditLogFieldDiffSchema[] => {
  const diffs: TDocumentAuditLogFieldDiffSchema[] = [];

  if (
    oldField.page !== newField.page ||
    !oldField.positionX.equals(newField.positionX) ||
    !oldField.positionY.equals(newField.positionY)
  ) {
    diffs.push({
      type: FIELD_DIFF_TYPE.POSITION,
      from: {
        page: oldField.page,
        positionX: oldField.positionX.toNumber(),
        positionY: oldField.positionY.toNumber(),
      },
      to: {
        page: newField.page,
        positionX: newField.positionX.toNumber(),
        positionY: newField.positionY.toNumber(),
      },
    });
  }

  if (!oldField.width.equals(newField.width) || !oldField.height.equals(newField.height)) {
    diffs.push({
      type: FIELD_DIFF_TYPE.DIMENSION,
      from: {
        width: oldField.width.toNumber(),
        height: oldField.height.toNumber(),
      },
      to: {
        width: newField.width.toNumber(),
        height: newField.height.toNumber(),
      },
    });
  }

  return diffs;
};

export const diffDocumentMetaChanges = (
  oldData: Partial<DocumentMeta> = {},
  newData: DocumentMeta,
): TDocumentAuditLogDocumentMetaDiffSchema[] => {
  const diffs: TDocumentAuditLogDocumentMetaDiffSchema[] = [];

  const oldDateFormat = oldData?.dateFormat ?? '';
  const oldMessage = oldData?.message ?? '';
  const oldSubject = oldData?.subject ?? '';
  const oldTimezone = oldData?.timezone ?? '';
  const oldRedirectUrl = oldData?.redirectUrl ?? '';
  const oldEmailId = oldData?.emailId || null;
  const oldEmailReplyTo = oldData?.emailReplyTo || null;
  const oldEmailSettings = oldData?.emailSettings || null;

  const newDateFormat = newData?.dateFormat ?? '';
  const newMessage = newData?.message ?? '';
  const newSubject = newData?.subject ?? '';
  const newTimezone = newData?.timezone ?? '';
  const newRedirectUrl = newData?.redirectUrl ?? '';
  const newEmailId = newData?.emailId || null;
  const newEmailReplyTo = newData?.emailReplyTo || null;
  const newEmailSettings = newData?.emailSettings || null;

  if (oldDateFormat !== newDateFormat) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.DATE_FORMAT,
      from: oldData?.dateFormat ?? '',
      to: newData.dateFormat,
    });
  }

  if (oldMessage !== newMessage) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.MESSAGE,
      from: oldMessage,
      to: newMessage,
    });
  }

  if (oldSubject !== newSubject) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.SUBJECT,
      from: oldSubject,
      to: newSubject,
    });
  }

  if (oldTimezone !== newTimezone) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.TIMEZONE,
      from: oldTimezone,
      to: newTimezone,
    });
  }

  if (oldRedirectUrl !== newRedirectUrl) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.REDIRECT_URL,
      from: oldRedirectUrl,
      to: newRedirectUrl,
    });
  }

  if (oldEmailId !== newEmailId) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.EMAIL_ID,
      from: oldEmailId,
      to: newEmailId,
    });
  }

  if (oldEmailReplyTo !== newEmailReplyTo) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.EMAIL_REPLY_TO,
      from: oldEmailReplyTo,
      to: newEmailReplyTo,
    });
  }

  if (!isDeepEqual(oldEmailSettings, newEmailSettings)) {
    diffs.push({
      type: DOCUMENT_META_DIFF_TYPE.EMAIL_SETTINGS,
      from: JSON.stringify(oldEmailSettings),
      to: JSON.stringify(newEmailSettings),
    });
  }

  return diffs;
};

/**
 * Formats the audit log into a description of the action.
 *
 * Provide a userId to prefix the action with the user, example 'X did Y'.
 */
export const formatDocumentAuditLogAction = (i18n: I18n, auditLog: TDocumentAuditLog, userId?: number) => {
  const isCurrentUser = userId === auditLog.userId;
  const user = auditLog.name || auditLog.email || '';

  const prefix = isCurrentUser ? i18n._(msg`You`) : user || '';

  const description = match(auditLog)
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.FIELD_CREATED }, () => ({
      anonymous: msg({
        message: `A field was added`,
        context: `Audit log format`,
      }),
      you: msg`You added a field`,
      user: msg`${user} added a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.FIELD_DELETED }, () => ({
      anonymous: msg({
        message: `A field was removed`,
        context: `Audit log format`,
      }),
      you: msg`You removed a field`,
      user: msg`${user} removed a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.FIELD_UPDATED }, () => ({
      anonymous: msg({
        message: `A field was updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated a field`,
      user: msg`${user} updated a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_CREATED }, () => ({
      anonymous: msg({
        message: `A recipient was added`,
        context: `Audit log format`,
      }),
      you: msg`You added a recipient`,
      user: msg`${user} added a recipient`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_DELETED, data: { removedByAdmin: true } }, () => ({
      anonymous: msg({
        message: `A recipient was removed by an administrator`,
        context: `Audit log format`,
      }),
      you: msg`You removed a recipient as an administrator`,
      user: msg`${user} removed a recipient as an administrator`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_DELETED }, () => ({
      anonymous: msg({
        message: `A recipient was removed`,
        context: `Audit log format`,
      }),
      you: msg`You removed a recipient`,
      user: msg`${user} removed a recipient`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED }, () => ({
      anonymous: msg({
        message: `A recipient was updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated a recipient`,
      user: msg`${user} updated a recipient`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_CREATED }, () => ({
      anonymous: msg({
        message: `Document created`,
        context: `Audit log format`,
      }),
      you: msg`You created the document`,
      user: msg`${user} created the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_DELETED }, () => ({
      anonymous: msg({
        message: `Document deleted`,
        context: `Audit log format`,
      }),
      you: msg`You deleted the document`,
      user: msg`${user} deleted the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_CANCELLED }, () => ({
      anonymous: msg({
        message: `Document cancelled`,
        context: `Audit log format`,
      }),
      you: msg`You cancelled the document`,
      user: msg`${user} cancelled the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELDS_AUTO_INSERTED }, () => ({
      anonymous: msg({
        message: `System auto inserted fields`,
        context: `Audit log format`,
      }),
      you: msg({
        message: `System auto inserted fields`,
        context: `Audit log format`,
      }),
      user: msg({
        message: `System auto inserted fields`,
        context: `Audit log format`,
      }),
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_INSERTED }, () => ({
      anonymous: msg({
        message: `Field signed`,
        context: `Audit log format`,
      }),
      you: msg`You signed a field`,
      user: msg`${user} signed a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_UNINSERTED }, () => ({
      anonymous: msg({
        message: `Field unsigned`,
        context: `Audit log format`,
      }),
      you: msg`You unsigned a field`,
      user: msg`${user} unsigned a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_PREFILLED }, () => ({
      anonymous: msg({
        message: `Field prefilled by assistant`,
        context: `Audit log format`,
      }),
      you: msg`You prefilled a field`,
      user: msg`${user} prefilled a field`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_VISIBILITY_UPDATED }, () => ({
      anonymous: msg({
        message: `Document visibility updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document visibility`,
      user: msg`${user} updated the document visibility`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_GLOBAL_AUTH_ACCESS_UPDATED }, () => ({
      anonymous: msg({
        message: `Document access auth updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document access auth requirements`,
      user: msg`${user} updated the document access auth requirements`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_GLOBAL_AUTH_ACTION_UPDATED }, () => ({
      anonymous: msg({
        message: `Document signing auth updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document signing auth requirements`,
      user: msg`${user} updated the document signing auth requirements`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_META_UPDATED }, () => ({
      anonymous: msg({
        message: `Document updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document`,
      user: msg`${user} updated the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_OPENED }, () => ({
      anonymous: msg({
        message: `Document opened`,
        context: `Audit log format`,
      }),
      you: msg`You opened the document`,
      user: msg`${user} opened the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_VIEWED }, () => ({
      anonymous: msg({
        message: `Document viewed`,
        context: `Audit log format`,
      }),
      you: msg`You viewed the document`,
      user: msg`${user} viewed the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_TITLE_UPDATED }, () => ({
      anonymous: msg({
        message: `Document title updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document title`,
      user: msg`${user} updated the document title`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_EXTERNAL_ID_UPDATED }, () => ({
      anonymous: msg({
        message: `Document external ID updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated the document external ID`,
      user: msg`${user} updated the document external ID`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_SENT }, () => ({
      anonymous: msg({
        message: `Document sent`,
        context: `Audit log format`,
      }),
      you: msg`You sent the document`,
      user: msg`${user} sent the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_MOVED_TO_TEAM }, () => ({
      anonymous: msg({
        message: `Document moved to team`,
        context: `Audit log format`,
      }),
      you: msg`You moved the document to team`,
      user: msg`${user} moved the document to team`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_COMPLETED }, ({ data }) => {
      return match(data.recipientRole)
        .with(RecipientRole.SIGNER, () => ({
          anonymous: msg`Recipient signed the document`,
          you: msg`You signed the document`,
          user: msg`${user} signed the document`,
        }))
        .with(RecipientRole.VIEWER, () => ({
          anonymous: msg`Recipient viewed the document`,
          you: msg`You viewed the document`,
          user: msg`${user} viewed the document`,
        }))
        .with(RecipientRole.APPROVER, () => ({
          anonymous: msg`Recipient approved the document`,
          you: msg`You approved the document`,
          user: msg`${user} approved the document`,
        }))
        .with(RecipientRole.CC, () => ({
          anonymous: msg`Recipient CC'd the document`,
          you: msg`You CC'd the document`,
          user: msg`${user} CC'd the document`,
        }))
        .otherwise(() => ({
          anonymous: msg`Recipient completed their task`,
          you: msg`You completed your task`,
          user: msg`${user} completed their task`,
        }));
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_REJECTED }, ({ data }) => {
      if (data.isExternal) {
        const onBehalfOf = data.onBehalfOfUserName || data.onBehalfOfUserEmail;

        if (onBehalfOf) {
          return {
            anonymous: msg`The document was rejected externally by ${onBehalfOf} on behalf of the recipient`,
            you: msg`The document was rejected externally by ${onBehalfOf} on behalf of the recipient`,
            user: msg`The document was rejected externally by ${onBehalfOf} on behalf of ${user}`,
          };
        }

        return {
          anonymous: msg`Recipient rejected the document externally`,
          you: msg`The document was rejected externally on behalf of the recipient`,
          user: msg`The document was rejected externally on behalf of ${user}`,
        };
      }

      return {
        anonymous: msg`Recipient rejected the document`,
        you: msg`You rejected the document`,
        user: msg`${user} rejected the document`,
      };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_REQUESTED }, () => ({
      anonymous: msg`Recipient requested a 2FA token for the document`,
      you: msg`You requested a 2FA token for the document`,
      user: msg`${user} requested a 2FA token for the document`,
    }))
    // REVALLE: confirmação pelo app autenticador da conta (v.26)
    .with(
      { type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED, data: { revalleMethod: 'AUTHENTICATOR' } },
      () => ({
        anonymous: msg`Assinatura confirmada pelo app autenticador`,
        you: msg`Assinatura confirmada pelo app autenticador`,
        user: msg`Assinatura confirmada pelo app autenticador (${user})`,
      }),
    )
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED }, () => ({
      anonymous: msg`Recipient validated a 2FA token for the document`,
      you: msg`You validated a 2FA token for the document`,
      user: msg`${user} validated a 2FA token for the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_FAILED }, () => ({
      anonymous: msg`Recipient failed to validate a 2FA token for the document`,
      you: msg`You failed to validate a 2FA token for the document`,
      user: msg`${user} failed to validate a 2FA token for the document`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT }, ({ data }) => {
      if (data.isResending) {
        return {
          anonymous: msg({
            message: `Email resent`,
            context: `Audit log format`,
          }),
          you: msg`You resent an email to ${data.recipientEmail}`,
          user: msg`${user} resent an email to ${data.recipientEmail}`,
        };
      }
      return {
        anonymous: msg({
          message: `Email sent`,
          context: `Audit log format`,
        }),
        you: msg`You sent an email to ${data.recipientEmail}`,
        user: msg`${user} sent an email to ${data.recipientEmail}`,
      };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_COMPLETED }, () => ({
      anonymous: msg({ message: `Document completed`, context: `Audit log format` }),
      you: msg({ message: `Document completed`, context: `Audit log format` }),
      user: msg({ message: `Document completed`, context: `Audit log format` }),
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_CREATED }, ({ data }) => ({
      anonymous: msg({
        message: `Envelope item created`,
        context: `Audit log format`,
      }),
      you: msg`You created an envelope item with title ${data.envelopeItemTitle}`,
      user: msg`${user} created an envelope item with title ${data.envelopeItemTitle}`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_DELETED }, ({ data }) => ({
      anonymous: msg({
        message: `Envelope item deleted`,
        context: `Audit log format`,
      }),
      you: msg`You deleted an envelope item with title ${data.envelopeItemTitle}`,
      user: msg`${user} deleted an envelope item with title ${data.envelopeItemTitle}`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_UPDATED }, () => ({
      anonymous: msg({
        message: `Envelope item updated`,
        context: `Audit log format`,
      }),
      you: msg`You updated an envelope item`,
      user: msg`${user} updated an envelope item`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_PDF_REPLACED }, ({ data }) => ({
      anonymous: msg({
        message: `Envelope item PDF replaced`,
        context: `Audit log format`,
      }),
      you: msg`You replaced the PDF for envelope item ${data.envelopeItemTitle}`,
      user: msg`${user} replaced the PDF for envelope item ${data.envelopeItemTitle}`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_EXPIRED }, ({ data }) => ({
      anonymous: msg({
        message: `Recipient signing window expired`,
        context: `Audit log format`,
      }),
      you: msg`Signing window expired for ${data.recipientName || data.recipientEmail}`,
      user: msg`Signing window expired for ${data.recipientName || data.recipientEmail}`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_DELEGATED_OWNER_CREATED }, ({ data }) => {
      const message = msg({
        message: `The document ownership was delegated to ${data.delegatedOwnerName || data.delegatedOwnerEmail} on behalf of ${data.teamName}`,
        context: `Audit log format`,
      });
      return {
        anonymous: message,
        you: message,
        user: message,
      };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHENTICATED }, () => ({
      anonymous: msg`Recipient authenticated with the signing provider`,
      you: msg`You authenticated with the signing provider`,
      user: msg`${user} authenticated with the signing provider`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHENTICATION_FAILED }, () => ({
      anonymous: msg`Recipient's signing provider authentication failed`,
      you: msg`Your signing provider authentication failed`,
      user: msg`${user}'s signing provider authentication failed`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_SIGN_REQUESTED }, () => ({
      anonymous: msg`Recipient requested a remote signature`,
      you: msg`You requested a remote signature`,
      user: msg`${user} requested a remote signature`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHORIZED }, () => ({
      anonymous: msg`Recipient authorised the remote signature`,
      you: msg`You authorised the remote signature`,
      user: msg`${user} authorised the remote signature`,
    }))
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_SIGNED }, () => ({
      anonymous: msg`Recipient's remote signature was applied`,
      you: msg`Your remote signature was applied`,
      user: msg`${user}'s remote signature was applied`,
    }))
    // REVALLE: portão de verificação do destinatário.
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_TERM_ACCEPTED }, ({ data }) => {
      const text = msg`Termo de assinatura eletrônica aceito (versão ${data.termVersion})`;

      return { anonymous: text, you: text, user: text };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_FAILED }, ({ data }) => {
      const text = msg`Confirmação de identidade falhou (tentativa ${data.attempt} de 5)`;

      return { anonymous: text, you: text, user: text };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_CONFIRMED }, ({ data }) => {
      const text = msg`Identidade confirmada (CPF ${data.cpfMasked})`;

      return { anonymous: text, you: text, user: text };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_LINKED }, () => {
      const text = msg`E-mail reconhecido como colaborador`;

      return { anonymous: text, you: text, user: text };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_GATE_LOCKED }, ({ data }) => {
      const text = match(data.reason)
        .with('ATTEMPTS', () => msg`Link bloqueado (excesso de tentativas)`)
        .with('CODE_ATTEMPTS', () => msg`Link bloqueado (excesso de códigos errados)`)
        .otherwise(() =>
          data.cpfMasked
            ? msg`Link bloqueado (CPF ${data.cpfMasked} vinculado a outro e-mail)`
            : msg`Link bloqueado (CPF vinculado a outro e-mail)`,
        );

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_GATE_UNLOCKED }, () => {
      const text = msg`Link desbloqueado pelo administrador`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_SKIPPED }, () => {
      const text = msg`Verificação de identidade desativada nesta instalação (não verificado)`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_SIGNATURE_STAMPED }, ({ data }) => {
      const text = match(data.signatureKind)
        .with('IMAGE', () => msg`Assinatura registrada pelo carimbo, com desenho ou imagem`)
        .with('TYPED', () => msg`Assinatura registrada pelo carimbo, com nome digitado`)
        .otherwise(() => msg`Assinatura registrada pelo carimbo, sem desenho`);

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_ACCOUNT_SET }, ({ data }) => {
      const label = (code: string | null, defer?: boolean) =>
        defer ? i18n._(msg`deixar para o Financeiro`) : (code ?? '');
      const from = label(data.fromCode, data.fromDefer);
      const to = label(data.toCode, data.toDefer);
      const doc = data.document; // REVALLE: Fase 9, a nota num envio com 2+ notas
      const text = doc
        ? data.reason === 'FILES_CHANGED'
          ? msg`Conta contábil apagada porque o arquivo foi alterado (era ${from}) (nota ${doc.index} de ${doc.total}: ${doc.title})`
          : from
            ? msg`Conta contábil trocada: ${from} → ${to} (nota ${doc.index} de ${doc.total}: ${doc.title})`
            : msg`Conta contábil escolhida: ${to} (nota ${doc.index} de ${doc.total}: ${doc.title})`
        : data.reason === 'FILES_CHANGED'
          ? msg`Conta contábil apagada porque o arquivo foi alterado (era ${from})`
          : from
            ? msg`Conta contábil trocada: ${from} → ${to}`
            : msg`Conta contábil escolhida: ${to}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_COST_CENTER_SET }, ({ data }) => {
      const to = costCenterLabel(data.toCode);
      const from = data.fromCode ? costCenterLabel(data.fromCode) : null;
      const doc = data.document; // REVALLE: Fase 9, a nota num envio com 2+ notas
      const text = doc
        ? from
          ? msg`Centro de custo trocado: ${from} → ${to} (nota ${doc.index} de ${doc.total}: ${doc.title})`
          : msg`Centro de custo escolhido: ${to} (nota ${doc.index} de ${doc.total}: ${doc.title})`
        : from
          ? msg`Centro de custo trocado: ${from} → ${to}`
          : msg`Centro de custo escolhido: ${to}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_DEFINED }, ({ data }) => {
      const account = data.name ? `${data.code} – ${data.name}` : data.code;
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' }; // REVALLE: Fase 9
      const text = data.document
        ? msg`Conta contábil definida pelo Financeiro: ${account} (já aprovada; nota ${index} de ${total}: ${title})`
        : msg`Conta contábil definida pelo Financeiro: ${account} (já aprovada)`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_APPROVED }, ({ data }) => {
      const account = data.name ? `${data.code} – ${data.name}` : data.code;
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' }; // REVALLE: Fase 9
      const text = data.document
        ? msg`Conta contábil aprovada pelo Financeiro: ${account} (nota ${index} de ${total}: ${title})`
        : msg`Conta contábil aprovada pelo Financeiro: ${account}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_CHANGED }, ({ data }) => {
      const from = data.fromCode ? formatInvoiceAccount(data.fromCode, data.fromName) : i18n._(msg`sem conta`);
      const to = formatInvoiceAccount(data.toCode, data.toName);
      const reason = data.reason;
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' }; // REVALLE: Fase 9
      const text = data.document
        ? data.isNewVersion
          ? msg`Nova versão criada pelo Financeiro com a conta contábil ${to} na nota ${index} de ${total} (${title}) (antes ${from}); todas as notas aguardam o Financeiro de novo. Motivo: ${reason}`
          : msg`Conta contábil da nota ${index} de ${total} (${title}) trocada pelo Financeiro de ${from} para ${to}: substituído por uma nova versão. Motivo: ${reason}`
        : data.isNewVersion
          ? msg`Nova versão criada pelo Financeiro com a conta contábil ${to} (antes ${from}). Motivo: ${reason}`
          : msg`Conta contábil trocada pelo Financeiro de ${from} para ${to}: substituído por uma nova versão. Motivo: ${reason}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_VALIDATED }, ({ data }) => {
      // v.41: evento antigo (a validação saiu do fluxo); o texto não diz quem valida.
      const center = costCenterLabel(data.code);
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' }; // REVALLE: Fase 9
      const text = data.document
        ? msg`Centro de custo validado: ${center} (nota ${index} de ${total}: ${title})`
        : msg`Centro de custo validado: ${center}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE:
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_CHANGED }, ({ data }) => {
      // v.41: o texto não diz quem corrigiu (antes a Contabilidade, agora o Financeiro); a nota sem centro grava `''`.
      const from = data.fromCode ? costCenterLabel(data.fromCode) : i18n._(msg`sem centro`);
      const to = costCenterLabel(data.toCode);
      const reason = data.reason;
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' }; // REVALLE: Fase 9
      const text = data.document
        ? data.isNewVersion
          ? msg`Centro de custo da nota ${index} de ${total} (${title}) corrigido para ${to} (antes ${from}): nova versão criada; todas as notas aguardam o Financeiro de novo. Motivo: ${reason}`
          : msg`Centro de custo da nota ${index} de ${total} (${title}) corrigido de ${from} para ${to}: substituído por uma nova versão. Motivo: ${reason}`
        : data.isNewVersion
          ? msg`Centro de custo corrigido para ${to} (antes ${from}): nova versão criada. Motivo: ${reason}`
          : msg`Centro de custo corrigido de ${from} para ${to}: substituído por uma nova versão. Motivo: ${reason}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: comprovante de envio (o link "Baixar comprovante" fica na tela; aqui só o texto).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_SEND_RECEIPT }, ({ data }) => {
      const who = data.recipientName ? `${data.recipientName} (${data.recipientEmail})` : data.recipientEmail;
      const text = data.isResend ? msg`Comprovante de envio (reenvio) — ${who}` : msg`Comprovante de envio — ${who}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: nome do destinatário pela base do RH (portão).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_RECIPIENT_NAME_FROM_HR }, ({ data }) => {
      const { from, to } = data;
      const text = from
        ? msg`Nome do destinatário atualizado pela base do RH: ${from} → ${to}`
        : msg`Nome do destinatário definido pela base do RH: ${to}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.26) nota antiga levada do espaço pessoal para o time da unidade pelo admin.
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_MOVED_TO_UNIT }, ({ data }) => {
      const team = data.toTeamName;
      const unit = data.toUnitName;
      const text = msg`Nota fiscal antiga levada do espaço pessoal para o time ${team} da unidade ${unit}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.27) documento ou modelo levado do espaço pessoal para o time da unidade principal.
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT }, ({ data }) => {
      const team = data.toTeamName;
      const unit = data.toUnitName;
      // REVALLE: (v.30) de uma unidade para outra ("Mudar de unidade" e "Levar também as notas"), com o motivo do admin.
      const fromTeam = data.fromTeamName;
      const fromUnit = data.fromUnitName;
      const reason = data.reason;
      // REVALLE: (v.32) de um time para outro da mesma unidade.
      const isSameUnit = fromUnit === unit && data.origin !== undefined && data.origin !== 'MANUAL';
      const text = isSameUnit
        ? msg`Levado do time ${fromTeam} para o time ${team} da unidade ${unit}`
        : fromUnit
          ? reason
            ? msg`Mudado da unidade ${fromUnit} (time ${fromTeam}) para a unidade ${unit} (time ${team}). Motivo: ${reason}`
            : msg`Mudado da unidade ${fromUnit} (time ${fromTeam}) para a unidade ${unit} (time ${team})`
          : reason
            ? msg`Levado do espaço pessoal para o time ${team} da unidade ${unit}. Motivo: ${reason}`
            : msg`Levado do espaço pessoal para o time ${team} da unidade ${unit}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.30) "Reparar a mudança de 01/12": de volta ao espaço pessoal (fica só no histórico da tela).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED }, ({ data }) => {
      const team = data.fromTeamName;
      const unit = data.fromUnitName;
      const text = msg`Devolvido ao espaço pessoal: estava por engano no time ${team} da unidade ${unit}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.29) nota conferida na Receita (fica só no histórico da tela, fora do PDF).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_RECEITA_CHECKED }, ({ data }) => {
      const reason = receitaProblemLabel(data.reason, data.note);
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' };
      const text =
        data.result === 'VALID'
          ? data.document
            ? msg`Nota ${index} de ${total} (${title}) conferida na Receita: nota válida`
            : msg`Nota conferida na Receita: nota válida`
          : data.document
            ? msg`Nota ${index} de ${total} (${title}) conferida na Receita: problema (${reason})`
            : msg`Nota conferida na Receita: problema (${reason})`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.41) nota cancelada pelo Financeiro (nada é apagado).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_CANCELLED }, ({ data }) => {
      const reason = data.reason;
      const text = data.afterApproval
        ? msg`Nota cancelada pelo Financeiro depois de aprovada. Motivo: ${reason}`
        : msg`Nota cancelada pelo Financeiro. Motivo: ${reason}`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.46) contrato para colaboradores encerrado pelo admin: o documento de quem não assinou foi cancelado.
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COLLABORATOR_CONTRACT_ENDED }, () => {
      const text = msg`Contrato encerrado pela empresa: este documento não precisa mais ser assinado`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE: (v.61) nota lançada no sistema do Financeiro, e o lançamento desfeito (fica só no histórico da tela).
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCHED }, ({ data }) => {
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' };
      const text = data.document
        ? msg`Nota ${index} de ${total} (${title}) marcada como lançada pelo Financeiro`
        : msg`Nota marcada como lançada pelo Financeiro`;

      return { anonymous: text, you: text, user: text };
    })
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCH_UNDONE }, ({ data }) => {
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' };
      const text = data.document
        ? msg`Lançamento da nota ${index} de ${total} (${title}) desfeito pelo Financeiro`
        : msg`Lançamento da nota desfeito pelo Financeiro`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE (v.61): a forma de pagamento preenchida ou mudada pelo Financeiro depois do envio
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PAYMENT_CHANGED }, ({ data }) => {
      const method = data.method === 'PIX' ? 'PIX' : 'Boleto';
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' };
      const text = data.document
        ? msg`Forma de pagamento da nota ${index} de ${total} (${title}) definida como ${method} pelo Financeiro`
        : msg`Forma de pagamento da nota definida como ${method} pelo Financeiro`;

      return { anonymous: text, you: text, user: text };
    })
    // REVALLE (v.65): "Conferi o titular da chave PIX" na aprovação
    .with({ type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PIX_HOLDER_CHECKED }, ({ data }) => {
      const { index, total, title } = data.document ?? { index: 0, total: 0, title: '' };
      const text = data.document
        ? msg`Titular da chave PIX da nota ${index} de ${total} (${title}) conferido pelo Financeiro`
        : msg`Titular da chave PIX da nota conferido pelo Financeiro`;

      return { anonymous: text, you: text, user: text };
    })
    .exhaustive();

  let selectedDescription = description.anonymous;

  if (isCurrentUser) {
    selectedDescription = description.you;
  } else if (user) {
    selectedDescription = description.user;
  }

  return {
    prefix,
    description: i18n._(selectedDescription),
  };
};
