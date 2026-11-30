import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { isUnitChoiceExemptPath, UNIT_CHOICE_PATH } from '@documenso/lib/revalle/unit-choice';
import { mustConfirmUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/gate';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { type MiddlewareFunction, redirect } from 'react-router';

/**
 * REVALLE (v.27, Task 3): portão da tela "Suas unidades" no layout logado. Conta de e-mail da empresa que ainda não
 * confirmou as unidades vai para a tela em qualquer página logada, menos a Caixa de entrada, a própria tela e (para o
 * admin do sistema) o `/admin`. Assinatura, sair e `/api/*` nem passam por aqui. Fica no middleware, como o
 * `authenticatedMiddleware`, para valer também na navegação pelo navegador (pedido `.data`), com o layout sem
 * recarregar. Conta de fora da empresa nunca é levada à tela.
 */
export const unitChoiceMiddleware: MiddlewareFunction = async ({ request }, next) => {
  const { user } = await getOptionalSession(request);

  if (!user) {
    return next();
  }

  const { pathname } = new URL(request.url);

  if (isUnitChoiceExemptPath(pathname, { isAdmin: isAdmin(user) })) {
    return next();
  }

  if (await mustConfirmUnitChoice({ userId: user.id, email: user.email })) {
    throw redirect(UNIT_CHOICE_PATH);
  }

  return next();
};
