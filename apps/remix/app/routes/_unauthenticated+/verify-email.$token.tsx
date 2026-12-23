import { authClient } from '@documenso/auth/client';
import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { EMAIL_VERIFICATION_STATE } from '@documenso/lib/constants/email';
import { takeSigningReturnTo } from '@documenso/lib/revalle/account-required/return-to'; // REVALLE:
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { AlertTriangle, CheckCircle2, Loader, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, redirect, useNavigate } from 'react-router';
import { match } from 'ts-pattern';

import type { Route } from './+types/verify-email.$token';

export const loader = ({ params }: Route.LoaderArgs) => {
  const { token } = params;

  if (!token) {
    throw redirect('/verify-email');
  }

  return {
    token,
  };
};

export default function VerifyEmailPage({ loaderData }: Route.ComponentProps) {
  const { token } = loaderData;

  const { refreshSession } = useOptionalSession();
  const { _ } = useLingui();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [state, setState] = useState<keyof typeof EMAIL_VERIFICATION_STATE | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  // REVALLE: volta para o documento guardada no cadastro (conta obrigatória para o e-mail da empresa).
  const [signingReturnTo, setSigningReturnTo] = useState<string | null>(null);

  const verifyToken = async () => {
    setIsLoading(true);

    try {
      const response = await authClient.emailPassword.verifyEmail({
        token,
      });

      await refreshSession();

      // REVALLE: e-mail confirmado (a confirmação já entra na conta): volta direto ao documento que pediu a conta.
      const revalleReturnTo =
        response.state === EMAIL_VERIFICATION_STATE.VERIFIED ||
        response.state === EMAIL_VERIFICATION_STATE.ALREADY_VERIFIED
          ? takeSigningReturnTo()
          : null;

      if (revalleReturnTo && response.state === EMAIL_VERIFICATION_STATE.VERIFIED) {
        window.location.assign(revalleReturnTo);

        return;
      }

      setSigningReturnTo(revalleReturnTo);
      setState(response.state);
    } catch (err) {
      console.error(err);

      toast({
        title: _(msg`Something went wrong`),
        description: _(msg`We were unable to verify your email at this time.`),
      });

      await navigate('/verify-email');
    }

    setIsLoading(false);
  };

  useEffect(() => {
    void verifyToken();
  }, []);

  if (isLoading || state === null) {
    return (
      <div className="relative">
        <Loader className="h-8 w-8 animate-spin text-documenso" />
      </div>
    );
  }

  return match(state)
    .with(EMAIL_VERIFICATION_STATE.NOT_FOUND, () => (
      <div className="w-full">
        <div className="flex w-full flex-col">
          <div className="mb-4">
            <AlertTriangle className="h-10 w-10 text-yellow-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="text-[30px] leading-tight">
              <Trans>Something went wrong</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>
                We were unable to verify your email. If your email is not verified already, please try again.
              </Trans>
            </p>

            <Button className="mt-4" asChild>
              <Link to="/">
                <Trans>Go back home</Trans>
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.EXPIRED, () => (
      <div className="w-full">
        <div className="flex w-full flex-col">
          <div className="mb-4">
            <XCircle className="h-10 w-10 text-destructive" strokeWidth={2} />
          </div>

          <div>
            {/* REVALLE (v.56): link vencido (24 horas) ou trocado por um mais novo (cadastro recomeçado, e-mail
                reenviado). */}
            <h2 className="text-[30px] leading-tight">
              <Trans>Este link não vale mais</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>
                O link venceu ou foi trocado por um mais novo. Use o link do e-mail de confirmação mais recente (confira
                também o Spam). Se não encontrar, entre com seu e-mail e senha para pedir outro.
              </Trans>
            </p>

            <Button className="mt-4" asChild>
              <Link to="/">
                <Trans>Go back home</Trans>
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.VERIFIED, () => (
      <div className="w-full">
        <div className="flex w-full flex-col">
          <div className="mb-4">
            <CheckCircle2 className="h-10 w-10 text-green-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="text-[30px] leading-tight">
              <Trans>Email Confirmed!</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>Your email has been successfully confirmed! You can now use all features of Documenso.</Trans>
            </p>

            <Button className="mt-4" asChild>
              {/* REVALLE: volta ao documento quando a conta foi criada pelo link de assinatura */}
              <Link to={signingReturnTo ?? '/'}>
                {signingReturnTo ? <Trans>Ir para o documento</Trans> : <Trans>Continue</Trans>}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.ALREADY_VERIFIED, () => (
      <div className="w-full">
        <div className="flex w-full flex-col">
          <div className="mb-4">
            <CheckCircle2 className="h-10 w-10 text-green-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="text-[30px] leading-tight">
              <Trans>Email already confirmed</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>Your email has already been confirmed. You can now use all features of Documenso.</Trans>
            </p>

            <Button className="mt-4" asChild>
              {/* REVALLE: volta ao documento quando a conta foi criada pelo link de assinatura */}
              <Link to={signingReturnTo ?? '/'}>
                {signingReturnTo ? <Trans>Ir para o documento</Trans> : <Trans>Go back home</Trans>}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .exhaustive();
}
