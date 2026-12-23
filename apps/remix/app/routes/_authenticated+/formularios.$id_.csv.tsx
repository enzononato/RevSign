import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { buildFormResultsCsv } from '@documenso/lib/server-only/revalle/forms/results';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/formularios.$id_.csv';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.57): "Baixar planilha" de um formulário, com os filtros da tela (?unidade=&setor=&cargo=&q=). Quem criou o
 * formulário ou o admin (senão 403/404). CPF mascarado.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para baixar a planilha.', 401);
  }

  const url = new URL(request.url);
  const read = (name: string) => url.searchParams.get(name)?.slice(0, 200) || null;

  try {
    const { csv, fileName } = await buildFormResultsCsv({
      userId: user.id,
      formId: params.id,
      filters: { unit: read('unidade'), sector: read('setor'), position: read('cargo'), search: read('q') },
    });

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': contentDisposition(fileName),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.FORBIDDEN) {
      return text('Só quem cria formulários ou o administrador usa esta página.', 403);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return text('Formulário não encontrado.', 404);
    }

    console.error('REVALLE_FORM_CSV_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível gerar a planilha. Tente de novo.', 500);
  }
}
