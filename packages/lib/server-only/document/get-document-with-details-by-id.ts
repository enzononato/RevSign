import { EnvelopeType } from '@prisma/client';

import type { RequestMetadata } from '../../universal/extract-request-metadata'; // REVALLE: v.33
import { type EnvelopeIdOptions, mapSecondaryIdToDocumentId } from '../../utils/envelope';
import { getEnvelopeById } from '../envelope/get-envelope-by-id';
import { recordPermissionAccess } from '../revalle/content/team-access'; // REVALLE: v.33

export type GetDocumentWithDetailsByIdOptions = {
  id: EnvelopeIdOptions;
  userId: number;
  teamId: number;
  revalleReadOnly?: boolean; // REVALLE: v.33, só a rota de leitura (os editores não abrem pela permissão)
  revalleRequestMetadata?: RequestMetadata; // REVALLE: v.33, o IP do registro de acesso ao conteúdo
};

export const getDocumentWithDetailsById = async ({
  id,
  userId,
  teamId,
  revalleRequestMetadata, // REVALLE: v.33
  revalleReadOnly, // REVALLE: v.33
}: GetDocumentWithDetailsByIdOptions) => {
  const envelope = await getEnvelopeById({
    id,
    type: EnvelopeType.DOCUMENT,
    userId,
    teamId,
    revalleReadOnly, // REVALLE: v.33
  });

  // REVALLE: (v.33) a resposta leva o PDF (guardado no banco): quem só o alcança pela permissão de ver o conteúdo fica
  // registrado; se o registro falhar, nada sai.
  await recordPermissionAccess({
    userId,
    envelopeId: envelope.id,
    teamId: envelope.teamId,
    envelopeItemId: envelope.envelopeItems[0]?.id,
    kind: 'VIEW',
    requestMetadata: revalleRequestMetadata,
  });

  const legacyDocumentId = mapSecondaryIdToDocumentId(envelope.secondaryId);

  const firstDocumentData = envelope.envelopeItems[0].documentData;

  if (!firstDocumentData) {
    throw new Error('Document data not found');
  }

  return {
    ...envelope,
    envelopeId: envelope.id,
    internalVersion: envelope.internalVersion,
    documentData: {
      ...firstDocumentData,
      envelopeItemId: envelope.envelopeItems[0].id,
    },
    id: legacyDocumentId,
    fields: envelope.fields.map((field) => ({
      ...field,
      documentId: legacyDocumentId,
      templateId: null,
    })),
    user: {
      id: envelope.userId,
      name: envelope.user.name,
      email: envelope.user.email,
    },
    team: {
      id: envelope.teamId,
      url: envelope.team.url,
    },
    recipients: envelope.recipients.map((recipient) => ({
      ...recipient,
      documentId: legacyDocumentId,
      templateId: null,
    })),
    documentDataId: firstDocumentData.id,
    documentMeta: {
      ...envelope.documentMeta,
      documentId: legacyDocumentId,
      password: null,
    },
    envelopeItems: envelope.envelopeItems.map((envelopeItem) => ({
      ...envelopeItem,
    })),
  };
};
