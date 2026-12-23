import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { openFormSignedDocument } from '@documenso/lib/server-only/revalle/forms/results';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/formularios.$id_.assinado.$responseId';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.57): "Ver assinado" nos resultados de um termo com assinatura: o PDF selado da resposta, aberto na aba.
 * Quem criou o formulário ou o admin; o documento tem de estar concluído. Cada abertura fica em "Acessos ao conteúdo".
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para ver o documento.', 401);
  }

  try {
    const file = await openFormSignedDocument({
      userId: user.id,
      formId: params.id,
      responseId: params.responseId,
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
      return text('Só quem cria formulários ou o administrador usa esta página.', 403);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return text('Não encontrado.', 404);
    }

    console.error('REVALLE_FORM_SIGNED_VIEW_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível abrir o documento. Tente de novo.', 500);
  }
}
