import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { openPatrimonioSignedTermo } from '@documenso/lib/server-only/revalle/patrimonio/termos-page';
import { PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE } from '@documenso/lib/server-only/revalle/patrimonio/viewer-access';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/termos-equipamento.$termoId.assinado';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.51): "Ver assinado" em Termos de equipamento: o PDF selado do termo, aberto na aba. O admin ou quem está
 * num time liberado (senão 403); o termo tem de estar assinado (senão 404). Cada abertura fica em "Acessos ao conteúdo"
 * antes de o arquivo ser lido; nunca fica no cache.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para ver o documento.', 401);
  }

  try {
    const file = await openPatrimonioSignedTermo({
      userId: user.id,
      termoId: params.termoId,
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
      return text(PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE, 403);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return text('Não encontrado.', 404);
    }

    // Só o tipo do erro: nada do termo nem da pessoa.
    console.error('REVALLE_TERMO_SIGNED_VIEW_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível abrir o documento. Tente de novo.', 500);
  }
}
