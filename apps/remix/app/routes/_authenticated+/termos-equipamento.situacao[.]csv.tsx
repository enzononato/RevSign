import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import type {
  PatrimonioTermoKindFilter,
  PatrimonioTermoStatusFilter,
} from '@documenso/lib/revalle/patrimonio/termos-page';
import { exportPatrimonioTermosCsv } from '@documenso/lib/server-only/revalle/patrimonio/termos-page';
import { PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE } from '@documenso/lib/server-only/revalle/patrimonio/viewer-access';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/termos-equipamento.situacao[.]csv';

const STATUSES = ['PENDING', 'SIGNED', 'REJECTED', 'CANCELLED', 'EXPIRED'];

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.51): "Baixar situação" em Termos de equipamento: a planilha com os filtros da tela (?tipo=&situacao=&q=).
 * O admin ou quem está num time liberado (senão 403). Sem CPF.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para baixar a planilha.', 401);
  }

  const url = new URL(request.url);
  const tipo = url.searchParams.get('tipo');
  const situacao = url.searchParams.get('situacao');

  const kind: PatrimonioTermoKindFilter = tipo === 'ENTREGA' || tipo === 'DEVOLUCAO' ? tipo : 'ALL';
  const status = (situacao && STATUSES.includes(situacao) ? situacao : 'ALL') as PatrimonioTermoStatusFilter;
  const query = url.searchParams.get('q')?.slice(0, 200) ?? null;

  try {
    const { csv, fileName } = await exportPatrimonioTermosCsv({ userId: user.id, kind, status, query });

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
      return text(PATRIMONIO_VIEWER_FORBIDDEN_MESSAGE, 403);
    }

    console.error('REVALLE_TERMOS_CSV_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível gerar a planilha. Tente de novo.', 500);
  }
}
