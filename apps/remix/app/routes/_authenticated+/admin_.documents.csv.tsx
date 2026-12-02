import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import {
  ADMIN_DOCUMENT_EXPORT_LIMIT_MESSAGE,
  adminDocumentFiltersError,
  parseAdminDocumentParams,
} from '@documenso/lib/revalle/admin-documents/filters';
import { brasiliaToday } from '@documenso/lib/revalle/invoice/invoice-filters';
import { exportAdminDocumentsCsv } from '@documenso/lib/server-only/revalle/admin-documents/find';
import { isAdmin } from '@documenso/lib/utils/is-admin';

import type { Route } from './+types/admin_.documents.csv';

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** REVALLE (v.33): "Baixar a lista" de Admin → Documentos, com os filtros da URL. Só o admin do sistema; sem conteúdo. */
export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    return text('Entre no RevSign para exportar.', 401);
  }

  if (user.disabled || !isAdmin(user)) {
    return text('Só o administrador pode fazer isso.', 403);
  }

  const filters = parseAdminDocumentParams(new URL(request.url).searchParams);

  if (!filters.success) {
    return text('Filtro inválido.', 400);
  }

  const filtersError = adminDocumentFiltersError(filters.data);

  if (filtersError) {
    return text(filtersError, 400);
  }

  const csv = await exportAdminDocumentsCsv(filters.data);

  if (csv === null) {
    return text(ADMIN_DOCUMENT_EXPORT_LIMIT_MESSAGE, 400);
  }

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="documentos-${brasiliaToday()}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
