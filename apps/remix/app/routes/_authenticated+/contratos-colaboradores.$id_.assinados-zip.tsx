import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { downloadCollaboratorSignedZip } from '@documenso/lib/server-only/revalle/collaborator-contract/signed-documents';
import { TRACKING_FORBIDDEN_MESSAGE } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/contratos-colaboradores.$id_.assinados-zip';

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * REVALLE (v.45): "Baixar assinados (.zip)" na página do contrato para colaboradores: os PDFs selados, uma pasta por
 * unidade (`<Unidade>/<Nome>.pdf`). `?unidade=<nome>` baixa só uma unidade; sem ela, todas. O admin ou quem está num
 * time que acompanha o contrato (senão 403); nenhum assinado no filtro, 404. O .zip sai em pedaços, um PDF por vez
 * (nunca inteiro na memória). O download fica em "Acessos ao conteúdo" antes de qualquer arquivo ser lido.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalNonEmbedSession(request);

  if (!user) {
    return text('Entre no RevSign para baixar os documentos.', 401);
  }

  const unit = new URL(request.url).searchParams.get('unidade')?.trim() || null;

  try {
    const zip = await downloadCollaboratorSignedZip({
      userId: user.id,
      contractId: params.id,
      unit,
      requestMetadata: extractRequestMetadata(request),
    });

    return new Response(zip.stream, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': contentDisposition(zip.fileName),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Revalle-File-Count': String(zip.fileCount),
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.FORBIDDEN) {
      return text(TRACKING_FORBIDDEN_MESSAGE, 403);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return text(error.message || 'Não encontrado.', 404);
    }

    console.error('REVALLE_SIGNED_ZIP_FAILED', error instanceof Error ? error.name : 'unknown');

    return text('Não foi possível baixar os assinados. Tente de novo.', 500);
  }
}
