import type { RevalleContentAccessKind } from '@prisma/client';

import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getRevalleEnvelopeAccess } from '../visibility/own-only';
import { recordContentEvent } from './log';
import { isContentControlled } from './permission';

/**
 * REVALLE (v.33): as rotas comuns (tela do time, arquivos, download, API) também entregam o conteúdo a quem tem a
 * permissão. Quando ela é o único motivo do acesso, a abertura é registrada antes de o arquivo sair; se o registro
 * falhar, lança e nada sai. Para todo o resto do mundo, não faz nada. Devolve se o acesso foi pela permissão.
 */
export const recordPermissionAccess = async ({
  userId,
  envelopeId,
  teamId,
  envelopeItemId,
  kind,
  requestMetadata,
}: {
  userId: number;
  envelopeId: string;
  teamId: number;
  envelopeItemId?: string;
  kind: RevalleContentAccessKind;
  requestMetadata: RequestMetadata | undefined;
}): Promise<boolean> => {
  if (!isContentControlled()) {
    return false;
  }

  if ((await getRevalleEnvelopeAccess({ userId, envelopeId, teamId })) !== 'PERMISSION') {
    return false;
  }

  await recordContentEvent({ kind, actorId: userId, envelopeId, envelopeItemId, requestMetadata });

  return true;
};

type SecretEnvelope = {
  id: string;
  teamId: number;
  qrToken: string | null;
  formValues: unknown;
  recipients: { token: string }[];
  fields: { customText: string }[];
};

/** O envelope sem tokens (de quem assina e o do QR) e sem valores de campo, só quando o acesso é pela permissão. */
export const hidePermissionSecrets = async <T extends SecretEnvelope>({
  userId,
  envelope,
}: {
  userId: number;
  envelope: T;
}): Promise<T> => {
  if (
    !isContentControlled() ||
    (await getRevalleEnvelopeAccess({ userId, envelopeId: envelope.id, teamId: envelope.teamId })) !== 'PERMISSION'
  ) {
    return envelope;
  }

  return {
    ...envelope,
    qrToken: null,
    formValues: null,
    recipients: envelope.recipients.map((recipient) => ({ ...recipient, token: '' })),
    fields: envelope.fields.map((field) => ({ ...field, customText: '' })),
  };
};
