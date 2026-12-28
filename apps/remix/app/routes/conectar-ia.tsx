import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { AppError } from '@documenso/lib/errors/app-error';
import { HELP_AI_CONSENT_PATH } from '@documenso/lib/revalle/help-ai/oauth';
import { OWNER_CHECK_PATH } from '@documenso/lib/revalle/owner-check';
import { UNIT_CHOICE_PATH } from '@documenso/lib/revalle/unit-choice';
import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { getHelpAiConsent } from '@documenso/lib/server-only/revalle/help-ai/consent';
import { helpAiConsentRateLimit } from '@documenso/lib/server-only/revalle/help-ai/rate-limits';
import { mustConfirmOwner } from '@documenso/lib/server-only/revalle/owner-check/owner-check';
import { mustConfirmUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/gate';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, redirect } from 'react-router';

import { OwnerCheckLayout } from '~/components/revalle/owner-check/owner-check-layout';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/conectar-ia';

export function meta() {
  return appMetaTags(msg`Conectar à Ajuda do RevSign`);
}

/**
 * REVALLE (v.67): a tela que autoriza o Claude ou o ChatGPT a ler a Ajuda (OAuth do servidor MCP). Fica fora do layout
 * logado para voltar para cá depois do login (`returnTo`); por isso repete aqui os portões dele: sessão normal (com o
 * segundo fator já feito, nunca a de embed), "Confirme seus dados" e "Suas unidades". Não abre dentro de outra página
 * (`security-headers.ts`). O "Autorizar" confere tudo de novo no servidor.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const { session, user } = await getOptionalSession(request);
  const pedido = new URL(request.url).searchParams.get('pedido') ?? '';
  // Só letras do base64url: o endereço passa inteiro pelo login.
  const safePedido = /^[A-Za-z0-9_-]{1,6000}$/.test(pedido) ? pedido : '';

  if (!session || session.isEmbed) {
    throw redirect(`/signin?returnTo=${encodeURIComponent(`${HELP_AI_CONSENT_PATH}?pedido=${safePedido}`)}`);
  }

  if (await mustConfirmOwner(user.id)) {
    throw redirect(OWNER_CHECK_PATH);
  }

  if (await mustConfirmUnitChoice({ userId: user.id, email: user.email })) {
    throw redirect(UNIT_CHOICE_PATH);
  }

  assertRateLimit(await helpAiConsentRateLimit.check({ ip: 'consent', identifier: `user:${user.id}` }));

  const view = await getHelpAiConsent({ userId: user.id, packed: safePedido });

  if (view.status === 'REDIRECT') {
    throw redirect(view.location);
  }

  return { view, pedido: safePedido, email: user.email };
}

const Message = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <div data-testid="help-ai-consent-message">
    <h1 className="text-[26px] leading-tight">{title}</h1>
    <p className="mt-3 text-muted-foreground leading-relaxed">{children}</p>
    <Button asChild className="mt-6 w-full">
      <Link to="/ajuda">
        <Trans>Abrir a Ajuda</Trans>
      </Link>
    </Button>
  </div>
);

export default function ConnectHelpAiPage({ loaderData }: Route.ComponentProps) {
  const { view, pedido, email } = loaderData;
  const { t } = useLingui();
  const [error, setError] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const { mutateAsync: answerConsent, isPending } = trpc.revalle.helpAi.answerConsent.useMutation();

  const onAnswer = async (approve: boolean) => {
    setError(null);

    try {
      const { location } = await answerConsent({ pedido, approve });

      setIsLeaving(true);
      window.location.assign(location);
    } catch (err) {
      setError(AppError.parseError(err).userMessage ?? t`Não foi possível continuar. Tente de novo.`);
    }
  };

  if (view.status === 'NO_ACCESS') {
    return (
      <OwnerCheckLayout>
        <Message title={<Trans>Você ainda não pode conectar</Trans>}>
          <Trans>
            Só administradores e quem tem o perfil "Usar a IA de ajuda" ligam o Claude ou o ChatGPT ao RevSign. Peça o
            perfil a um administrador. A Ajuda continua aberta para você no RevSign.
          </Trans>
        </Message>
      </OwnerCheckLayout>
    );
  }

  if (view.status === 'INVALID') {
    return (
      <OwnerCheckLayout>
        <Message title={<Trans>Pedido de conexão inválido</Trans>}>
          <Trans>
            Não reconhecemos o aplicativo que abriu esta tela. Só o Claude e o ChatGPT conectam. Volte ao aplicativo e
            tente de novo.
          </Trans>
        </Message>
      </OwnerCheckLayout>
    );
  }

  const isBusy = isPending || isLeaving;

  return (
    <OwnerCheckLayout>
      <div data-testid="help-ai-consent">
        <h1 className="text-[26px] leading-tight">
          <Trans>Conectar à Ajuda do RevSign</Trans>
        </h1>
        <p className="mt-3 leading-relaxed">
          <Trans>
            <strong>{view.clientName}</strong> quer ler a Ajuda do RevSign com a sua conta.
          </Trans>
        </p>

        <dl className="mt-4 space-y-2 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">
              <Trans>Sua conta</Trans>
            </dt>
            <dd className="min-w-0 break-all font-semibold">{email}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">
              <Trans>Aplicativo de</Trans>
            </dt>
            <dd className="font-semibold" data-testid="help-ai-consent-client">
              {view.clientHost}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">
              <Trans>Você volta para</Trans>
            </dt>
            <dd className="font-semibold" data-testid="help-ai-consent-redirect">
              {view.redirectHost}
            </dd>
          </div>
        </dl>

        <ul className="mt-4 space-y-2 text-sm">
          <li className="flex gap-2">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <Trans>Pode ler os artigos da Ajuda que você vê e as Novidades.</Trans>
          </li>
          <li className="flex gap-2">
            <XIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <Trans>Não vê documentos, notas fiscais, pessoas nem configurações, e não faz nada por você.</Trans>
          </li>
        </ul>

        {view.isLoopback && (
          <p
            className="mt-4 flex gap-2 rounded-lg border p-3 text-sm text-warning-text"
            data-testid="help-ai-consent-loopback"
          >
            <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <Trans>
              O pedido veio de um programa instalado neste computador. Só autorize se foi você que acabou de abrir a
              conexão.
            </Trans>
          </p>
        )}

        {error && (
          <p className="mt-4 text-destructive text-sm" role="alert">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2">
          <Button type="button" loading={isBusy} onClick={() => void onAnswer(true)}>
            <Trans>Autorizar</Trans>
          </Button>
          <Button type="button" variant="outline" disabled={isBusy} onClick={() => void onAnswer(false)}>
            <Trans>Cancelar</Trans>
          </Button>
        </div>

        <p className="mt-4 text-muted-foreground text-xs">
          <Trans>Para desligar depois, abra Ajuda no RevSign e clique em "Desconectar".</Trans>
        </p>
      </div>
    </OwnerCheckLayout>
  );
}
