import { normalizeCollaboratorEmail } from '@documenso/lib/revalle/collaborator-contract';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { MailPlusIcon } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';

import { errorMessage } from './contract-ui';

// REVALLE (v.49): "Trocar e-mail" de uma pessoa do contrato (admin ou time que acompanha): o convite sai para o e-mail
// novo e o link mandado ao antigo para de funcionar. A troca fica no "Ver histórico".

export const ChangeEmailButton = ({
  contractId,
  queueId,
  name,
  email,
  disabled,
  className,
  onChanged,
}: {
  contractId: string;
  queueId: string;
  name: string;
  email: string;
  disabled?: boolean;
  className?: string;
  onChanged: () => Promise<void>;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const change = trpc.revalle.collaboratorContract.page.changeEmail.useMutation({
    meta: { doNotInvalidateQueryOnMutation: true },
  });

  const newEmail = normalizeCollaboratorEmail(value);
  const isSame = newEmail !== null && newEmail === email.trim().toLowerCase();
  const inputError = !touched
    ? null
    : !newEmail
      ? t`Digite um e-mail válido.`
      : isSame
        ? t`Este já é o e-mail da pessoa.`
        : null;

  const onOpen = () => {
    setValue('');
    setTouched(false);
    setOpen(true);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);

    if (!newEmail || isSame) {
      return;
    }

    try {
      const result = await change.mutateAsync({ contractId, queueId, email: newEmail });

      setOpen(false);
      toast(
        result.sent
          ? { title: t`E-mail trocado e convite enviado`, description: newEmail, duration: 5000 }
          : {
              title: t`E-mail trocado, mas o convite não saiu agora`,
              description: t`O RevSign tenta de novo sozinho. Se não chegar, use "Reenviar" mais tarde.`,
              variant: 'destructive',
              duration: 8000,
            },
      );
      await onChanged();
    } catch (err) {
      toast({
        title: t`Não foi possível trocar o e-mail`,
        description: errorMessage(err, t`Tente de novo.`),
        variant: 'destructive',
      });
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className={className}
        disabled={disabled}
        aria-label={t`Trocar e-mail de ${name || email}`}
        onClick={onOpen}
        data-testid="row-change-email"
      >
        <MailPlusIcon className="mr-1.5 h-4 w-4" aria-hidden />
        <Trans>Trocar e-mail</Trans>
      </Button>

      <Dialog open={open} onOpenChange={(next) => !change.isPending && setOpen(next)}>
        <DialogContent data-testid="change-email-dialog">
          <form onSubmit={(event) => void onSubmit(event)} noValidate>
            <fieldset disabled={change.isPending} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>
                  <Trans>Trocar e-mail</Trans>
                </DialogTitle>
                <DialogDescription>
                  <Trans>
                    O convite sai agora para o e-mail novo, e o link mandado ao e-mail antigo para de funcionar. A troca
                    fica no histórico da pessoa, com quem trocou e quando.
                  </Trans>
                </DialogDescription>
              </DialogHeader>

              <div className="text-sm">
                <p className="font-semibold">{name || '—'}</p>
                <p className="break-all text-muted-foreground">
                  <Trans>E-mail atual: {email}</Trans>
                </p>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor={inputId}>
                  <Trans>E-mail novo</Trans>
                </Label>
                <Input
                  id={inputId}
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  autoFocus
                  maxLength={254}
                  value={value}
                  placeholder={t`nome@exemplo.com`}
                  aria-invalid={inputError !== null}
                  onChange={(event) => setValue(event.target.value)}
                  onBlur={() => setTouched(value.trim().length > 0)}
                  data-testid="change-email-input"
                />
                {inputError && (
                  <p className="text-destructive text-xs" role="alert">
                    {inputError}
                  </p>
                )}
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  <Trans>Voltar</Trans>
                </Button>
                <Button type="submit" loading={change.isPending} data-testid="change-email-confirm">
                  <Trans>Trocar e enviar</Trans>
                </Button>
              </DialogFooter>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
