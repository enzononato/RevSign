import { AppError } from '@documenso/lib/errors/app-error';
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
import { Label } from '@documenso/ui/primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, ArrowRightLeftIcon } from 'lucide-react';
import { useId, useState } from 'react';

const REASON_MAX = 500;

/**
 * REVALLE (v.30): "Mudar de unidade" na página da nota, só para o admin do sistema. A nota e as versões dela vão para o
 * time escolhido de uma unidade; o Financeiro e a Contabilidade da unidade nova passam a vê-la na hora.
 */
export const InvoiceMoveUnitButton = ({ envelopeId, onMoved }: { envelopeId: string; onMoved: () => void }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-full whitespace-normal sm:w-auto"
        onClick={() => setOpen(true)}
        data-testid="invoice-move-unit"
      >
        <ArrowRightLeftIcon className="mr-2 h-4 w-4 shrink-0" />
        <Trans>Mudar de unidade</Trans>
      </Button>
      {open && <InvoiceMoveUnitDialog envelopeId={envelopeId} onClose={() => setOpen(false)} onMoved={onMoved} />}
    </>
  );
};

const InvoiceMoveUnitDialog = ({
  envelopeId,
  onClose,
  onMoved,
}: {
  envelopeId: string;
  onClose: () => void;
  onMoved: () => void;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const reasonId = useId();

  const options = trpc.revalle.invoice.moveUnitOptions.useQuery(
    { envelopeId },
    { refetchOnWindowFocus: false, gcTime: 0 },
  );
  const move = trpc.revalle.invoice.moveUnit.useMutation();

  const [organisationId, setOrganisationId] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [reason, setReason] = useState('');

  const data = options.data;
  const unit = data?.units.find((item) => item.organisationId === organisationId);
  const team = unit?.teams.find((item) => item.id === teamId);
  const isCurrentTeam = !!data && teamId === data.current.teamId;
  const canMove = !!data && !data.isSystem && !!team && !isCurrentTeam && !move.isPending;

  const currentTeam = data?.current.teamName ?? '';
  const currentUnit = data?.current.unitName ?? '';
  const versionCount = data?.versionCount ?? 0;

  const errorMessage = (error: unknown) => {
    const { code } = AppError.parseError(error);
    const messages: Record<string, string> = {
      REVALLE_MOVE_TEMPLATE: t`Modelo não muda de unidade.`,
      REVALLE_MOVE_TARGET_NOT_UNIT: t`Escolha um time de uma unidade (nunca um time pessoal ou de fora das unidades).`,
      PERSONAL_SPACE_LOCKED: t`Escolha um time de uma unidade (nunca um time pessoal ou de fora das unidades).`,
      REVALLE_MOVE_SYSTEM_DOCUMENT: t`Documento do Patrimônio ou do contrato para colaboradores não muda de unidade.`,
      REVALLE_MOVE_RACE: t`A nota mudou agora (nova versão ou outra mudança). Tente de novo.`,
      FORBIDDEN: t`Só o administrador pode fazer isso.`,
      NOT_FOUND: t`Não encontrado. Atualize a página e tente de novo.`,
    };

    return messages[code] ?? t`Não foi possível mudar a nota de unidade. Tente de novo.`;
  };

  const onConfirm = async () => {
    if (!team) {
      return;
    }

    try {
      const result = await move.mutateAsync({ envelopeId, teamId: team.id, reason: reason.trim() || null });
      const toUnit = result.unitName;
      const toTeam = result.teamName;

      toast({ title: t`Nota levada para ${toUnit} · ${toTeam}.`, duration: 5000 });
      onClose();
      onMoved();
    } catch (error) {
      toast({ title: errorMessage(error), variant: 'destructive' });
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !move.isPending && onClose()}>
      <DialogContent position="center" data-testid="invoice-move-unit-dialog">
        <DialogHeader>
          <DialogTitle>
            <Trans>Mudar de unidade</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              A nota e as versões dela vão para o time escolhido. O Financeiro e a Contabilidade da unidade nova passam
              a ver a nota; os da unidade atual deixam de ver. Assinaturas e comprovantes não mudam.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        {options.isPending && <div className="h-40 animate-pulse rounded-lg bg-muted" aria-hidden />}

        {options.isError && (
          <p className="rounded-lg border p-3 text-sm" role="alert">
            {errorMessage(options.error)}
          </p>
        )}

        {data && (
          <div className="flex min-w-0 flex-col gap-4">
            <p className="rounded-lg bg-muted/50 p-3 text-sm" data-testid="invoice-move-unit-current">
              {data.current.unitName ? (
                <Trans>
                  Unidade: {currentUnit} · time {currentTeam}
                </Trans>
              ) : (
                <Trans>Espaço pessoal · time {currentTeam}</Trans>
              )}
              {versionCount > 1 && (
                <span className="mt-1 block text-muted-foreground text-xs">
                  {t`${plural(versionCount, { one: '# versão vai junto.', other: '# versões vão juntas.' })}`}
                </span>
              )}
            </p>

            {data.isSystem ? (
              <p className="flex items-start gap-1.5 text-sm text-warning-text">
                <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <Trans>Documento do Patrimônio ou do contrato para colaboradores não muda de unidade.</Trans>
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="invoice-move-unit-unit" className="font-semibold">
                    <Trans>Unidade</Trans>
                  </Label>
                  <Select
                    value={organisationId ?? undefined}
                    onValueChange={(value) => {
                      setOrganisationId(value);
                      setTeamId(null);
                    }}
                    disabled={move.isPending}
                  >
                    <SelectTrigger id="invoice-move-unit-unit" className="h-10">
                      <SelectValue placeholder={t`Escolha a unidade`} />
                    </SelectTrigger>
                    <SelectContent>
                      {data.units.map((item) => (
                        <SelectItem key={item.organisationId} value={item.organisationId}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="invoice-move-unit-team" className="font-semibold">
                    <Trans>Time</Trans>
                  </Label>
                  <Select
                    value={teamId === null ? undefined : String(teamId)}
                    onValueChange={(value) => setTeamId(Number(value))}
                    disabled={!unit || unit.teams.length === 0 || move.isPending}
                  >
                    <SelectTrigger id="invoice-move-unit-team" className="h-10">
                      <SelectValue placeholder={t`Escolha o time`} />
                    </SelectTrigger>
                    <SelectContent>
                      {(unit?.teams ?? []).map((item) => (
                        <SelectItem key={item.id} value={String(item.id)} disabled={item.id === data.current.teamId}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {unit && unit.teams.length === 0 && (
                    <p className="text-muted-foreground text-xs">
                      <Trans>Esta unidade ainda não tem times. Crie em Unidades e times.</Trans>
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={reasonId} className="font-semibold">
                    <Trans>Motivo (opcional)</Trans>
                  </Label>
                  <Textarea
                    id={reasonId}
                    value={reason}
                    maxLength={REASON_MAX}
                    rows={2}
                    disabled={move.isPending}
                    onChange={(event) => setReason(event.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    <Trans>Fica no histórico da nota.</Trans>
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="secondary" className="h-11" disabled={move.isPending} onClick={onClose}>
            <Trans>Cancelar</Trans>
          </Button>
          <Button
            type="button"
            className="h-11"
            loading={move.isPending}
            disabled={!canMove}
            onClick={() => void onConfirm()}
          >
            <Trans>Mudar de unidade</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
