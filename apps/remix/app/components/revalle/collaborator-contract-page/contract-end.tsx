import {
  COLLABORATOR_CONTRACT_END_REASON_MAX,
  COLLABORATOR_CONTRACT_END_REASON_MIN,
  normalizeCollaboratorContractEndReason,
} from '@documenso/lib/revalle/collaborator-contract';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Label } from '@documenso/ui/primitives/label';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { BanIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { errorMessage } from './contract-ui';

// REVALLE (v.46): "Encerrar contrato" (só o admin). Quem ainda não assinou não assina mais (o link para de funcionar,
// sem e-mail); os assinados ficam guardados. Não dá para desfazer.

export const ContractEndButton = ({
  contractId,
  pendingCount,
  onEnded,
}: {
  contractId: string;
  /** Na fila, enviados e visualizados: os que vão ser encerrados. */
  pendingCount: number;
  onEnded: () => Promise<void>;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [newTermNotice, setNewTermNotice] = useState(true);
  const end = trpc.revalle.collaboratorContract.page.end.useMutation({
    meta: { doNotInvalidateQueryOnMutation: true },
  });

  const reasonLength = reason.trim().length;
  const isReasonValid = normalizeCollaboratorContractEndReason(reason) !== null;

  const onOpen = () => {
    setReason('');
    setNewTermNotice(true);
    setOpen(true);
  };

  const onConfirm = async () => {
    try {
      const result = await end.mutateAsync({ contractId, reason: reason.trim(), newTermNotice });

      setOpen(false);
      toast({
        title: t`Contrato encerrado`,
        description: t`${plural(result.endedCount, {
          one: '# documento encerrado',
          other: '# documentos encerrados',
        })}`,
        duration: 5000,
      });
      await onEnded();
    } catch (err) {
      toast({
        title: t`Não foi possível encerrar o contrato`,
        description: errorMessage(err, t`Tente de novo.`),
        variant: 'destructive',
      });
    }
  };

  return (
    <>
      <Button variant="destructive" className="flex-1 sm:flex-none" onClick={onOpen} data-testid="contract-end">
        <BanIcon className="mr-2 h-4 w-4" aria-hidden />
        <Trans>Encerrar contrato</Trans>
      </Button>

      <Dialog open={open} onOpenChange={(value) => !end.isPending && setOpen(value)}>
        <DialogContent data-testid="contract-end-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Encerrar contrato</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                Quem ainda não assinou não consegue mais assinar: o link para de funcionar e nenhum e-mail é enviado. Os
                documentos já assinados continuam guardados e podem ser baixados. Não dá para desfazer.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          <p className="font-semibold text-sm" data-testid="contract-end-count">
            {pendingCount > 0
              ? t`${plural(pendingCount, {
                  one: '# documento ainda não assinado vai ser encerrado.',
                  other: '# documentos ainda não assinados vão ser encerrados.',
                })}`
              : t`Nenhum documento à espera de assinatura: o contrato só deixa de enviar.`}
          </p>

          <div className="flex flex-col gap-1">
            <Label htmlFor={reasonId}>
              <Trans>Motivo</Trans>
            </Label>
            <Textarea
              id={reasonId}
              value={reason}
              rows={3}
              maxLength={COLLABORATOR_CONTRACT_END_REASON_MAX + 50}
              placeholder={t`Ex.: Termo substituído por uma nova versão`}
              disabled={end.isPending}
              onChange={(event) => setReason(event.target.value)}
              data-testid="contract-end-reason"
            />
            <p
              className={
                reasonLength > 0 && !isReasonValid ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'
              }
              data-testid="contract-end-counter"
            >
              <Trans>
                {reasonLength} de {COLLABORATOR_CONTRACT_END_REASON_MAX} caracteres (mínimo{' '}
                {COLLABORATOR_CONTRACT_END_REASON_MIN}). Só a empresa vê o motivo.
              </Trans>
            </p>
          </div>

          <label
            htmlFor={`${reasonId}-notice`}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md text-sm"
          >
            <Checkbox
              id={`${reasonId}-notice`}
              className="mt-0.5"
              checked={newTermNotice}
              disabled={end.isPending}
              onCheckedChange={(checked) => setNewTermNotice(checked === true)}
              data-testid="contract-end-new-term"
            />
            <span>
              <Trans>Avisar que um termo novo, atualizado, vai ser enviado</Trans>
              <span className="block text-muted-foreground text-xs">
                <Trans>Aparece para quem abrir o link e ainda não tinha assinado.</Trans>
              </span>
            </span>
          </label>

          <DialogFooter>
            <Button variant="outline" disabled={end.isPending} onClick={() => setOpen(false)}>
              <Trans>Voltar</Trans>
            </Button>
            <Button
              variant="destructive"
              loading={end.isPending}
              disabled={!isReasonValid}
              onClick={() => void onConfirm()}
              data-testid="contract-end-confirm"
            >
              <Trans>Encerrar contrato</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/** O aviso no topo da página do contrato encerrado (admin e times que acompanham). */
export const ContractEndedBanner = ({
  ended,
}: {
  ended: { at: Date; byName: string; reason: string; newTermNotice: boolean };
}) => {
  const at = formatRevalleDateTime(ended.at);
  const byName = ended.byName;
  const reason = ended.reason;

  return (
    <div
      className="mt-4 flex items-start gap-3 rounded-card bg-danger-bg p-4 font-semibold text-destructive text-sm"
      role="status"
      data-testid="contract-ended-banner"
    >
      <BanIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 break-words">
        <Trans>
          Contrato encerrado em {at} por {byName}. Motivo: {reason}
        </Trans>
        {ended.newTermNotice && (
          <>
            {' · '}
            <Trans>Aviso de termo novo para quem não assinou</Trans>
          </>
        )}
      </p>
    </div>
  );
};

/**
 * Quantos documentos o encerramento alcança: os que ainda não foram assinados (na fila, enviados, visualizados e, v.47,
 * os de e-mail que não saiu).
 */
export const pendingToEnd = (counts: { queued: number; sent: number; viewed: number; emailNotSent: number }) =>
  counts.queued + counts.sent + counts.viewed + counts.emailNotSent;
