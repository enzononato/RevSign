import { authClient } from '@documenso/auth/client';
import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';

import { GateError } from '../signing-gate/gate-error';
import { maskBirthDate, maskCpf } from '../signing-gate/masks';

/**
 * REVALLE (v.52): o formulário da tela "Confirme seus dados" (conta marcada em "E-mail mudou de dono"). Deu certo: carga
 * inteira da página inicial, para o layout ler o portão de novo (a tela "Suas unidades" vem em seguida).
 */
export const OwnerCheckForm = () => {
  const { t } = useLingui();
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDone, setIsDone] = useState(false);

  const { mutateAsync, isPending } = trpc.revalle.ownerCheck.confirm.useMutation();

  const isComplete = cpf.replace(/\D/g, '').length === 11 && birthDate.replace(/\D/g, '').length === 8;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!isComplete) {
      return;
    }

    setError(null);

    try {
      await mutateAsync({ cpf, birthDate });
      setIsDone(true);
      window.location.assign('/');
    } catch (caught) {
      setError(AppError.parseError(caught).userMessage ?? t`Não foi possível confirmar agora. Tente de novo.`);
      setBirthDate('');
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="owner-check-cpf" className="font-semibold text-[14.5px]">
          <Trans>CPF</Trans>
        </Label>
        <Input
          id="owner-check-cpf"
          name="cpf"
          className="h-12 text-base tabular-nums"
          inputMode="numeric"
          autoComplete="off"
          placeholder="000.000.000-00"
          aria-invalid={!!error}
          aria-describedby={error ? 'owner-check-error' : undefined}
          value={cpf}
          onChange={(event) => setCpf(maskCpf(event.target.value))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="owner-check-birth-date" className="font-semibold text-[14.5px]">
          <Trans>Data de nascimento</Trans>
        </Label>
        <Input
          id="owner-check-birth-date"
          name="birthDate"
          className="h-12 text-base tabular-nums"
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/aaaa"
          aria-invalid={!!error}
          aria-describedby={error ? 'owner-check-error' : undefined}
          value={birthDate}
          onChange={(event) => setBirthDate(maskBirthDate(event.target.value))}
        />
      </div>

      {error && <GateError id="owner-check-error">{error}</GateError>}

      <Button type="submit" size="lg" className="mt-1 w-full" disabled={!isComplete} loading={isPending || isDone}>
        <Trans>Confirmar</Trans>
      </Button>

      <Button
        type="button"
        variant="ghost"
        className="w-full"
        onClick={() => void authClient.signOut({ redirectPath: '/signin' })}
      >
        <Trans>Não é você? Sair</Trans>
      </Button>
    </form>
  );
};
