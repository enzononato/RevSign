import { trpc } from '@documenso/trpc/react';
import type { TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, CircleIcon } from 'lucide-react';

const formatWhen = (value: Date | null) =>
  value
    ? new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Bahia',
      }).format(new Date(value))
    : '';

/** O motivo curto de uma falha do servidor de e-mail, pelo código do nodemailer. */
export const useSmtpFailureLabel = () => {
  const { t } = useLingui();

  return (code: string | null) => {
    switch (code) {
      case 'ETIMEDOUT':
      case 'ECONNECTION':
      case 'ESOCKET':
      case 'ECONNREFUSED':
      case 'ECONNRESET':
      case 'EDNS':
      case 'ENOTFOUND':
      case 'EAI_AGAIN':
        return t`o servidor de e-mail não respondeu`;
      case 'EAUTH':
        return t`o servidor de e-mail recusou a senha do RevSign`;
      case 'EENVELOPE':
        return t`o servidor de e-mail recusou o endereço`;
      case 'EMESSAGE':
        return t`o servidor de e-mail recusou a mensagem`;
      default:
        return t`erro no envio (${code ?? '?'})`;
    }
  };
};

const Step = ({ done, children }: { done: boolean; children: React.ReactNode }) => (
  <span className={done ? 'inline-flex items-center gap-1' : 'inline-flex items-center gap-1 text-muted-foreground'}>
    {done ? <CheckIcon className="h-3 w-3 text-green-600" /> : <CircleIcon className="h-2.5 w-2.5" />}
    {children}
  </span>
);

/**
 * REVALLE (v.56): a etapa do cadastro da pessoa na página Pessoas: cadastro feito → e-mail de confirmação (na fila,
 * enviado ou com falha) → e-mail confirmado → unidade e time → CPF vinculado. "Enviado" é o servidor de e-mail do
 * RevSign aceitar; não garante que chegou na caixa de entrada. Sem confirmar, tem o "Reenviar".
 */
export const PersonSignupStage = ({ person }: { person: TPerson }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const failureLabel = useSmtpFailureLabel();
  const utils = trpc.useUtils();
  const { mutateAsync: resend, isPending } = trpc.revalle.people.unconfirmed.resend.useMutation();

  const { signup, flags } = person;

  if (person.disabled) {
    return null;
  }

  const createdAt = formatWhen(signup.createdAt);

  if (signup.confirmedAt) {
    const hasUnitAndTeam = person.isCompany && !flags.noUnit && !flags.noTeam;

    return (
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" data-testid="person-signup-stage">
        <Step done>
          <Trans>E-mail confirmado</Trans>
        </Step>
        {person.isCompany && (
          <Step done={hasUnitAndTeam}>
            <Trans>Unidade e time</Trans>
          </Step>
        )}
        <Step done={person.hasCpfLink}>
          <Trans>CPF vinculado</Trans>
        </Step>
      </p>
    );
  }

  const onResend = async () => {
    try {
      const { result } = await resend({ userId: person.userId });

      toast({
        description:
          result === 'SENT'
            ? t`E-mail de confirmação na fila de envio.`
            : result === 'TOO_SOON'
              ? t`Um e-mail de confirmação saiu há menos de 2 minutos. Espere um pouco e tente de novo.`
              : t`Esta conta já foi confirmada ou desativada.`,
      });

      await Promise.all([utils.revalle.people.list.invalidate(), utils.revalle.people.unconfirmed.list.invalidate()]);
    } catch {
      toast({ variant: 'destructive', description: t`Não foi possível reenviar. Tente de novo.` });
    }
  };

  const sentAt = formatWhen(signup.lastSentAt);
  const failedAt = formatWhen(signup.failedAt);
  const retryAt = formatWhen(signup.retryAt);
  const reason = failureLabel(signup.failureCode);

  return (
    <div className="mt-2 flex flex-col gap-1 text-xs" data-testid="person-signup-stage">
      <p className="flex flex-wrap gap-x-3 gap-y-1">
        <Step done>
          <Trans>Cadastro feito em {createdAt}</Trans>
        </Step>
        <Step done={false}>
          <Trans>E-mail ainda não confirmado</Trans>
        </Step>
      </p>
      {signup.email === 'QUEUED' && (
        <p data-testid="person-signup-email" data-state="QUEUED">
          <Trans>E-mail de confirmação: na fila de envio.</Trans>
        </p>
      )}
      {signup.email === 'SENT' && (
        <p data-testid="person-signup-email" data-state="SENT">
          <Trans>
            E-mail de confirmação: enviado em {sentAt} (aceito pelo servidor de e-mail; não garante que chegou na caixa
            de entrada).
          </Trans>
        </p>
      )}
      {signup.email === 'FAILED' && (
        <p className="text-destructive" data-testid="person-signup-email" data-state="FAILED">
          {signup.retryAt ? (
            <Trans>
              E-mail de confirmação: falhou em {failedAt} ({reason}). Nova tentativa automática às {retryAt}.
            </Trans>
          ) : (
            <Trans>
              E-mail de confirmação: falhou em {failedAt} ({reason}).
            </Trans>
          )}
        </p>
      )}
      {signup.email === 'NONE' && (
        <p className="text-muted-foreground" data-testid="person-signup-email" data-state="NONE">
          <Trans>E-mail de confirmação: nenhum envio registrado.</Trans>
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-1 h-7 w-fit px-2 text-xs"
        onClick={() => void onResend()}
        loading={isPending}
        disabled={isPending}
        data-testid="person-signup-resend"
      >
        <Trans>Reenviar</Trans>
      </Button>
    </div>
  );
};
