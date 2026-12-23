import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { Switch } from '@documenso/ui/primitives/switch';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

/**
 * REVALLE (v.57): perfil "Criador de formulários" em Pessoas → Editar. Vale na hora (não espera o "Salvar"). Quem tem o
 * perfil vê a aba Formulários e só os formulários que criou; o administrador do sistema já vê todos.
 */
export const PersonFormCreator = ({
  userId,
  isFormCreator,
  isSystemAdmin,
}: {
  userId: number;
  isFormCreator: boolean;
  isSystemAdmin: boolean;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const [checked, setChecked] = useState(isFormCreator);
  const { mutateAsync: setCreator, isPending } = trpc.revalle.forms.setCreator.useMutation();

  useEffect(() => setChecked(isFormCreator), [isFormCreator]);

  const onChange = async (next: boolean) => {
    setChecked(next);

    try {
      await setCreator({ userId, isCreator: next });
      toast({ title: next ? t`Perfil de criador de formulários dado.` : t`Perfil de criador de formulários tirado.` });
      await utils.revalle.people.invalidate();
    } catch (error) {
      setChecked(!next);
      toast({
        title: AppError.parseError(error).userMessage ?? t`Não foi possível gravar. Tente de novo.`,
        variant: 'destructive',
      });
    }
  };

  return (
    <label
      htmlFor="person-form-creator"
      className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3"
      data-testid="person-form-creator"
    >
      <span>
        <span className="block font-semibold text-sm">
          <Trans>Criador de formulários</Trans>
        </span>
        <span className="block text-muted-foreground text-xs">
          {isSystemAdmin ? (
            <Trans>Administrador do sistema: já usa a aba Formulários e vê todos.</Trans>
          ) : (
            <Trans>Cria formulários e termos e vê só as respostas dos dele. Vale na hora.</Trans>
          )}
        </span>
      </span>
      <Switch
        id="person-form-creator"
        checked={isSystemAdmin || checked}
        disabled={isSystemAdmin || isPending}
        onCheckedChange={(next) => void onChange(next)}
      />
    </label>
  );
};
