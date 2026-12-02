import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { type MiddlewareFunction, redirect } from 'react-router';

export const adminMiddleware: MiddlewareFunction = async ({ request }, next) => {
  const { user } = await getOptionalSession(request);

  // REVALLE: (v.33) desativar a conta não encerra a sessão: o painel também não abre.
  if (!user || user.disabled || !isAdmin(user)) {
    throw redirect('/');
  }

  return next();
};
