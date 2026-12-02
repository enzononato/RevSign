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
