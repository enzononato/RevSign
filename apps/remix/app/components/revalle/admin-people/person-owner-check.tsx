import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import type { TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@documenso/ui/primitives/alert-dialog';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { MailWarningIcon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';

import { type OwnerCandidate, OwnerPersonPicker } from './owner-person-picker'; // REVALLE: v.73
import { formatPeopleDay } from './use-people-error';

/**
 * REVALLE (v.52): "E-mail mudou de dono", em Pessoas → Editar. Vale na hora, sem esperar o Salvar. Só em contas da
 * empresa que podem ser marcadas (`ownerCheck.canFlag`, a mesma regra do servidor, que confere de novo).
 */
export const PersonOwnerCheck = ({ person }: { person: TPerson }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const [confirming, setConfirming] = useState(false);
  const [owner, setOwner] = useState<OwnerCandidate | null>(null);

  const { mutateAsync: flag, isPending: isFlagging } = trpc.revalle.ownerCheck.flag.useMutation();
  const { mutateAsync: cancel, isPending: isCancelling } = trpc.revalle.ownerCheck.cancel.useMutation();

  // v.53: a regra é a do servidor (`ownerFlagBlock`): fora conta de fora, admin, e-mail isento e conta do Patrimônio.
  // Se já está marcada, o "Desfazer" continua aparecendo.
  if (!person.ownerCheck.canFlag && !person.ownerCheck.pending) {
    return null;
  }

  const showError = (error: unknown) => {
    toast({
      title: AppError.parseError(error).userMessage ?? t`Não foi possível gravar. Tente de novo.`,
      variant: 'destructive',
    });
  };

  const onFlag = async () => {
    try {
      await flag({ userId: person.userId, person: owner ? { key: owner.key, name: owner.name } : null });
      toast({
        title: t`Conta marcada. Quem entrar vai confirmar CPF e data de nascimento.`,
        description: t`Enviamos um e-mail para ${person.email}.`,
      });
      setConfirming(false);
    } catch (error) {
      showError(error);
    } finally {
      await utils.revalle.people.invalidate();
    }
  };

  const onCancel = async () => {
    try {
      await cancel({ userId: person.userId });
      toast({ title: t`Marca desfeita.` });
    } catch (error) {
      showError(error);
    } finally {
      await utils.revalle.people.invalidate();
    }
  };

  const { pending, flaggedAt, expectedName } = person.ownerCheck;
  const flaggedDay = flaggedAt ? formatPeopleDay(flaggedAt) : '';

  return (
    <div className="rounded-lg border p-3" data-testid="person-owner-check">
      {pending ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="font-semibold text-sm text-warning-text">
              <Trans>Aguardando confirmar os dados (marcado em {flaggedDay})</Trans>
            </p>
            {expectedName && (
              <p className="text-sm">
                <Trans>Só {expectedName} pode confirmar.</Trans>
              </p>
            )}
            <p className="text-muted-foreground text-xs">
              <Trans>
                Quem entrar nesta conta confirma CPF e data de nascimento antes de usar o RevSign. Desfazer não traz de
                volta o vínculo antigo: o próximo documento pede o CPF.
              </Trans>
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            loading={isCancelling}
            onClick={() => void onCancel()}
          >
            <Undo2Icon className="mr-1.5 h-3.5 w-3.5" />
            <Trans>Desfazer</Trans>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="font-semibold text-sm">
              <Trans>E-mail mudou de dono?</Trans>
            </p>
            <p className="text-muted-foreground text-xs">
              <Trans>
                Use quando este e-mail passou para outra pessoa, ou quando a pessoa passou a usar outro e-mail.
              </Trans>
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              setOwner(null);
              setConfirming(true);
            }}
          >
            <MailWarningIcon className="mr-1.5 h-3.5 w-3.5" />
            <Trans>E-mail mudou de dono</Trans>
          </Button>
        </div>
      )}

      <AlertDialog open={confirming} onOpenChange={(open) => !isFlagging && setConfirming(open)}>
        <AlertDialogContent className="max-h-[92vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Marcar que {person.email} mudou de dono?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <ul className="list-disc space-y-1.5 pl-5 text-left text-sm">
                <li>
                  {person.hasCpfLink ? (
                    <Trans>O e-mail deixa de estar ligado ao CPF da pessoa anterior.</Trans>
                  ) : (
                    <Trans>Este e-mail ainda não está ligado a nenhum CPF.</Trans>
                  )}
                </li>
                <li>
                  <Trans>
                    Quem entrar nesta conta confirma CPF e data de nascimento antes de usar o RevSign. A conta passa
                    para o nome dela, como está no RH, e ela escolhe o time dela na tela "Suas unidades".
                  </Trans>
                </li>
                <li>
                  <Trans>
                    Documentos ainda não assinados para este e-mail voltam a pedir o CPF. Os já assinados não mudam.
                  </Trans>
                </li>
                <li>
                  <Trans>
                    A senha, o autenticador e os tokens de API desta conta deixam de valer, e quem está logado sai. O
                    endereço recebe um e-mail: quem tem a caixa cria uma senha nova em "Esqueci minha senha".
                  </Trans>
                </li>
                <li>
                  <Trans>
                    Continuam na conta: os documentos já mandados para este e-mail (quem entrar vê), os perfis
                    (Financeiro, Contabilidade) e as permissões. Tire aqui o que a pessoa nova não deve ter.
                  </Trans>
                </li>
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <OwnerPersonPicker value={owner} onChange={setOwner} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isFlagging}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button loading={isFlagging} onClick={() => void onFlag()}>
              <Trans>Marcar</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
