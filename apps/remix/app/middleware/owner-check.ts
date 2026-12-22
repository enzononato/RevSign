import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { isOwnerCheckExemptPath, OWNER_CHECK_PATH } from '@documenso/lib/revalle/owner-check';
import { mustConfirmOwner } from '@documenso/lib/server-only/revalle/owner-check/owner-check';
import { type MiddlewareFunction, redirect } from 'react-router';

/**
 * REVALLE (v.52): portão da tela "Confirme seus dados" no layout logado. A conta marcada em "E-mail mudou de dono" vai
 * para a tela em qualquer página logada, menos a própria tela. Roda antes do portão de "Suas unidades". Assinatura, sair
 * e `/api/*` nem passam por aqui.
 */
export const ownerCheckMiddleware: MiddlewareFunction = async ({ request }, next) => {
  const { user } = await getOptionalSession(request);

  if (!user) {
    return next();
  }

  const { pathname } = new URL(request.url);

  if (isOwnerCheckExemptPath(pathname)) {
    return next();
  }

  if (await mustConfirmOwner(user.id)) {
    throw redirect(OWNER_CHECK_PATH);
  }

  return next();
};
