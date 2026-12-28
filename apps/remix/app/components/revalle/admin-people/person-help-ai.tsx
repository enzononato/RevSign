import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { Switch } from '@documenso/ui/primitives/switch';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

/**
 * REVALLE (v.67): perfil "Usar a IA de ajuda" em Pessoas → Editar. Vale na hora (não espera o "Salvar"). Quem tem o
 * perfil liga o Claude ou o ChatGPT à Ajuda; o administrador do sistema já pode.
 */
export const PersonHelpAi = ({
  userId,
  isHelpAiUser,
  isSystemAdmin,
}: {
  userId: number;
  isHelpAiUser: boolean;
  isSystemAdmin: boolean;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const [checked, setChecked] = useState(isHelpAiUser);
  const { mutateAsync: setHelpAiUser, isPending } = trpc.revalle.helpAi.setUser.useMutation();

  useEffect(() => setChecked(isHelpAiUser), [isHelpAiUser]);

  const onChange = async (next: boolean) => {
    setChecked(next);

    try {
      await setHelpAiUser({ userId, enabled: next });
      toast({
        title: next
          ? t`Perfil "Usar a IA de ajuda" dado.`
          : t`Perfil "Usar a IA de ajuda" tirado. As conexões da pessoa foram cortadas.`,
      });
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
      htmlFor="person-help-ai"
      className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3"
      data-testid="person-help-ai"
    >
      <span>
        <span className="block font-semibold text-sm">
          <Trans>Usar a IA de ajuda</Trans>
        </span>
        <span className="block text-muted-foreground text-xs">
          {isSystemAdmin ? (
            <Trans>Administrador do sistema: já pode ligar o Claude ou o ChatGPT à Ajuda.</Trans>
          ) : (
            <Trans>Liga o Claude ou o ChatGPT à Ajuda do RevSign, só para ler o manual. Vale na hora.</Trans>
          )}
        </span>
      </span>
      <Switch
        id="person-help-ai"
        checked={isSystemAdmin || checked}
        disabled={isSystemAdmin || isPending}
        onCheckedChange={(next) => void onChange(next)}
      />
    </label>
  );
};
