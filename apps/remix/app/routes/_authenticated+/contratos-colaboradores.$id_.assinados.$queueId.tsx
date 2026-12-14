import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { openCollaboratorSignedDocument } from '@documenso/lib/server-only/revalle/collaborator-contract/signed-documents';
import { TRACKING_FORBIDDEN_MESSAGE } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/contratos-colaboradores.$id_.assinados.$queueId';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.45): "Ver assinado" na página do contrato para colaboradores: o PDF selado de uma pessoa, aberto na aba. O
 * admin ou quem está num time que acompanha o contrato (senão 403); a pessoa tem de ser deste contrato e o documento dela
 * estar concluído (senão 404). Cada abertura fica em "Acessos ao conteúdo" antes de o arquivo ser lido; nunca fica no
 * cache. Fora do layout da página do contrato (`$id_`): é só o arquivo.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para ver o documento.', 401);
  }

  try {
    const file = await openCollaboratorSignedDocument({
      userId: user.id,
      contractId: params.id,
      queueId: params.queueId,
      requestMetadata: extractRequestMetadata(request),
    });

    return new Response(file.bytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(file.bytes.byteLength),
        'Content-Disposition': contentDisposition(file.fileName, { type: 'inline' }),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.FORBIDDEN) {
      return text(TRACKING_FORBIDDEN_MESSAGE, 403);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return text('Não encontrado.', 404);
    }

    // Só o tipo do erro: nada do documento nem da pessoa.
    console.error('REVALLE_SIGNED_VIEW_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível abrir o documento. Tente de novo.', 500);
  }
}
