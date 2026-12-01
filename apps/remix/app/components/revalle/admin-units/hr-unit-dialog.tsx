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
import { Trans } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

import { HrUnitPicker } from './hr-unit-picker';

type HrUnitDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organisationId: string;
  unitName: string;
  initialValue: string;
  loading?: boolean;
  onSubmit: (hrUnitName: string) => void | Promise<void>;
};

/** REVALLE (v.28): trocar a "Unidade no RH" da unidade (a lista vem da base do RH; fora do ar, texto livre). */
export const HrUnitDialog = ({
  open,
  onOpenChange,
  organisationId,
  unitName,
  initialValue,
  loading = false,
  onSubmit,
}: HrUnitDialogProps) => {
  const [value, setValue] = useState(initialValue);

  const hrUnits = trpc.revalle.units.hrUnits.useQuery(undefined, { enabled: open, retry: false });

  useEffect(() => {
    if (open) {
      setValue(initialValue);
    }
  }, [open, initialValue]);

  const trimmed = value.trim();
  const canSubmit = trimmed.length > 0 && trimmed !== initialValue.trim() && !loading;

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();

            if (canSubmit) {
              void onSubmit(trimmed);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Unidade no RH de {unitName}</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                É o valor da unidade na base do RH. Os times e o preenchimento de "Suas unidades" vêm das pessoas dessa
                unidade. Os times que já existem não mudam de nome.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4">
            <HrUnitPicker
              data={hrUnits.data}
              isError={hrUnits.isError}
              label={<Trans>Unidade no RH</Trans>}
              value={value}
              onChange={setValue}
              organisationId={organisationId}
              disabled={loading}
            />
          </div>

          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>
              <Trans>Cancelar</Trans>
            </Button>
            <Button type="submit" loading={loading} disabled={!canSubmit}>
              <Trans>Salvar</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
