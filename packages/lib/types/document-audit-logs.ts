/////////////////////////////////////////////////////////////////////////////////////////////
//
// Be aware that any changes to this file may require migrations since we are storing JSON
// data in Prisma.
//
/////////////////////////////////////////////////////////////////////////////////////////////
import { DocumentSource, FieldType } from '@prisma/client';
import { z } from 'zod';

import { zEmail } from '../utils/zod';
import { ZRecipientAccessAuthTypesSchema, ZRecipientActionAuthTypesSchema } from './document-auth';

export const ZDocumentAuditLogTypeSchema = z.enum([
  // Document actions.
  'EMAIL_SENT',

  // Document modification events.
  'FIELD_CREATED',
  'FIELD_DELETED',
  'FIELD_UPDATED',
  'RECIPIENT_CREATED',
  'RECIPIENT_DELETED',
  'RECIPIENT_UPDATED',

  'ENVELOPE_ITEM_CREATED',
  'ENVELOPE_ITEM_DELETED',
  'ENVELOPE_ITEM_UPDATED',
  'ENVELOPE_ITEM_PDF_REPLACED',

  // Document events.
  'DOCUMENT_COMPLETED', // When the document is sealed and fully completed.
  'DOCUMENT_CREATED', // When the document is created.
  'DOCUMENT_DELETED', // When the document is soft deleted.
  'DOCUMENT_CANCELLED', // When a privileged member cancels the document.
  'DOCUMENT_FIELDS_AUTO_INSERTED', // When a field is auto inserted during send due to default values (radio/dropdown/checkbox).
  'DOCUMENT_FIELD_INSERTED', // When a field is inserted (signed/approved/etc) by a recipient.
  'DOCUMENT_FIELD_UNINSERTED', // When a field is uninserted by a recipient.
  'DOCUMENT_FIELD_PREFILLED', // When a field is prefilled by an assistant.
  'DOCUMENT_VISIBILITY_UPDATED', // When the document visibility scope is updated
  'DOCUMENT_GLOBAL_AUTH_ACCESS_UPDATED', // When the global access authentication is updated.
  'DOCUMENT_GLOBAL_AUTH_ACTION_UPDATED', // When the global action authentication is updated.
  'DOCUMENT_META_UPDATED', // When the document meta data is updated.
  'DOCUMENT_OPENED', // When the document is opened by a recipient.
  'DOCUMENT_VIEWED', // When the document is viewed by a recipient.
  'DOCUMENT_RECIPIENT_REJECTED', // When a recipient rejects the document.
  'DOCUMENT_RECIPIENT_COMPLETED', // When a recipient completes all their required tasks for the document.
  'DOCUMENT_RECIPIENT_EXPIRED', // When a recipient's signing window expires.
  'DOCUMENT_SENT', // When the document transitions from DRAFT to PENDING.
  'DOCUMENT_TITLE_UPDATED', // When the document title is updated.
  'DOCUMENT_EXTERNAL_ID_UPDATED', // When the document external ID is updated.
  'DOCUMENT_MOVED_TO_TEAM', // When the document is moved to a team.
  'DOCUMENT_DELEGATED_OWNER_CREATED', // When the document delegated owner is created.

  // ACCESS AUTH 2FA events.
  'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED', // When ACCESS AUTH 2FA is requested.
  'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', // When ACCESS AUTH 2FA is successfully validated.
  'DOCUMENT_ACCESS_AUTH_2FA_FAILED', // When ACCESS AUTH 2FA validation fails.

  // CSC / TSP signing events.
  'DOCUMENT_RECIPIENT_CSC_AUTHENTICATED', // Service-scope OAuth complete; CSC credential persisted.
  'DOCUMENT_RECIPIENT_CSC_AUTHENTICATION_FAILED', // Service-scope OAuth completed but TSP returned a blocking error (empty credential list / invalid cert / refused algorithm).
  'DOCUMENT_RECIPIENT_CSC_SIGN_REQUESTED', // Recipient clicked Sign; CSC session created with captured per-item hashes.
  'DOCUMENT_RECIPIENT_CSC_AUTHORIZED', // Credential-scope OAuth complete; SAD attached to the CSC session.
  'DOCUMENT_RECIPIENT_CSC_SIGNED', // TSP returned signatures and they were embedded into the recipient's PDF bytes.

  // REVALLE: portão de verificação do destinatário (termo, identidade, bloqueio).
  'REVALLE_TERM_ACCEPTED',
  'REVALLE_IDENTITY_FAILED',
  'REVALLE_IDENTITY_CONFIRMED',
  'REVALLE_IDENTITY_LINKED',
  'REVALLE_GATE_LOCKED',
  'REVALLE_GATE_UNLOCKED',
  'REVALLE_IDENTITY_SKIPPED',
  'REVALLE_SIGNATURE_STAMPED', // REVALLE: desenhou ou não (carimbo sempre)
  'REVALLE_INVOICE_ACCOUNT_SET', // REVALLE: conta contábil da nota fiscal escolhida/trocada (fora do PDF selado)
  'REVALLE_INVOICE_COST_CENTER_SET', // REVALLE: centro de custo da nota fiscal escolhido/trocado (fora do PDF selado)
  'REVALLE_FINANCE_ACCOUNT_DEFINED', // REVALLE: o Financeiro definiu a conta da NF marcada depois do envio (já aprovada)
  'REVALLE_FINANCE_APPROVED', // REVALLE: o Financeiro aprovou a conta da NF (libera a selagem)
  'REVALLE_FINANCE_ACCOUNT_CHANGED', // REVALLE: o Financeiro trocou a conta: versão substituída e nova versão
  'REVALLE_COST_CENTER_VALIDATED', // REVALLE: a Contabilidade validou o centro de custo (fora do PDF selado; só eventos antigos, v.41)
  'REVALLE_COST_CENTER_CHANGED', // REVALLE: o centro foi corrigido (Contabilidade até a v.40, Financeiro desde a v.41): versão substituída e nova versão
  'REVALLE_SEND_RECEIPT', // REVALLE: comprovante de envio do e-mail com o link de assinatura (um por e-mail entregue ao servidor)
  'REVALLE_RECIPIENT_NAME_FROM_HR', // REVALLE: nome do destinatário trocado pelo nome do RH no portão (sem CPF)
  'REVALLE_INVOICE_MOVED_TO_UNIT', // REVALLE: nota antiga levada do espaço pessoal para o time da unidade (v.26)
  'REVALLE_MOVED_TO_UNIT', // REVALLE: documento ou modelo levado do espaço pessoal para o time da unidade (v.27)
  'REVALLE_INVOICE_RECEITA_CHECKED', // REVALLE: nota conferida na Receita pelo Financeiro ou pela Contabilidade (v.29, fora do PDF)
  'REVALLE_MOVE_REVERTED', // REVALLE: documento devolvido ao espaço pessoal pelo reparo da mudança de 01/12 (v.30, fora do PDF)
  'REVALLE_INVOICE_CANCELLED', // REVALLE: nota cancelada pelo Financeiro, com o motivo (v.41; nada é apagado)
  'REVALLE_COLLABORATOR_CONTRACT_ENDED', // REVALLE: contrato para colaboradores encerrado pelo admin (v.46; sem e-mail)
  'REVALLE_INVOICE_LAUNCHED', // REVALLE (v.61): o Financeiro marcou a nota como lançada no sistema dele (fora do PDF)
  'REVALLE_INVOICE_LAUNCH_UNDONE', // REVALLE (v.61): o Financeiro desfez o lançamento (fora do PDF)
  'REVALLE_INVOICE_PAYMENT_CHANGED', // REVALLE (v.61): o Financeiro mudou a forma de pagamento da nota enviada (fora do PDF)
  'REVALLE_INVOICE_PIX_HOLDER_CHECKED', // REVALLE (v.65): o Financeiro marcou "Conferi o titular da chave PIX" (fora do PDF)
]);

export const ZDocumentAuditLogEmailTypeSchema = z.enum([
  'SIGNING_REQUEST',
  'VIEW_REQUEST',
  'APPROVE_REQUEST',
  'ASSISTING_REQUEST',
  'CC',
  'DOCUMENT_COMPLETED',
  'REMINDER',
]);

export const ZDocumentMetaDiffTypeSchema = z.enum([
  'DATE_FORMAT',
  'MESSAGE',
  'PASSWORD',
  'REDIRECT_URL',
  'SUBJECT',
  'TIMEZONE',
  'EMAIL_ID',
  'EMAIL_REPLY_TO',
  'EMAIL_SETTINGS',
]);

export const ZFieldDiffTypeSchema = z.enum(['DIMENSION', 'POSITION']);
export const ZRecipientDiffTypeSchema = z.enum(['NAME', 'ROLE', 'EMAIL', 'ACCESS_AUTH', 'ACTION_AUTH']);

export const DOCUMENT_AUDIT_LOG_TYPE = ZDocumentAuditLogTypeSchema.Enum;
export const DOCUMENT_EMAIL_TYPE = ZDocumentAuditLogEmailTypeSchema.Enum;
export const DOCUMENT_META_DIFF_TYPE = ZDocumentMetaDiffTypeSchema.Enum;
export const FIELD_DIFF_TYPE = ZFieldDiffTypeSchema.Enum;
export const RECIPIENT_DIFF_TYPE = ZRecipientDiffTypeSchema.Enum;

export const ZFieldDiffDimensionSchema = z.object({
  type: z.literal(FIELD_DIFF_TYPE.DIMENSION),
  from: z.object({
    width: z.number(),
    height: z.number(),
  }),
  to: z.object({
    width: z.number(),
    height: z.number(),
  }),
});

export const ZFieldDiffPositionSchema = z.object({
  type: z.literal(FIELD_DIFF_TYPE.POSITION),
  from: z.object({
    page: z.number(),
    positionX: z.number(),
    positionY: z.number(),
  }),
  to: z.object({
    page: z.number(),
    positionX: z.number(),
    positionY: z.number(),
  }),
});

export const ZDocumentAuditLogDocumentMetaSchema = z.union([
  z.object({
    type: z.union([
      z.literal(DOCUMENT_META_DIFF_TYPE.DATE_FORMAT),
      z.literal(DOCUMENT_META_DIFF_TYPE.MESSAGE),
      z.literal(DOCUMENT_META_DIFF_TYPE.REDIRECT_URL),
      z.literal(DOCUMENT_META_DIFF_TYPE.SUBJECT),
      z.literal(DOCUMENT_META_DIFF_TYPE.TIMEZONE),
      z.literal(DOCUMENT_META_DIFF_TYPE.EMAIL_ID),
      z.literal(DOCUMENT_META_DIFF_TYPE.EMAIL_REPLY_TO),
      z.literal(DOCUMENT_META_DIFF_TYPE.EMAIL_SETTINGS),
    ]),
    from: z.string().nullable(),
    to: z.string().nullable(),
  }),
  z.object({
    type: z.literal(DOCUMENT_META_DIFF_TYPE.PASSWORD),
  }),
]);

export const ZDocumentAuditLogFieldDiffSchema = z.union([ZFieldDiffDimensionSchema, ZFieldDiffPositionSchema]);

export const ZGenericFromToSchema = z.object({
  from: z.union([z.string(), z.array(z.string())]).nullable(),
  to: z.union([z.string(), z.array(z.string())]).nullable(),
});

export const ZRecipientDiffActionAuthSchema = ZGenericFromToSchema.extend({
  type: z.literal(RECIPIENT_DIFF_TYPE.ACTION_AUTH),
});

export const ZRecipientDiffAccessAuthSchema = ZGenericFromToSchema.extend({
  type: z.literal(RECIPIENT_DIFF_TYPE.ACCESS_AUTH),
});

export const ZRecipientDiffNameSchema = ZGenericFromToSchema.extend({
  type: z.literal(RECIPIENT_DIFF_TYPE.NAME),
});

export const ZRecipientDiffRoleSchema = ZGenericFromToSchema.extend({
  type: z.literal(RECIPIENT_DIFF_TYPE.ROLE),
});

export const ZRecipientDiffEmailSchema = ZGenericFromToSchema.extend({
  type: z.literal(RECIPIENT_DIFF_TYPE.EMAIL),
});

export const ZDocumentAuditLogRecipientDiffSchema = z.discriminatedUnion('type', [
  ZRecipientDiffActionAuthSchema,
  ZRecipientDiffAccessAuthSchema,
  ZRecipientDiffNameSchema,
  ZRecipientDiffRoleSchema,
  ZRecipientDiffEmailSchema,
]);

const ZBaseFieldEventDataSchema = z.object({
  fieldId: z.string(), // Note: This is the secondary field ID, which will get migrated in the future.
  fieldRecipientEmail: z.string(),
  fieldRecipientId: z.number(),
  fieldType: z.string(), // We specifically don't want to use enums to allow for more flexibility.
});

const ZBaseRecipientDataSchema = z.object({
  recipientEmail: z.string(),
  recipientName: z.string(),
  recipientId: z.number(),
  recipientRole: z.string(),
});

/**
 * Event: Envelope item created.
 */
export const ZDocumentAuditLogEventEnvelopeItemCreatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_CREATED),
  data: z.object({
    envelopeItemId: z.string(),
    envelopeItemTitle: z.string(),
  }),
});

/**
 * Event: Envelope item deleted.
 */
export const ZDocumentAuditLogEventEnvelopeItemDeletedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_DELETED),
  data: z.object({
    envelopeItemId: z.string(),
    envelopeItemTitle: z.string(),
  }),
});

/**
 * Event: Envelope item updated.
 */
export const ZDocumentAuditLogEventEnvelopeItemUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_UPDATED),
  data: z.object({
    envelopeItemId: z.string(),
    changes: z.array(
      z.object({
        field: z.string(),
        from: z.string(),
        to: z.string(),
      }),
    ),
  }),
});

/**
 * Event: Envelope item PDF replaced.
 */
export const ZDocumentAuditLogEventEnvelopeItemPdfReplacedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.ENVELOPE_ITEM_PDF_REPLACED),
  data: z.object({
    envelopeItemId: z.string(),
    envelopeItemTitle: z.string(),
  }),
});

/**
 * Event: Email sent.
 */
export const ZDocumentAuditLogEventEmailSentSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT),
  data: ZBaseRecipientDataSchema.extend({
    emailType: ZDocumentAuditLogEmailTypeSchema,
    isResending: z.boolean(),
  }),
});

/**
 * Event: Document completed.
 */
export const ZDocumentAuditLogEventDocumentCompletedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_COMPLETED),
  data: z.object({
    transactionId: z.string(),
  }),
});

/**
 * Event: Document created.
 */
export const ZDocumentAuditLogEventDocumentCreatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_CREATED),
  data: z.object({
    title: z.string(),
    source: z
      .union([
        z.object({
          type: z.literal(DocumentSource.DOCUMENT),
        }),
        z.object({
          type: z.literal(DocumentSource.TEMPLATE),
          templateId: z.number(),
        }),
        z.object({
          type: z.literal(DocumentSource.TEMPLATE_DIRECT_LINK),
          templateId: z.number(),
          directRecipientEmail: zEmail(),
        }),
      ])
      .optional(),
  }),
});

/**
 * Event: Document deleted.
 */
export const ZDocumentAuditLogEventDocumentDeletedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_DELETED),
  data: z.object({
    type: z.enum(['SOFT', 'HARD']),
  }),
});

/**
 * Event: Document cancelled.
 */
export const ZDocumentAuditLogEventDocumentCancelledSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_CANCELLED),
  data: z.object({
    reason: z.string().optional(),
  }),
});

/**
 * Event: Document field inserted.
 */
export const ZDocumentAuditLogEventDocumentFieldInsertedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_INSERTED),
  data: ZBaseRecipientDataSchema.extend({
    fieldId: z.string(),

    // Organised into union to allow us to extend each field if required.
    field: z.union([
      z.object({
        type: z.literal(FieldType.INITIALS),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.EMAIL),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.DATE),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.NAME),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.TEXT),
        data: z.string(),
      }),
      z.object({
        type: z.union([z.literal(FieldType.SIGNATURE), z.literal(FieldType.FREE_SIGNATURE)]),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.RADIO),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.CHECKBOX),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.DROPDOWN),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.NUMBER),
        data: z.string(),
      }),
    ]),
    fieldSecurity: z.preprocess(
      (input) => {
        const legacyNoneSecurityType = JSON.stringify({
          type: 'NONE',
        });

        // Replace legacy 'NONE' field security type with undefined.
        if (typeof input === 'object' && input !== null && JSON.stringify(input) === legacyNoneSecurityType) {
          return undefined;
        }

        return input;
      },
      z
        .object({
          type: ZRecipientActionAuthTypesSchema.optional(),
        })
        .optional(),
    ),
  }),
});

/**
 * Event: Document field auto inserted.
 */
export const ZDocumentAuditLogEventDocumentFieldsAutoInsertedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELDS_AUTO_INSERTED),
  data: z.object({
    fields: z.array(
      z.object({
        fieldId: z.number(),
        fieldType: z.nativeEnum(FieldType),
        recipientId: z.number(),
      }),
    ),
  }),
});

/**
 * Event: Document field uninserted.
 */
export const ZDocumentAuditLogEventDocumentFieldUninsertedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_UNINSERTED),
  data: z.object({
    field: z.nativeEnum(FieldType),
    fieldId: z.string(),
  }),
});

/**
 * Event: Document field prefilled by assistant.
 */
export const ZDocumentAuditLogEventDocumentFieldPrefilledSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_PREFILLED),
  data: ZBaseRecipientDataSchema.extend({
    fieldId: z.string(),

    // Organised into union to allow us to extend each field if required.
    field: z.union([
      z.object({
        type: z.literal(FieldType.INITIALS),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.EMAIL),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.DATE),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.NAME),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.TEXT),
        data: z.string(),
      }),
      z.object({
        type: z.union([z.literal(FieldType.SIGNATURE), z.literal(FieldType.FREE_SIGNATURE)]),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.RADIO),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.CHECKBOX),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.DROPDOWN),
        data: z.string(),
      }),
      z.object({
        type: z.literal(FieldType.NUMBER),
        data: z.string(),
      }),
    ]),
    fieldSecurity: z.preprocess(
      (input) => {
        const legacyNoneSecurityType = JSON.stringify({
          type: 'NONE',
        });

        // Replace legacy 'NONE' field security type with undefined.
        if (typeof input === 'object' && input !== null && JSON.stringify(input) === legacyNoneSecurityType) {
          return undefined;
        }

        return input;
      },
      z
        .object({
          type: ZRecipientActionAuthTypesSchema.optional(),
        })
        .optional(),
    ),
  }),
});

export const ZDocumentAuditLogEventDocumentVisibilitySchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_VISIBILITY_UPDATED),
  data: ZGenericFromToSchema,
});

/**
 * Event: Document global authentication access updated.
 */
export const ZDocumentAuditLogEventDocumentGlobalAuthAccessUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_GLOBAL_AUTH_ACCESS_UPDATED),
  data: ZGenericFromToSchema,
});

/**
 * Event: Document global authentication action updated.
 */
export const ZDocumentAuditLogEventDocumentGlobalAuthActionUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_GLOBAL_AUTH_ACTION_UPDATED),
  data: ZGenericFromToSchema,
});

/**
 * Event: Document meta updated.
 */
export const ZDocumentAuditLogEventDocumentMetaUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_META_UPDATED),
  data: z.object({
    changes: z.array(ZDocumentAuditLogDocumentMetaSchema),
  }),
});

/**
 * Event: Document opened.
 */
export const ZDocumentAuditLogEventDocumentOpenedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_OPENED),
  data: ZBaseRecipientDataSchema.extend({
    accessAuth: z.preprocess((unknownValue) => {
      if (!unknownValue) {
        return [];
      }

      return Array.isArray(unknownValue) ? unknownValue : [unknownValue];
    }, z.array(ZRecipientAccessAuthTypesSchema)),
  }),
});

/**
 * Event: Document viewed.
 */
export const ZDocumentAuditLogEventDocumentViewedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_VIEWED),
  data: ZBaseRecipientDataSchema.extend({
    accessAuth: z.preprocess((unknownValue) => {
      if (!unknownValue) {
        return [];
      }

      return Array.isArray(unknownValue) ? unknownValue : [unknownValue];
    }, z.array(ZRecipientAccessAuthTypesSchema)),
  }),
});

/**
 * Event: Document recipient completed the document (the recipient has fully actioned and completed their required steps for the document).
 */
export const ZDocumentAuditLogEventDocumentRecipientCompleteSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_COMPLETED),
  data: ZBaseRecipientDataSchema.extend({
    actionAuth: z.preprocess((unknownValue) => {
      if (!unknownValue) {
        return [];
      }

      return Array.isArray(unknownValue) ? unknownValue : [unknownValue];
    }, z.array(ZRecipientActionAuthTypesSchema)),
  }),
});

/**
 * Event: Document recipient rejected the document.
 */
export const ZDocumentAuditLogEventDocumentRecipientRejectedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_REJECTED),
  data: ZBaseRecipientDataSchema.extend({
    reason: z.string(),
    /**
     * Whether the rejection was recorded externally on behalf of the recipient
     * via the API, rather than by the recipient directly on the platform.
     */
    isExternal: z.boolean().optional(),
    /**
     * The team member the external rejection was recorded on behalf of, when
     * the API caller elected a specific member to attribute the action to.
     * Absent when the rejection is attributed to the API user/token itself.
     */
    onBehalfOfUserEmail: z.string().optional(),
    onBehalfOfUserName: z.string().nullable().optional(),
  }),
});

/**
 * Event: Document recipient requested a 2FA token.
 */
export const ZDocumentAuditLogEventDocumentRecipientRequested2FAEmailSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_REQUESTED),
  data: z.object({
    recipientEmail: z.string(),
    recipientName: z.string(),
    recipientId: z.number(),
  }),
});

/**
 * Event: Document recipient validated a 2FA token.
 */
export const ZDocumentAuditLogEventDocumentRecipientValidated2FAEmailSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED),
  data: z.object({
    recipientEmail: z.string(),
    recipientName: z.string(),
    recipientId: z.number(),
    revalleMethod: z.literal('AUTHENTICATOR').optional(), // REVALLE: código do app autenticador da conta (v.26)
  }),
});

/**
 * Event: Document recipient failed to validate a 2FA token.
 */
export const ZDocumentAuditLogEventDocumentRecipientFailed2FAEmailSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_FAILED),
  data: z.object({
    recipientEmail: z.string(),
    recipientName: z.string(),
    recipientId: z.number(),
    revalleMethod: z.literal('AUTHENTICATOR').optional(), // REVALLE: código do app autenticador da conta (v.26)
  }),
});

/**
 * Event: Document sent.
 */
export const ZDocumentAuditLogEventDocumentSentSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_SENT),
  data: z.object({}),
});

/**
 * Event: Document title updated.
 */
export const ZDocumentAuditLogEventDocumentTitleUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_TITLE_UPDATED),
  data: z.object({
    from: z.string(),
    to: z.string(),
  }),
});

/**
 * Event: Document external ID updated.
 */
export const ZDocumentAuditLogEventDocumentExternalIdUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_EXTERNAL_ID_UPDATED),
  data: z.object({
    from: z.string().nullish(),
    to: z.string().nullish(),
  }),
});

/**
 * Event: Field created.
 */
export const ZDocumentAuditLogEventFieldCreatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.FIELD_CREATED),
  data: ZBaseFieldEventDataSchema,
});

/**
 * Event: Field deleted.
 */
export const ZDocumentAuditLogEventFieldRemovedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.FIELD_DELETED),
  data: ZBaseFieldEventDataSchema,
});

/**
 * Event: Field updated.
 */
export const ZDocumentAuditLogEventFieldUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.FIELD_UPDATED),
  data: ZBaseFieldEventDataSchema.extend({
    // Provide an empty array as a migration workaround due to a mistake where we were
    // not passing through any changes via API/v1 due to a type error.
    changes: z.preprocess((x) => x || [], z.array(ZDocumentAuditLogFieldDiffSchema)),
  }),
});

/**
 * Event: Recipient added.
 */
export const ZDocumentAuditLogEventRecipientAddedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_CREATED),
  data: ZBaseRecipientDataSchema.extend({
    accessAuth: z.preprocess((unknownValue) => {
      if (!unknownValue) {
        return [];
      }

      return Array.isArray(unknownValue) ? unknownValue : [unknownValue];
    }, z.array(ZRecipientAccessAuthTypesSchema)),
    actionAuth: z.preprocess((unknownValue) => {
      if (!unknownValue) {
        return [];
      }

      return Array.isArray(unknownValue) ? unknownValue : [unknownValue];
    }, z.array(ZRecipientActionAuthTypesSchema)),
  }),
});

/**
 * Event: Recipient updated.
 */
export const ZDocumentAuditLogEventRecipientUpdatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED),
  data: ZBaseRecipientDataSchema.extend({
    changes: z.array(ZDocumentAuditLogRecipientDiffSchema),
  }),
});

/**
 * Event: Recipient deleted.
 */
export const ZDocumentAuditLogEventRecipientRemovedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_DELETED),
  data: ZBaseRecipientDataSchema.extend({
    removedByAdmin: z.boolean().optional(),
    reason: z.string().optional(),
  }),
});

/**
 * Event: Document moved to team.
 */
export const ZDocumentAuditLogEventDocumentMovedToTeamSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_MOVED_TO_TEAM),
  data: z.object({
    movedByUserId: z.number(),
    fromPersonalAccount: z.boolean(),
    toTeamId: z.number(),
  }),
});

/**
 * Event: Document delegated owner created.
 */
export const ZDocumentAuditLogEventDocumentDelegatedOwnerCreatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_DELEGATED_OWNER_CREATED),
  data: z.object({
    delegatedOwnerName: z.string().nullable(),
    delegatedOwnerEmail: z.string(),
    teamName: z.string(),
  }),
});

/**
 * Event: Recipient's signing window expired.
 */
export const ZDocumentAuditLogEventRecipientExpiredSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_EXPIRED),
  data: z.object({
    recipientEmail: z.string(),
    recipientName: z.string(),
    recipientId: z.number(),
  }),
});

/**
 * Event: Recipient completed CSC service-scope OAuth — credential discovered, certificate persisted.
 */
export const ZDocumentAuditLogEventDocumentRecipientCscAuthenticatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHENTICATED),
  data: ZBaseRecipientDataSchema.extend({
    providerId: z.string(),
    credentialId: z.string(),
    signatureAlgorithm: z.string(),
    digestAlgorithm: z.string(),
  }),
});

/**
 * Event: Recipient's CSC service-scope OAuth completed but the TSP returned a blocking error.
 */
export const ZDocumentAuditLogEventDocumentRecipientCscAuthenticationFailedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHENTICATION_FAILED),
  data: ZBaseRecipientDataSchema.extend({
    providerId: z.string(),
    reason: z.string(),
  }),
});

/**
 * Event: Recipient initiated TSP signing — CSC session created with per-item hashes.
 */
export const ZDocumentAuditLogEventDocumentRecipientCscSignRequestedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_SIGN_REQUESTED),
  data: ZBaseRecipientDataSchema.extend({
    providerId: z.string(),
    credentialId: z.string(),
    sessionId: z.string(),
    numSignatures: z.number(),
  }),
});

/**
 * Event: Recipient completed CSC credential-scope OAuth — SAD attached to session.
 */
export const ZDocumentAuditLogEventDocumentRecipientCscAuthorizedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_AUTHORIZED),
  data: ZBaseRecipientDataSchema.extend({
    providerId: z.string(),
    credentialId: z.string(),
    sessionId: z.string(),
    sadExpiresAt: z.coerce.date(),
  }),
});

/**
 * Event: TSP returned signatures and they were embedded into the recipient's PDF bytes.
 */
export const ZDocumentAuditLogEventDocumentRecipientCscSignedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_CSC_SIGNED),
  data: ZBaseRecipientDataSchema.extend({
    providerId: z.string(),
    credentialId: z.string(),
    sessionId: z.string(),
    numItemsSigned: z.number(),
    signatureAlgorithm: z.string(),
    digestAlgorithm: z.string(),
  }),
});

export const ZDocumentAuditLogBaseSchema = z.object({
  id: z.string(),
  createdAt: z.date(),
  envelopeId: z.string(),
  name: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  userId: z.number().optional().nullable(),
  userAgent: z.string().optional().nullable(),
  ipAddress: z.string().optional().nullable(),
});

// REVALLE: eventos do portão de verificação. Nunca gravar CPF completo nem data de nascimento.
export const ZDocumentAuditLogEventRevalleTermAcceptedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_TERM_ACCEPTED),
  data: z.object({ termVersion: z.string() }),
});

export const ZDocumentAuditLogEventRevalleIdentityFailedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_FAILED),
  data: z.object({ attempt: z.number(), cpfMasked: z.string() }),
});

export const ZDocumentAuditLogEventRevalleIdentityConfirmedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_CONFIRMED),
  data: z.object({ cpfMasked: z.string() }),
});

export const ZDocumentAuditLogEventRevalleIdentityLinkedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_LINKED),
  data: z.object({ cpfMasked: z.string() }),
});

export const ZDocumentAuditLogEventRevalleGateLockedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_GATE_LOCKED),
  data: z.object({ reason: z.enum(['ATTEMPTS', 'CPF_CONFLICT', 'CODE_ATTEMPTS']), cpfMasked: z.string().optional() }),
});

export const ZDocumentAuditLogEventRevalleGateUnlockedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_GATE_UNLOCKED),
  data: z.object({ unlockedBy: z.string() }),
});

export const ZDocumentAuditLogEventRevalleIdentitySkippedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_SKIPPED),
  data: z.object({}),
});

// REVALLE: a marca da assinatura no PDF é sempre o carimbo; aqui fica se veio com desenho/imagem, texto ou nada.
export const ZDocumentAuditLogEventRevalleSignatureStampedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_SIGNATURE_STAMPED),
  data: z.object({ recipientId: z.number(), signatureKind: z.enum(['IMAGE', 'TYPED', 'NONE']) }),
});

// REVALLE: (Fase 9) a nota do evento, só num envio com 2+ notas (com uma, o evento fica como antes). Vale para a
// escolha da conta e do centro, e para a aprovação, a definição, a troca, a validação e a correção.
const ZRevalleInvoiceAuditDocumentSchema = z.object({
  envelopeItemId: z.string(),
  title: z.string(),
  index: z.number(),
  total: z.number(),
});

// REVALLE: conta contábil da nota fiscal (de → para); `null` = nenhuma.
// `reason: FILES_CHANGED`: a escolha foi apagada porque os arquivos do documento mudaram.
// `*Defer`: só nos eventos de antes da Fase 7 ("Deixar para o Financeiro" saiu); os novos não gravam.
export const ZDocumentAuditLogEventRevalleInvoiceAccountSetSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_ACCOUNT_SET),
  data: z.object({
    fromCode: z.string().nullable(),
    fromDefer: z.boolean().optional(),
    toCode: z.string().nullable(),
    toDefer: z.boolean().optional(),
    reason: z.enum(['FILES_CHANGED']).optional(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: centro de custo da nota fiscal (de → para); `fromCode` nulo = primeira escolha.
export const ZDocumentAuditLogEventRevalleInvoiceCostCenterSetSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_COST_CENTER_SET),
  data: z.object({
    fromCode: z.string().nullable(),
    toCode: z.string(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: quem é do Financeiro definiu a conta de uma NF marcada depois do envio (já vale como aprovada).
export const ZDocumentAuditLogEventRevalleFinanceAccountDefinedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_DEFINED),
  data: z.object({
    code: z.string(),
    name: z.string().nullable(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: o Financeiro aprovou a conta escolhida (a NF pode ser selada). Fica também no log em PDF.
export const ZDocumentAuditLogEventRevalleFinanceApprovedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_APPROVED),
  data: z.object({
    code: z.string(),
    name: z.string().nullable(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: o Financeiro trocou a conta (com o motivo): fica nas duas versões, com o id da outra. `isNewVersion`: este
// evento está na versão nova (senão, na substituída). `fromCode` nulo = NF antiga com "deixar para o Financeiro".
export const ZDocumentAuditLogEventRevalleFinanceAccountChangedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_CHANGED),
  data: z.object({
    fromCode: z.string().nullable(),
    fromName: z.string().nullable(),
    toCode: z.string(),
    toName: z.string().nullable(),
    reason: z.string(),
    otherEnvelopeId: z.string(),
    isNewVersion: z.boolean(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: a Contabilidade validou o centro de custo (só eventos antigos: a validação saiu na v.41). Fica fora do PDF: pode acontecer depois da selagem, e o certificado
// não afirma validação.
export const ZDocumentAuditLogEventRevalleCostCenterValidatedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_VALIDATED),
  data: z.object({
    code: z.string(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: o centro foi corrigido numa nova versão (com o motivo): fica nas duas versões, com o id da outra. `isNewVersion`: este
// evento está na versão nova (senão, na substituída).
export const ZDocumentAuditLogEventRevalleCostCenterChangedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_CHANGED),
  data: z.object({
    fromCode: z.string(),
    toCode: z.string(),
    reason: z.string(),
    otherEnvelopeId: z.string(),
    isNewVersion: z.boolean(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(), // REVALLE: Fase 9
  }),
});

// REVALLE: comprovante de envio. Gravado só depois que o servidor de e-mail aceitou a mensagem com o link de assinatura
// (primeiro envio, reenvio e lembrete). A data e hora é o `createdAt` do próprio evento. Nunca gravar CPF nem token.
// `documents`: título e SHA-256 do arquivo original (`initialData`) de cada item, na ordem do envelope.
// `envelopeTitle`: o título na hora do envio (o PDF do comprovante sai sempre igual, mesmo se o título mudar depois).
export const ZRevalleSendReceiptDataSchema = z.object({
  receiptId: z.string(),
  recipientId: z.number(),
  recipientName: z.string(),
  recipientEmail: z.string(),
  recipientRole: z.string(),
  channel: z.literal('EMAIL'),
  isResend: z.boolean(),
  kind: z.enum(['SEND', 'RESEND', 'REMINDER']).optional(),
  envelopeTitle: z.string().optional(),
  documents: z.array(z.object({ title: z.string(), sha256: z.string() })),
});

export type TRevalleSendReceiptData = z.infer<typeof ZRevalleSendReceiptDataSchema>;

export const ZDocumentAuditLogEventRevalleSendReceiptSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_SEND_RECEIPT),
  data: ZRevalleSendReceiptDataSchema,
});

// REVALLE: portão conferiu a identidade e o nome do destinatário passou a ser o do RH. `from` é null quando não havia
// nome. Nunca CPF nem data de nascimento.
export const ZDocumentAuditLogEventRevalleRecipientNameFromHrSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_RECIPIENT_NAME_FROM_HR),
  data: z.object({ recipientId: z.number(), from: z.string().nullable(), to: z.string() }),
});

// REVALLE: (v.26) o admin levou a nota antiga do espaço pessoal para o primeiro time de unidade de quem enviou. Só ids e
// nomes de time e de unidade (sem dado pessoal); quem moveu fica no `userId` do evento e em `movedByUserId`.
export const ZDocumentAuditLogEventRevalleInvoiceMovedToUnitSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_MOVED_TO_UNIT),
  data: z.object({
    fromTeamId: z.number(),
    fromTeamName: z.string(),
    toTeamId: z.number(),
    toTeamName: z.string(),
    toUnitName: z.string(),
    movedByUserId: z.number(),
  }),
});

// REVALLE: (v.27) documento ou modelo do espaço pessoal levado para o time da unidade principal ("Organizar pelo RH",
// tela "Suas unidades", página Pessoas). Os mesmos dados do evento da v.26, que continua legível nos históricos antigos.
export const ZDocumentAuditLogEventRevalleMovedToUnitSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT),
  // REVALLE: (v.30) "Mudar de unidade" e "Levar também as notas": a unidade de onde saiu (ausente quando saiu do espaço
  // pessoal) e o motivo do admin, quando escrito.
  data: ZDocumentAuditLogEventRevalleInvoiceMovedToUnitSchema.shape.data.extend({
    fromUnitName: z.string().optional(),
    reason: z.string().optional(),
    // REVALLE: (v.30) a versão que gravou o evento: o reparo de 01/12 só olha os eventos sem ela (de antes da v.30).
    v: z.number().optional(),
    // REVALLE: (v.32) quem levou: MANUAL é "Mudar de unidade" (escolha à mão do admin); ORGANIZE, a saída do espaço pessoal;
    // os outros, o documento que acompanhou a pessoa, "Levar os documentos…" (e "Levar também as notas") e "Juntar em…".
    // Ausente nos eventos de antes da v.32.
    origin: z.enum(['MANUAL', 'ORGANIZE', 'FOLLOW_PERSON', 'BRING_TO_TEAM', 'MERGE_TEAM']).optional(),
    // REVALLE: (v.32) a pasta do time antigo de onde saiu (a pasta é do time).
    fromFolderId: z.string().optional(),
    fromFolderName: z.string().optional(),
  }),
});

// REVALLE: (v.30) "Reparar a mudança de 01/12": o documento levado por engano para um time de unidade volta ao espaço
// pessoal do dono (depois o "Organizar pelo RH" o leva para a unidade principal). Só ids e nomes de time e de unidade.
export const ZDocumentAuditLogEventRevalleMoveRevertedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED),
  data: z.object({
    fromTeamId: z.number(),
    fromTeamName: z.string(),
    fromUnitName: z.string(),
    toTeamId: z.number(),
    toTeamName: z.string(),
    movedByUserId: z.number(),
    reason: z.string(),
    v: z.number().optional(),
  }),
});

// REVALLE: (v.29) quem é do Financeiro ou da Contabilidade (ou o admin) conferiu a nota no portal oficial e marcou o
// resultado. Fica fora do PDF (pode acontecer depois da selagem). Quem marcou fica no `userId` do evento.
export const ZDocumentAuditLogEventRevalleInvoiceReceitaCheckedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_RECEITA_CHECKED),
  data: z.object({
    result: z.enum(['VALID', 'PROBLEM']),
    reason: z.enum(['CANCELLED', 'NOT_FOUND', 'DATA_MISMATCH', 'OTHER']).nullable(),
    note: z.string().nullable(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(),
  }),
});

// REVALLE: (v.41) o Financeiro cancelou a nota (o envio inteiro), com o motivo. Nada é apagado: o PDF e o histórico
// ficam. `afterApproval`: alguma NF do envio já estava aprovada. Quem cancelou fica no `userId`/`name`/`email` do evento.
export const ZDocumentAuditLogEventRevalleInvoiceCancelledSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_CANCELLED),
  data: z.object({
    reason: z.string(),
    afterApproval: z.boolean(),
  }),
});

// REVALLE: (v.46) o admin encerrou o contrato para colaboradores: o documento da pessoa que ainda não tinha assinado foi
// cancelado (sem e-mail). Só o contrato e o aviso de termo novo; o motivo fica no contrato (nunca no documento da
// pessoa). Quem encerrou fica no `userId`/`name`/`email` do evento.
export const ZDocumentAuditLogEventRevalleCollaboratorContractEndedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COLLABORATOR_CONTRACT_ENDED),
  data: z.object({
    contractId: z.string(),
    newTermNotice: z.boolean(),
  }),
});

// REVALLE (v.61): o Financeiro marcou a nota como lançada no sistema dele, com a prova opcional (o texto e se anexou
// imagem). Quem lançou fica no `userId`/`name`/`email` do evento.
export const ZDocumentAuditLogEventRevalleInvoiceLaunchedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCHED),
  data: z.object({
    note: z.string().nullable(),
    hasProof: z.boolean(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(),
  }),
});

// REVALLE (v.61): o Financeiro desfez o lançamento: a nota volta para "A lançar".
// REVALLE (v.61): o Financeiro (ou o admin) preencheu ou mudou a forma de pagamento de uma nota já enviada (a que veio
// pela API sem a forma, ou com a forma errada). `previousMethod` nulo = "não informada".
export const ZDocumentAuditLogEventRevalleInvoicePaymentChangedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PAYMENT_CHANGED),
  data: z.object({
    method: z.enum(['BOLETO', 'PIX']),
    previousMethod: z.enum(['BOLETO', 'PIX']).nullable(),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(),
  }),
});

// REVALLE (v.65): "Conferi o titular da chave PIX" na aprovação (chave de outro CNPJ ou de CPF). Quem marcou fica no
// `userId`/`name`/`email` do evento; a chave não vai para o histórico.
export const ZDocumentAuditLogEventRevalleInvoicePixHolderCheckedSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PIX_HOLDER_CHECKED),
  data: z.object({
    code: z.enum(['OTHER_CNPJ', 'PERSON_KEY']),
    document: ZRevalleInvoiceAuditDocumentSchema.optional(),
  }),
});

export const ZDocumentAuditLogEventRevalleInvoiceLaunchUndoneSchema = z.object({
  type: z.literal(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCH_UNDONE),
  data: z.object({
    document: ZRevalleInvoiceAuditDocumentSchema.optional(),
  }),
});

export const ZDocumentAuditLogSchema = ZDocumentAuditLogBaseSchema.and(
  z.union([
    ZDocumentAuditLogEventEnvelopeItemCreatedSchema,
    ZDocumentAuditLogEventEnvelopeItemDeletedSchema,
    ZDocumentAuditLogEventEnvelopeItemUpdatedSchema,
    ZDocumentAuditLogEventEnvelopeItemPdfReplacedSchema,
    ZDocumentAuditLogEventEmailSentSchema,
    ZDocumentAuditLogEventDocumentCompletedSchema,
    ZDocumentAuditLogEventDocumentCreatedSchema,
    ZDocumentAuditLogEventDocumentDeletedSchema,
    ZDocumentAuditLogEventDocumentCancelledSchema,
    ZDocumentAuditLogEventDocumentMovedToTeamSchema,
    ZDocumentAuditLogEventDocumentDelegatedOwnerCreatedSchema,
    ZDocumentAuditLogEventDocumentFieldsAutoInsertedSchema,
    ZDocumentAuditLogEventDocumentFieldInsertedSchema,
    ZDocumentAuditLogEventDocumentFieldUninsertedSchema,
    ZDocumentAuditLogEventDocumentFieldPrefilledSchema,
    ZDocumentAuditLogEventDocumentVisibilitySchema,
    ZDocumentAuditLogEventDocumentGlobalAuthAccessUpdatedSchema,
    ZDocumentAuditLogEventDocumentGlobalAuthActionUpdatedSchema,
    ZDocumentAuditLogEventDocumentMetaUpdatedSchema,
    ZDocumentAuditLogEventDocumentOpenedSchema,
    ZDocumentAuditLogEventDocumentViewedSchema,
    ZDocumentAuditLogEventDocumentRecipientCompleteSchema,
    ZDocumentAuditLogEventDocumentRecipientRejectedSchema,
    ZDocumentAuditLogEventDocumentRecipientRequested2FAEmailSchema,
    ZDocumentAuditLogEventDocumentRecipientValidated2FAEmailSchema,
    ZDocumentAuditLogEventDocumentRecipientFailed2FAEmailSchema,
    ZDocumentAuditLogEventDocumentSentSchema,
    ZDocumentAuditLogEventDocumentTitleUpdatedSchema,
    ZDocumentAuditLogEventDocumentExternalIdUpdatedSchema,
    ZDocumentAuditLogEventFieldCreatedSchema,
    ZDocumentAuditLogEventFieldRemovedSchema,
    ZDocumentAuditLogEventFieldUpdatedSchema,
    ZDocumentAuditLogEventRecipientAddedSchema,
    ZDocumentAuditLogEventRecipientUpdatedSchema,
    ZDocumentAuditLogEventRecipientRemovedSchema,
    ZDocumentAuditLogEventRecipientExpiredSchema,
    ZDocumentAuditLogEventDocumentRecipientCscAuthenticatedSchema,
    ZDocumentAuditLogEventDocumentRecipientCscAuthenticationFailedSchema,
    ZDocumentAuditLogEventDocumentRecipientCscSignRequestedSchema,
    ZDocumentAuditLogEventDocumentRecipientCscAuthorizedSchema,
    ZDocumentAuditLogEventDocumentRecipientCscSignedSchema,
    ZDocumentAuditLogEventRevalleTermAcceptedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleIdentityFailedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleIdentityConfirmedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleIdentityLinkedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleGateLockedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleGateUnlockedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleIdentitySkippedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleSignatureStampedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleInvoiceAccountSetSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleInvoiceCostCenterSetSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleFinanceAccountDefinedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleFinanceApprovedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleFinanceAccountChangedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleCostCenterValidatedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleCostCenterChangedSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleSendReceiptSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleRecipientNameFromHrSchema, // REVALLE:
    ZDocumentAuditLogEventRevalleInvoiceMovedToUnitSchema, // REVALLE: v.26
    ZDocumentAuditLogEventRevalleMovedToUnitSchema, // REVALLE: v.27
    ZDocumentAuditLogEventRevalleMoveRevertedSchema, // REVALLE: v.30
    ZDocumentAuditLogEventRevalleInvoiceReceitaCheckedSchema, // REVALLE: v.29
    ZDocumentAuditLogEventRevalleInvoiceCancelledSchema, // REVALLE: v.41
    ZDocumentAuditLogEventRevalleCollaboratorContractEndedSchema, // REVALLE: v.46
    ZDocumentAuditLogEventRevalleInvoiceLaunchedSchema, // REVALLE: v.61
    ZDocumentAuditLogEventRevalleInvoiceLaunchUndoneSchema, // REVALLE: v.61
    ZDocumentAuditLogEventRevalleInvoicePaymentChangedSchema, // REVALLE: v.61
    ZDocumentAuditLogEventRevalleInvoicePixHolderCheckedSchema, // REVALLE: v.65
  ]),
);

export type TDocumentAuditLog = z.infer<typeof ZDocumentAuditLogSchema>;
export type TDocumentAuditLogType = z.infer<typeof ZDocumentAuditLogTypeSchema>;

export type TDocumentAuditLogFieldDiffSchema = z.infer<typeof ZDocumentAuditLogFieldDiffSchema>;

export type TDocumentAuditLogDocumentMetaDiffSchema = z.infer<typeof ZDocumentAuditLogDocumentMetaSchema>;

export type TDocumentAuditLogRecipientDiffSchema = z.infer<typeof ZDocumentAuditLogRecipientDiffSchema>;

export type DocumentAuditLogByType<T = TDocumentAuditLog['type']> = Extract<TDocumentAuditLog, { type: T }>;

export type TDocumentAuditLogBaseSchema = z.infer<typeof ZDocumentAuditLogBaseSchema>;
