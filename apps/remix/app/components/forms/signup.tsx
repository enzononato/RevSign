import { authClient } from '@documenso/auth/client';
import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import {
  NEXT_PUBLIC_IMPRINT_URL,
  NEXT_PUBLIC_PRIVACY_POLICY_URL,
  NEXT_PUBLIC_TERMS_OF_SERVICE_URL,
} from '@documenso/lib/constants/app';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { rememberSigningReturnTo } from '@documenso/lib/revalle/account-required/return-to'; // REVALLE:
import { parseBirthDateInput } from '@documenso/lib/revalle/birth-date';
import { isValidCpf } from '@documenso/lib/revalle/cpf';
import { formatBirthDateInput, formatCpfInput } from '@documenso/lib/revalle/input-masks';
import { isSignupIdentityFormValid } from '@documenso/lib/revalle/signup-identity';
import { rememberUnverifiedEmail } from '@documenso/lib/revalle/unverified-email'; // REVALLE: v.56
import { ZNameSchema } from '@documenso/lib/types/name';
import { env } from '@documenso/lib/utils/env';
import { zEmail } from '@documenso/lib/utils/zod';
import { ZPasswordSchema } from '@documenso/trpc/server/auth-router/schema';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { PasswordInput } from '@documenso/ui/primitives/password-input';
import { SignaturePadDialog } from '@documenso/ui/primitives/signature-pad/signature-pad-dialog';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { Turnstile } from '@marsidev/react-turnstile';
import type { ReactNode } from 'react';
import { Fragment, useEffect, useMemo, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { FaIdCardClip } from 'react-icons/fa6';
import { FcGoogle } from 'react-icons/fc';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';

// REVALLE: CPF e data de nascimento (Fase 7). Os dois vazios vão ao servidor, que decide: só o e-mail do
// administrador se cadastra sem CPF (v.73); os demais recebem SIGNUP_IDENTITY_REQUIRED. Preenchido, o campo precisa estar
// certo, e um preenchido sem o outro também é barrado aqui.
export const createSignUpFormSchema = (identityRequired: boolean) =>
  z
    .object({
      name: ZNameSchema,
      email: zEmail().min(1),
      password: ZPasswordSchema,
      signature: z.string().min(1, { message: msg`We need your signature to sign documents`.id }),
      revalleCpf: z.string(),
      revalleBirthDate: z.string(),
    })
    .refine(
      (data) => {
        const { name, email, password } = data;
        return !password.includes(name) && !password.includes(email.split('@')[0]);
      },
      {
        message: msg`Password should not be common or based on personal information`.id,
        path: ['password'],
      },
    )
    .superRefine((data, ctx) => {
      const identity = { cpf: data.revalleCpf.trim(), birthDate: data.revalleBirthDate.trim() };

      if (!identityRequired || (!identity.cpf && !identity.birthDate) || isSignupIdentityFormValid(identity)) {
        return;
      }

      if (!isValidCpf(identity.cpf)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg`Informe um CPF válido.`.id, path: ['revalleCpf'] });
      }

      if (!parseBirthDateInput(identity.birthDate)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: msg`Informe a data de nascimento no formato dd/mm/aaaa.`.id,
          path: ['revalleBirthDate'],
        });
      }
    });

export const SIGNUP_ERROR_MESSAGES: Record<string, MessageDescriptor> = {
  SIGNUP_DISABLED: msg`Signup is currently disabled or not available for your email domain.`,
  SIGNUP_DISPOSABLE_EMAIL: msg`Disposable email addresses are not allowed. Please sign up with a permanent email address.`,
  [AppErrorCode.ALREADY_EXISTS]: msg`We were unable to create your account. If you already have an account, try signing in instead.`,
  [AppErrorCode.INVALID_REQUEST]: msg`We were unable to create your account. Please review the information you provided and try again.`,
  // REVALLE: cadastro só para colaborador (Fase 7). O "criar conta" da página de conclusão usa este mesmo mapa.
  SIGNUP_IDENTITY_REQUIRED: msg`Para criar a conta, informe o CPF e a data de nascimento na página de cadastro.`,
  SIGNUP_IDENTITY_INVALID: msg`CPF ou data de nascimento não conferem com o cadastro de colaboradores.`,
  SIGNUP_IDENTITY_CONFLICT: msg`Este CPF já está vinculado a outro e-mail. Fale com o administrador.`,
  SIGNUP_IDENTITY_UNAVAILABLE: msg`Não foi possível conferir seus dados agora. Tente de novo em alguns minutos.`,
  SIGNUP_IDENTITY_LIMITED: msg`Muitas tentativas com este CPF. Tente de novo amanhã ou fale com o administrador.`,
  // REVALLE (v.56): cadastro de novo com o e-mail de uma conta que ainda não confirmou o e-mail.
  SIGNUP_RESTART_IDENTITY_REQUIRED: msg`Este e-mail já tem um cadastro esperando confirmação. Para recomeçar, informe o CPF e a data de nascimento.`,
  SIGNUP_RESTART_MISMATCH: msg`Este e-mail já tem um cadastro esperando confirmação com outros dados. Fale com o TI.`,
  SIGNUP_RESTART_BLOCKED: msg`Este e-mail já tem um cadastro esperando confirmação. Entre com o e-mail e a senha para pedir outro e-mail de confirmação, ou fale com o TI.`,
};

export type TSignUpFormSchema = z.infer<ReturnType<typeof createSignUpFormSchema>>;

export type SignUpFormProps = {
  className?: string;
  initialEmail?: string;
  isEmailPasswordSignupEnabled?: boolean;
  isGoogleSignupEnabled?: boolean;
  isMicrosoftSignupEnabled?: boolean;
  isOidcSignupEnabled?: boolean;
  returnTo?: string;
  /** REVALLE: o cadastro pede CPF e data de nascimento (falso com a verificação de identidade desligada). */
  identityRequired?: boolean;
  /** REVALLE: vindo do link de assinatura, o e-mail do destinatário não muda (conta obrigatória). */
  emailLocked?: boolean;
  /** REVALLE: `/sign/<token>` já validado; depois da confirmação do e-mail a pessoa volta para lá. */
  signingReturnTo?: string;
};

export const SignUpForm = ({
  className,
  initialEmail,
  isEmailPasswordSignupEnabled = true,
  isGoogleSignupEnabled,
  isMicrosoftSignupEnabled,
  isOidcSignupEnabled,
  returnTo,
  identityRequired = false,
  emailLocked = false,
  signingReturnTo,
}: SignUpFormProps) => {
  const { _ } = useLingui();
  const { toast } = useToast();

  const analytics = useAnalytics();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const utmSrc = searchParams.get('utm_source') ?? null;

  const turnstileSiteKey = env('NEXT_PUBLIC_TURNSTILE_SITE_KEY');
  const turnstileRef = useRef<TurnstileInstance>(null);

  const hasSocialAuthEnabled = isGoogleSignupEnabled || isMicrosoftSignupEnabled || isOidcSignupEnabled;

  // REVALLE: a página não sabe qual é o e-mail do administrador (não vai para o navegador); o servidor decide
  const signUpFormSchema = useMemo(() => createSignUpFormSchema(identityRequired), [identityRequired]);

  const form = useForm<TSignUpFormSchema>({
    values: {
      name: '',
      email: initialEmail ?? '',
      password: '',
      signature: '',
      revalleCpf: '',
      revalleBirthDate: '',
    },
    mode: 'onChange',
    resolver: zodResolver(signUpFormSchema),
  });

  const isSubmitting = form.formState.isSubmitting;

  // REVALLE: CPF e data se validam juntos (os dois vazios valem). Ao mudar um, o erro que já estava no outro é refeito,
  // para não sobrar um aviso velho; o erro novo do outro só aparece ao tocar nele ou ao enviar.
  const refreshIdentityError = (name: 'revalleCpf' | 'revalleBirthDate') => {
    if (form.getFieldState(name).error) {
      void form.trigger(name);
    }
  };

  const legalLinks: { href: string | undefined; label: ReactNode }[] = [
    { href: NEXT_PUBLIC_TERMS_OF_SERVICE_URL(), label: <Trans>Terms of Service</Trans> },
    { href: NEXT_PUBLIC_PRIVACY_POLICY_URL(), label: <Trans>Privacy Policy</Trans> },
    { href: NEXT_PUBLIC_IMPRINT_URL(), label: <Trans>Imprint</Trans> },
  ];

  const availableLegalLinks = legalLinks.filter((link): link is { href: string; label: ReactNode } => !!link.href);

  const onFormSubmit = async ({
    name,
    email,
    password,
    signature,
    revalleCpf,
    revalleBirthDate,
  }: TSignUpFormSchema) => {
    try {
      let token: string | undefined;

      if (turnstileSiteKey) {
        token = await turnstileRef.current?.getResponsePromise(3000).catch((_err) => undefined);

        if (!token) {
          toast({
            title: _(msg`Human verification required`),
            description: _(msg`Please complete the CAPTCHA challenge before signing in.`),
            variant: 'destructive',
          });

          return;
        }
      }

      await authClient.emailPassword.signUp({
        name,
        email,
        password,
        signature,
        captchaToken: token ?? undefined,
        revalleCpf: identityRequired ? revalleCpf : undefined,
        revalleBirthDate: identityRequired ? revalleBirthDate : undefined,
      });

      // REVALLE (v.56): a página de confirmação abre com o e-mail preenchido no "Reenviar".
      rememberUnverifiedEmail(email);

      // REVALLE: vindo do link de assinatura, a conta só vale depois de confirmar o e-mail: a página de confirmação
      // guarda a volta para o documento (o link de confirmação abre a página que leva de volta a ele).
      if (signingReturnTo) {
        rememberSigningReturnTo(signingReturnTo);

        await navigate(`/unverified-account?returnTo=${encodeURIComponent(signingReturnTo)}`);
      } else {
        await navigate(returnTo ? returnTo : '/unverified-account');
      }

      toast({
        title: _(msg`Registration Successful`),
        description: _(
          msg`You have successfully registered. Please verify your account by clicking on the link you received in the email.`,
        ),
        duration: 5000,
      });

      analytics.capture('App: User Sign Up', {
        email,
        timestamp: new Date().toISOString(),
        custom_campaign_params: { src: utmSrc },
      });
    } catch (err) {
      const error = AppError.parseError(err);

      const errorMessage = SIGNUP_ERROR_MESSAGES[error.code] ?? SIGNUP_ERROR_MESSAGES.INVALID_REQUEST;

      toast({
        title: _(msg`An error occurred`),
        // REVALLE (v.73): no conflito de CPF, o servidor diz (mascarado) com que e-mail a pessoa já está.
        description: error.code === 'SIGNUP_IDENTITY_CONFLICT' && error.message ? error.message : _(errorMessage),
        variant: 'destructive',
      });

      turnstileRef.current?.reset();
    }
  };

  const onSignUpWithGoogleClick = async () => {
    try {
      await authClient.google.signIn();
    } catch {
      toast({
        title: _(msg`An unknown error occurred`),
        description: _(msg`We encountered an unknown error while attempting to sign you Up. Please try again later.`),
        variant: 'destructive',
      });
    }
  };

  const onSignUpWithMicrosoftClick = async () => {
    try {
      await authClient.microsoft.signIn();
    } catch {
      toast({
        title: _(msg`An unknown error occurred`),
        description: _(msg`We encountered an unknown error while attempting to sign you Up. Please try again later.`),
        variant: 'destructive',
      });
    }
  };

  const onSignUpWithOIDCClick = async () => {
    try {
      await authClient.oidc.signIn();
    } catch {
      toast({
        title: _(msg`An unknown error occurred`),
        description: _(msg`We encountered an unknown error while attempting to sign you Up. Please try again later.`),
        variant: 'destructive',
      });
    }
  };

  useEffect(() => {
    // REVALLE: e-mail travado (link de assinatura) não é trocado pelo #email=
    if (emailLocked) {
      return;
    }

    const hash = window.location.hash.slice(1);

    const params = new URLSearchParams(hash);

    const email = params.get('email');

    if (email) {
      form.setValue('email', email);
    }
  }, [form, emailLocked]);

  return (
    <div className={cn('flex justify-center', className)}>
      {/* REVALLE: sem o painel de divulgação do Documenso (perfil do fundador, "User profiles are here!") */}
      <div className="relative z-10 flex w-full flex-col">
        <div>
          <h1 className="text-[30px] leading-tight">
            <Trans>Create a new account</Trans>
          </h1>

          <p className="mt-2 text-muted-foreground text-xs md:text-sm">
            <Trans>
              Create your account and start using state-of-the-art document signing. Open and beautiful signing is
              within your grasp.
            </Trans>
          </p>
        </div>

        <div className="my-5" />

        <Form {...form}>
          <form className="flex w-full flex-1 flex-col gap-y-4" onSubmit={form.handleSubmit(onFormSubmit)}>
            <fieldset className="flex w-full flex-col gap-y-4" disabled={isSubmitting}>
              {isEmailPasswordSignupEnabled && (
                <>
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          <Trans>Full Name</Trans>
                        </FormLabel>
                        <FormControl>
                          <Input type="text" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          <Trans>Email Address</Trans>
                        </FormLabel>
                        <FormControl>
                          {/* REVALLE: e-mail do link de assinatura, sem edição */}
                          <Input type="email" {...field} readOnly={emailLocked} aria-readonly={emailLocked} />
                        </FormControl>
                        {emailLocked && (
                          <p className="text-muted-foreground text-xs md:text-sm">
                            <Trans>
                              Este é o e-mail que recebeu o documento. Depois de criar a conta, confirme o e-mail pelo
                              link que vamos enviar e você volta direto ao documento.
                            </Trans>
                          </p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* REVALLE: só colaborador cria conta (Fase 7); mesma máscara e mesmos rótulos do portão de assinatura */}
                  {identityRequired && (
                    <>
                      <p className="text-muted-foreground text-xs md:text-sm">
                        <Trans>Confirmamos seu CPF e sua data de nascimento no cadastro de colaboradores.</Trans>
                      </p>

                      <FormField
                        control={form.control}
                        name="revalleCpf"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              <Trans>CPF</Trans>
                            </FormLabel>
                            <FormControl>
                              <Input
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                placeholder="000.000.000-00"
                                {...field}
                                onChange={(event) => {
                                  field.onChange(formatCpfInput(event.target.value));
                                  refreshIdentityError('revalleBirthDate');
                                }}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="revalleBirthDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              <Trans>Data de nascimento</Trans>
                            </FormLabel>
                            <FormControl>
                              <Input
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                placeholder="dd/mm/aaaa"
                                {...field}
                                onChange={(event) => {
                                  field.onChange(formatBirthDateInput(event.target.value));
                                  refreshIdentityError('revalleCpf');
                                }}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </>
                  )}

                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          <Trans>Password</Trans>
                        </FormLabel>

                        <FormControl>
                          <PasswordInput {...field} />
                        </FormControl>

                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="signature"
                    render={({ field: { onChange, value } }) => (
                      <FormItem>
                        <FormLabel>
                          <Trans>Sign Here</Trans>
                        </FormLabel>
                        <FormControl>
                          <SignaturePadDialog
                            disabled={isSubmitting}
                            value={value}
                            onChange={(v) => onChange(v ?? '')}
                          />
                        </FormControl>

                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}

              {turnstileSiteKey && (
                <Turnstile
                  ref={turnstileRef}
                  siteKey={turnstileSiteKey}
                  options={{
                    size: 'flexible',
                    appearance: 'always',
                  }}
                />
              )}

              {hasSocialAuthEnabled && (
                <div className="relative flex items-center justify-center gap-x-4 py-2 text-xs uppercase">
                  <div className="h-px flex-1 bg-border" />
                  <span className="bg-transparent text-muted-foreground">
                    <Trans>Or</Trans>
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              )}

              {isGoogleSignupEnabled && (
                <Button
                  type="button"
                  size="lg"
                  variant={'outline'}
                  className="border bg-background text-muted-foreground"
                  disabled={isSubmitting}
                  onClick={onSignUpWithGoogleClick}
                >
                  <FcGoogle className="mr-2 h-5 w-5" />
                  <Trans>Sign Up with Google</Trans>
                </Button>
              )}

              {isMicrosoftSignupEnabled && (
                <Button
                  type="button"
                  size="lg"
                  variant={'outline'}
                  className="border bg-background text-muted-foreground"
                  disabled={isSubmitting}
                  onClick={onSignUpWithMicrosoftClick}
                >
                  <img className="mr-2 h-4 w-4" alt="Microsoft Logo" src={'/static/microsoft.svg'} />
                  <Trans>Sign Up with Microsoft</Trans>
                </Button>
              )}

              {isOidcSignupEnabled && (
                <Button
                  type="button"
                  size="lg"
                  variant={'outline'}
                  className="border bg-background text-muted-foreground"
                  disabled={isSubmitting}
                  onClick={onSignUpWithOIDCClick}
                >
                  <FaIdCardClip className="mr-2 h-5 w-5" />
                  <Trans>Sign Up with OIDC</Trans>
                </Button>
              )}

              <p className="mt-4 text-muted-foreground text-sm">
                <Trans>
                  Already have an account?{' '}
                  <Link
                    to={
                      signingReturnTo
                        ? `/signin?${new URLSearchParams({ email: form.getValues('email'), returnTo: signingReturnTo })}`
                        : '/signin'
                    } // REVALLE: vindo do link de assinatura, entrar volta ao documento
                    className="text-brand-text duration-200 hover:opacity-70"
                  >
                    Sign in instead
                  </Link>
                </Trans>
              </p>
            </fieldset>

            {isEmailPasswordSignupEnabled && (
              <Button loading={form.formState.isSubmitting} type="submit" size="lg" className="mt-6 w-full">
                <Trans>Create account</Trans>
              </Button>
            )}
          </form>
        </Form>
        {availableLegalLinks.length > 0 && (
          <p className="mt-6 text-muted-foreground text-xs">
            <Trans>
              By proceeding, you agree to our{' '}
              {availableLegalLinks.map((link, index) => (
                <Fragment key={link.href}>
                  {index > 0 && (
                    <>
                      {' '}
                      <Trans>and</Trans>{' '}
                    </>
                  )}
                  <Link
                    to={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-text duration-200 hover:opacity-70"
                  >
                    {link.label}
                  </Link>
                </Fragment>
              ))}
              .
            </Trans>
          </p>
        )}
      </div>
    </div>
  );
};
