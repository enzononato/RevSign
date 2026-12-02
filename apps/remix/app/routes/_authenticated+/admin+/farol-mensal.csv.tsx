import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { AppError } from '@documenso/lib/errors/app-error';
import { buildFarolCsv, farolCsvFileName } from '@documenso/lib/revalle/farol/csv';
import { isFarolMonth } from '@documenso/lib/revalle/farol/month';
import { FAROL_ALL_UNITS } from '@documenso/lib/revalle/farol/types';
import { releaseNotesOfMonth } from '@documenso/lib/revalle/release-notes';
import { getFarolView } from '@documenso/lib/server-only/revalle/farol/snapshot';
import { isAdmin } from '@documenso/lib/utils/is-admin';

import type { Route } from './+types/farol-mensal.csv';

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/**
 * REVALLE (v.30): planilha do farol mensal (`?mes=AAAA-MM&unidade=all|<id>`), só para o admin do sistema. Só contagens e
 * nomes de unidade e time; nada de dado de pessoa.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    return text('Entre no RevSign para exportar.', 401);
  }

  if (!isAdmin(user)) {
    return text('Só o administrador pode fazer isso.', 403);
  }

  const params = new URL(request.url).searchParams;
  const month = params.get('mes') ?? '';
  const unitKey = params.get('unidade') || FAROL_ALL_UNITS;

  if (!isFarolMonth(month) || unitKey.length > 64) {
    return text('Mês ou unidade inválidos.', 400);
  }

  try {
    const view = await getFarolView({ month, unitKey });

    if (view.state === 'future') {
      return text('Esse mês ainda não começou.', 400);
    }

    const csv = buildFarolCsv({
      month,
      state: view.state,
      data: view.data,
      previous: view.previous,
      generatedAt: view.snapshot?.generatedAt ?? null,
      releases: releaseNotesOfMonth(month),
    });

    const fileName = farolCsvFileName(month, unitKey === FAROL_ALL_UNITS ? null : view.data.unitName);

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return text(error.message || 'Não foi possível gerar a planilha.', error.code === 'NOT_FOUND' ? 404 : 400);
    }

    throw error;
  }
}
