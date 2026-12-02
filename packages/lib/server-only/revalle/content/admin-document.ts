import { prisma } from '@documenso/prisma';
import { EnvelopeType, RevalleInvoiceStatus } from '@prisma/client';

import { canViewAllContent } from '../../../revalle/content-access/rules';
import { invoiceViewPath } from '../../../revalle/finance/finance-status';
import { DOCUMENT_AUDIT_LOG_TYPE, type TDocumentAuditLog } from '../../../types/document-audit-logs';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { unsafeGetEntireEnvelope } from '../../admin/get-entire-document';
import { getRevalleEnvelopeAccess } from '../visibility/own-only';
import { recordContentEvent } from './log';
import { contentForbiddenError, getContentStanding } from './permission';

/**
 * O que cada pessoa escreveu ou desenhou no documento aparece na página do admin e no histórico. É conteúdo: só para quem
 * já alcança o documento sem a permissão (papel no time, enviou ou recebeu, nota fiscal) ou com a variável vazia. Quem tem
 * a permissão vê no PDF, que fica registrado.
 */
const showsFieldValues = async (options: { userId: number; envelopeId: string; teamId: number }) =>
  (await getRevalleEnvelopeAccess(options)) === 'REGULAR';

/**
 * REVALLE (v.33): os dados da página Admin → Documentos → documento. Nunca leva o token de quem assina (o link de
 * assinatura) nem o do QR (que abre o PDF do documento concluído sem entrar). Os arquivos vão só com o título; o conteúdo
 * sai por `openAdminDocumentContent`.
 */
export const getAdminDocument = async ({ envelopeId, userId }: { envelopeId: string; userId: number }) => {
  const entire = await unsafeGetEntireEnvelope({
    id: { type: 'envelopeId', id: envelopeId },
    type: EnvelopeType.DOCUMENT,
  });

  const [showValues, standing, items, invoice] = await Promise.all([
    showsFieldValues({ userId, envelopeId: entire.id, teamId: entire.teamId }),
    getContentStanding(userId),
    prisma.envelopeItem.findMany({
      where: { envelopeId: entire.id },
      orderBy: { order: 'asc' },
      select: { id: true, title: true },
    }),
    prisma.revalleInvoiceClassification.findUnique({
      where: { envelopeId: entire.id },
      select: { isInvoice: true },
    }),
  ]);

  return {
    envelope: {
      id: entire.id,
      secondaryId: entire.secondaryId,
      title: entire.title,
      status: entire.status,
      createdAt: entire.createdAt,
      updatedAt: entire.updatedAt,
      completedAt: entire.completedAt,
      deletedAt: entire.deletedAt,
      userId: entire.userId,
      recipients: entire.recipients.map((recipient) => ({
        id: recipient.id,
        name: recipient.name,
        email: recipient.email,
        role: recipient.role,
        sendStatus: recipient.sendStatus,
        readStatus: recipient.readStatus,
        signingStatus: recipient.signingStatus,
        signingOrder: recipient.signingOrder,
        signedAt: recipient.signedAt,
        fields: showValues
          ? recipient.fields.map((field) => ({
              id: field.id,
              type: field.type,
              inserted: field.inserted,
              customText: field.customText,
              signature: field.signature && {
                typedSignature: field.signature.typedSignature,
                signatureImageAsBase64: field.signature.signatureImageAsBase64,
              },
            }))
          : [],
      })),
    },
    content: {
      canView: canViewAllContent(standing),
      items,
      /** A nota fiscal continua abrindo para o admin na página dela (regras da v.26). */
      invoiceHref: invoice?.isInvoice === RevalleInvoiceStatus.YES ? invoiceViewPath(entire.id) : null,
    },
  };
};

/**
 * O histórico do documento sem o que foi escrito ou desenhado nos campos, para quem não vê o conteúdo. O evento continua
 * lá (quem preencheu, quando e de onde). `ADMIN` (painel): esconde de quem não alcança o documento pelo caminho comum.
 * `TEAM` (rotas do time, que já conferiram o acesso): só de quem passou pela permissão; para todo o resto, nada muda.
 */
export const hideAuditLogContent = async ({
  userId,
  envelope,
  auditLogs,
  view,
}: {
  userId: number;
  envelope: { id: string; teamId: number };
  auditLogs: TDocumentAuditLog[];
  view: 'ADMIN' | 'TEAM';
}): Promise<TDocumentAuditLog[]> => {
  const access = await getRevalleEnvelopeAccess({ userId, envelopeId: envelope.id, teamId: envelope.teamId });

  if (view === 'TEAM' ? access !== 'PERMISSION' : access === 'REGULAR') {
    return auditLogs;
  }

  return auditLogs.map((auditLog) => {
    if (
      auditLog.type === DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_INSERTED ||
      auditLog.type === DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_PREFILLED
    ) {
      return {
        ...auditLog,
        data: { ...auditLog.data, field: { ...auditLog.data.field, data: '' } },
      } as TDocumentAuditLog;
    }

    return auditLog;
  });
};

/**
 * O PDF de um arquivo do documento, para quem tem a permissão "Ver o conteúdo de todos os documentos" (senão 403, antes de
 * olhar se o documento existe). Só leitura: a versão assinada quando houver, sem link nem token de assinatura. Registra
 * quem, o quê, quando e o IP ANTES de ler o arquivo: se o registro falhar, lança e nada sai. `null`: não existe.
 */
export const openAdminDocumentContent = async ({
  userId,
  envelopeId,
  envelopeItemId,
  kind,
  requestMetadata,
}: {
  userId: number;
  envelopeId: string;
  envelopeItemId: string;
  kind: 'VIEW' | 'DOWNLOAD';
  requestMetadata: RequestMetadata;
}): Promise<{ title: string; isSigned: boolean; bytes: Uint8Array } | null> => {
  if (!canViewAllContent(await getContentStanding(userId))) {
    throw contentForbiddenError();
  }

  const item = await prisma.envelopeItem.findFirst({
    where: { id: envelopeItemId, envelopeId, envelope: { type: EnvelopeType.DOCUMENT } },
    select: {
      title: true,
      documentDataId: true,
      envelope: { select: { status: true } },
    },
  });

  if (!item) {
    return null;
  }

  await recordContentEvent({ kind, actorId: userId, envelopeId, envelopeItemId, requestMetadata });

  const documentData = await prisma.documentData.findUnique({
    where: { id: item.documentDataId },
    select: { type: true, data: true },
  });

  if (!documentData) {
    return null;
  }

  return {
    title: item.title,
    isSigned: item.envelope.status === 'COMPLETED',
    bytes: await getFileServerSide(documentData),
  };
};
