import { AppError } from '@documenso/lib/errors/app-error';
import { describeBulkFailures } from '@documenso/lib/revalle/document-deletion';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@documenso/ui/primitives/dialog';
import { DropdownMenuItem } from '@documenso/ui/primitives/dropdown-menu';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { ArchiveIcon, ArchiveRestoreIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';

/**
 * REVALLE (v.69): Arquivar e Desarquivar, só na lista de quem clica. No documento assinado, "Arquivar" fica no lugar de
 * "Excluir" (a regra está em packages/lib/revalle/document-deletion.ts).
 */
export const useDocumentArchive = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const trpcUtils = trpc.useUtils();

  const { mutateAsync: setMany, isPending } = trpc.revalle.archive.setMany.useMutation();

  const setArchived = async (envelopeIds: string[], isArchived: boolean): Promise<boolean> => {
    try {
      const { changedCount, failures } = await setMany({ envelopeIds, isArchived });

      await Promise.all([
        trpcUtils.document.findDocumentsInternal.invalidate(),
        trpcUtils.document.inbox.invalidate(),
        trpcUtils.folder.getFolders.invalidate(),
        trpcUtils.revalle.archive.status.invalidate(),
      ]);

      const done = isArchived
        ? changedCount === 1
          ? t`1 documento arquivado.`
          : t`${changedCount} documentos arquivados.`
        : changedCount === 1
          ? t`1 documento desarquivado.`
          : t`${changedCount} documentos desarquivados.`;

      toast({
        title: failures.length > 0 ? t`Nem todos mudaram` : isArchived ? t`Arquivado` : t`Desarquivado`,
        description: failures.length > 0 ? `${done} ${describeBulkFailures(failures)}` : done,
        variant: failures.length > 0 ? 'destructive' : 'default',
        duration: failures.length > 0 ? 10000 : 5000,
      });

      return failures.length === 0;
    } catch (err) {
      toast({
        title: t`Não deu para concluir`,
        description: AppError.parseError(err).userMessage ?? t`Tente de novo em instantes.`,
        variant: 'destructive',
      });

      return false;
    }
  };

  return { setArchived, isPending };
};

type DocumentArchiveDialogProps = {
  envelopeId: string;
  title: string;
  isSigned: boolean;
  trigger: ReactNode;
  onArchived?: () => void;
};

const DocumentArchiveDialog = ({ envelopeId, title, isSigned, trigger, onArchived }: DocumentArchiveDialogProps) => {
  const [open, setOpen] = useState(false);
  const { setArchived, isPending } = useDocumentArchive();

  return (
    <Dialog open={open} onOpenChange={(value) => !isPending && setOpen(value)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Arquivar documento</Trans>
          </DialogTitle>
          <DialogDescription className="break-words">{title}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2 text-sm">
          {isSigned && (
            <p data-testid="document-signed-notice">
              <Trans>Este documento já tem assinatura, por isso não pode ser excluído.</Trans>
            </p>
          )}
          <p>
            <Trans>
              Arquivar tira o documento só da sua lista. Para as outras pessoas nada muda, e você acha de novo no filtro
              Arquivados.
            </Trans>
          </p>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="secondary" disabled={isPending}>
              <Trans>Voltar</Trans>
            </Button>
          </DialogClose>
          <Button
            type="button"
            loading={isPending}
            onClick={async () => {
              if (await setArchived([envelopeId], true)) {
                setOpen(false);
                onArchived?.();
              }
            }}
          >
            <Trans>Arquivar</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export type DocumentArchiveProps = {
  envelopeId: string;
  title: string;
  isSigned: boolean;
  isArchived: boolean;
  /** O documento espera a assinatura de quem está olhando: não dá para arquivar. */
  isWaitingForYou: boolean;
  onArchived?: () => void;
};

/** O item do menu "…" da lista de Documentos e da página do documento. */
export const DocumentArchiveMenuItem = ({ isArchived, isWaitingForYou, ...props }: DocumentArchiveProps) => {
  const { setArchived, isPending } = useDocumentArchive();

  if (isArchived) {
    return (
      <DropdownMenuItem disabled={isPending} onSelect={() => void setArchived([props.envelopeId], false)}>
        <ArchiveRestoreIcon className="mr-2 h-4 w-4" />
        <Trans>Desarquivar</Trans>
      </DropdownMenuItem>
    );
  }

  if (isWaitingForYou) {
    return (
      <DropdownMenuItem disabled className="items-start">
        <ArchiveIcon className="mt-0.5 mr-2 h-4 w-4 shrink-0" />
        <span>
          <Trans>Arquivar</Trans>
          <span className="block text-xs">
            <Trans>Assine ou recuse antes.</Trans>
          </span>
        </span>
      </DropdownMenuItem>
    );
  }

  return (
    <DocumentArchiveDialog
      {...props}
      trigger={
        <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
          <div>
            <ArchiveIcon className="mr-2 h-4 w-4" />
            <Trans>Arquivar</Trans>
          </div>
        </DropdownMenuItem>
      }
    />
  );
};

/** O botão redondo da linha da Caixa de entrada. Sem botão no que ainda espera a assinatura da pessoa. */
export const DocumentArchiveIconButton = ({ isArchived, isWaitingForYou, ...props }: DocumentArchiveProps) => {
  const { t } = useLingui();
  const { setArchived, isPending } = useDocumentArchive();

  if (isWaitingForYou) {
    return <span className="block h-11 w-11" aria-hidden />;
  }

  const className = 'h-11 w-11 rounded-full p-0 text-muted-foreground';

  if (isArchived) {
    return (
      <Button
        variant="ghost"
        className={className}
        aria-label={t`Desarquivar`}
        title={t`Desarquivar`}
        disabled={isPending}
        onClick={() => void setArchived([props.envelopeId], false)}
      >
        <ArchiveRestoreIcon className="h-5 w-5" />
      </Button>
    );
  }

  return (
    <DocumentArchiveDialog
      {...props}
      trigger={
        <Button variant="ghost" className={className} aria-label={t`Arquivar`} title={t`Arquivar`}>
          <ArchiveIcon className="h-5 w-5" />
        </Button>
      }
    />
  );
};
