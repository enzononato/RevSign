import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { getInvoiceLaunchProof } from '@documenso/lib/server-only/revalle/finance/invoice-view';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/notas-fiscais.$envelopeId.prova.$proofId';

const notFound = () => new Response('Não encontrado.', { status: 404, headers: { 'Content-Type': 'text/plain' } });

/**
 * v.61: a imagem (PNG/JPG) ou o PDF que prova o lançamento da nota, só para quem abre a nota como Financeiro,
 * Contabilidade (das unidades dela) ou admin. O tipo é o detectado pelos bytes no envio; `nosniff` impede o navegador de
 * tratar o arquivo como outra coisa. Abre na aba (`inline`), com o nome que a pessoa mandou.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    return new Response('Entre no RevSign para ver a prova.', { status: 401 });
  }

  const proof = await getInvoiceLaunchProof({
    envelopeId: params.envelopeId,
    proofId: params.proofId,
    userId: user.id,
  }).catch((err) => {
    if (AppError.parseError(err).code === AppErrorCode.NOT_FOUND) {
      return null;
    }

    throw err;
  });

  if (!proof) {
    return notFound();
  }

  return new Response(proof.data, {
    headers: {
      'Content-Type': proof.mimeType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': contentDisposition(proof.fileName, { type: 'inline' }),
    },
  });
}
