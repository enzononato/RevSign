import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { Switch } from '@documenso/ui/primitives/switch';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link } from 'react-router';

/**
 * REVALLE (v.33): a permissão "Ver o conteúdo de todos os documentos", em Pessoas → Editar. Só aparece para um dono da
 * permissão e só em contas de administrador do sistema (o servidor confere os dois). Vale na hora, sem esperar o Salvar.
 */
export const PersonContentPermission = ({ userId, isSystemAdmin }: { userId: number; isSystemAdmin: boolean }) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const { data: me } = trpc.revalle.content.me.useQuery(undefined, { enabled: isSystemAdmin });
  const isOwner = me?.isOwner === true;
  const { data, isError, refetch } = trpc.revalle.content.getPermission.useQuery(
    { userId },
    { enabled: isOwner && isSystemAdmin, gcTime: 0, refetchOnWindowFocus: false },
  );
  const { mutateAsync: setPermission, isPending } = trpc.revalle.content.setPermission.useMutation();

  if (!isSystemAdmin || !isOwner) {
    return null;
  }

  const onChange = async (allowed: boolean) => {
    try {
      await setPermission({ userId, allowed });
      toast({ title: allowed ? t`Permissão dada e registrada.` : t`Permissão tirada e registrada.` });
    } catch (error) {
      toast({
        title: AppError.parseError(error).userMessage ?? t`Não foi possível gravar. Tente de novo.`,
        variant: 'destructive',
      });
    } finally {
      await refetch();
    }
  };

  return (
    <div className="rounded-lg border p-3" data-testid="person-content-permission">
      <label htmlFor="person-content" className="flex cursor-pointer items-start justify-between gap-3">
        <span>
          <span className="block font-semibold text-sm">
            <Trans>Ver o conteúdo de todos os documentos</Trans>
          </span>
          <span className="block text-muted-foreground text-xs">
            {data?.isOwner ? (
              <Trans>Dono da permissão, pela configuração do servidor. Não muda aqui.</Trans>
            ) : (
              <Trans>Abre e baixa o PDF dos documentos de todas as pessoas, com registro. Vale na hora.</Trans>
            )}
          </span>
        </span>
        <Switch
          id="person-content"
          checked={data?.allowed ?? false}
          disabled={!data || data.isOwner || isPending}
          onCheckedChange={(checked) => void onChange(checked)}
        />
      </label>
      {isError && (
        <p className="mt-2 text-destructive text-xs" role="alert">
          <Trans>Não foi possível carregar. Tente de novo.</Trans>
        </p>
      )}
      <Link
        to={`/admin/acessos-conteudo?pessoa=${userId}`}
        className="mt-2 inline-flex font-medium text-brand-text text-xs underline-offset-4 hover:underline"
      >
        <Trans>Ver os acessos desta pessoa</Trans>
      </Link>
    </div>
  );
};
