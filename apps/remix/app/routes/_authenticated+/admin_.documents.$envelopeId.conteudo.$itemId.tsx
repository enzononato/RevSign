import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { CONTENT_FORBIDDEN_MESSAGE } from '@documenso/lib/revalle/content-access/rules';
import { openAdminDocumentContent } from '@documenso/lib/server-only/revalle/content/admin-document';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/admin_.documents.$envelopeId.conteudo.$itemId';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.33): "Ver o PDF" e "Baixar" (`?download=1`) de Admin → Documentos, só para quem tem a permissão "Ver o conteúdo
 * de todos os documentos" (senão 403, exista ou não o documento). Só leitura. Cada pedido é registrado antes de o arquivo
 * ser lido (nunca fica no cache, para a próxima abertura passar por aqui); se o registro falhar, o arquivo não abre. Fora
 * do layout do painel, para quem não é admin receber 403 em vez de ser levado à página inicial.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para ver o documento.', 401);
  }

  const isDownload = new URL(request.url).searchParams.get('download') === '1';

  try {
    const file = await openAdminDocumentContent({
      userId: user.id,
      envelopeId: params.envelopeId,
      envelopeItemId: params.itemId,
      kind: isDownload ? 'DOWNLOAD' : 'VIEW',
      requestMetadata: extractRequestMetadata(request),
    });

    if (!file) {
      return text('Não encontrado.', 404);
    }

    const fileName = `${file.title.replace(/\.pdf$/i, '')}${file.isSigned ? '_signed' : ''}.pdf`;

    return new Response(file.bytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(file.bytes.byteLength),
        'Content-Disposition': contentDisposition(fileName, { type: isDownload ? 'attachment' : 'inline' }),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.FORBIDDEN) {
      return text(CONTENT_FORBIDDEN_MESSAGE, 403);
    }

    // Só o tipo do erro: nada do documento nem da pessoa.
    console.error('REVALLE_CONTENT_OPEN_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível abrir o arquivo. Tente de novo.', 500);
  }
}
