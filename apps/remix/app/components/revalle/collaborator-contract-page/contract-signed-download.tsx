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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { FileArchiveIcon } from 'lucide-react';
import { useState } from 'react';

import { errorMessage, formatCount } from './contract-ui';

// REVALLE (v.45): "Baixar assinados (.zip)" e o link "Ver assinado" da página do contrato para colaboradores. Os
// arquivos saem das rotas `/contratos-colaboradores/:id/assinados/:queueId` (o PDF de uma pessoa, na aba) e
// `/contratos-colaboradores/:id/assinados-zip?unidade=` (o .zip), com o mesmo acesso da página.

const ALL_UNITS = '__todas__';

export const signedPdfPath = (contractId: string, queueId: string) =>
  `/contratos-colaboradores/${encodeURIComponent(contractId)}/assinados/${encodeURIComponent(queueId)}`;

const signedZipPath = (contractId: string, unit: string | null) =>
  `/contratos-colaboradores/${encodeURIComponent(contractId)}/assinados-zip${
    unit === null ? '' : `?unidade=${encodeURIComponent(unit)}`
  }`;

const fileNameFrom = (response: Response) =>
  response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'assinados.zip';

const saveBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const ContractSignedDownload = ({ contractId, signedCount }: { contractId: string; signedCount: number }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(ALL_UNITS);
  const [isDownloading, setIsDownloading] = useState(false);

  const unitsQuery = trpc.revalle.collaboratorContract.page.signedUnits.useQuery(
    { contractId },
    { enabled: open, staleTime: 0 },
  );

  const units = unitsQuery.data?.units ?? [];
  const total = unitsQuery.data?.total ?? 0;
  const nobodySigned = signedCount === 0;

  const onDownload = async () => {
    setIsDownloading(true);

    try {
      const response = await fetch(signedZipPath(contractId, choice === ALL_UNITS ? null : choice), {
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error((await response.text()) || t`Tente de novo.`);
      }

      saveBlob(await response.blob(), fileNameFrom(response));
      setOpen(false);
    } catch (err) {
      toast({
        title: t`Não foi possível baixar os assinados`,
        description: errorMessage(err, t`Tente de novo.`),
        variant: 'destructive',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <>
      <span className="flex flex-1 flex-col sm:flex-none" title={nobodySigned ? t`Ninguém assinou ainda.` : undefined}>
        <Button
          variant="outline"
          className="w-full"
          disabled={nobodySigned}
          aria-describedby={nobodySigned ? 'contract-signed-zip-hint' : undefined}
          onClick={() => {
            setChoice(ALL_UNITS);
            setOpen(true);
          }}
          data-testid="contract-signed-zip"
        >
          <FileArchiveIcon className="mr-2 h-4 w-4" aria-hidden />
          <Trans>Baixar assinados (.zip)</Trans>
        </Button>
        {nobodySigned && (
          <span id="contract-signed-zip-hint" className="sr-only">
            <Trans>Ninguém assinou ainda.</Trans>
          </span>
        )}
      </span>

      <Dialog open={open} onOpenChange={(value) => !isDownloading && setOpen(value)}>
        <DialogContent data-testid="contract-signed-zip-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Baixar contratos assinados</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                Um arquivo .zip com o PDF assinado de cada colaborador, numa pasta por unidade (a unidade do RH de cada
                um). O PDF traz os dados completos da pessoa: guarde o arquivo com cuidado.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          {unitsQuery.isPending ? (
            <p className="text-muted-foreground text-sm">
              <Trans>Carregando…</Trans>
            </p>
          ) : unitsQuery.isError ? (
            <p className="text-destructive text-sm">
              {errorMessage(unitsQuery.error, t`Não foi possível carregar as unidades. Tente de novo.`)}
            </p>
          ) : total === 0 ? (
            <p className="text-muted-foreground text-sm" data-testid="contract-signed-zip-empty">
              <Trans>Ninguém assinou ainda.</Trans>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="contract-signed-zip-unit">
                <Trans>Unidade</Trans>
              </Label>
              <Select value={choice} onValueChange={setChoice}>
                <SelectTrigger id="contract-signed-zip-unit" className="h-11" data-testid="contract-signed-zip-unit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_UNITS}>
                    <Trans>Todas as unidades (uma pasta por unidade)</Trans> ({formatCount(total)})
                  </SelectItem>
                  {units.map((unit) => (
                    <SelectItem key={unit.unit} value={unit.unit}>
                      {unit.unit} ({formatCount(unit.count)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={isDownloading} onClick={() => setOpen(false)}>
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              loading={isDownloading}
              disabled={unitsQuery.isPending || total === 0}
              onClick={() => void onDownload()}
              data-testid="contract-signed-zip-confirm"
            >
              <Trans>Baixar .zip</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
