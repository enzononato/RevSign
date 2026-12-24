import {
  FORM_PREVIEW_MESSAGE,
  FORM_PREVIEW_PATH,
  FORM_PREVIEW_READY,
  type FormPreviewData,
} from '@documenso/lib/revalle/forms/preview';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@documenso/ui/primitives/dialog';
import { Trans } from '@lingui/react/macro';
import { EyeIcon, MonitorIcon, RotateCcwIcon, SmartphoneIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

// REVALLE (v.59): "Pré-visualizar". A página pública de verdade (/f/pre-visualizar, as mesmas telas de /f/<código>) num
// iframe: na largura do celular as telas ficam exatamente como a pessoa vê (o iframe tem a própria largura de tela). O
// formulário vai por mensagem, sem salvar e sem passar pelo servidor.

const PHONE_WIDTH = 390;

export const FormPreviewDialog = ({
  open,
  onOpenChange,
  form,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: FormPreviewData;
}) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState<'phone' | 'full'>('phone');

  const send = () =>
    frameRef.current?.contentWindow?.postMessage({ type: FORM_PREVIEW_MESSAGE, form }, window.location.origin);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onMessage = (event: MessageEvent) => {
      if (
        event.origin === window.location.origin &&
        event.source === frameRef.current?.contentWindow &&
        event.data?.type === FORM_PREVIEW_READY
      ) {
        send();
      }
    };

    window.addEventListener('message', onMessage);

    return () => window.removeEventListener('message', onMessage);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        position="center"
        className="flex h-[92vh] max-w-[min(1200px,96vw)] flex-col gap-3 p-3 sm:max-w-[min(1200px,96vw)] sm:p-5"
        data-testid="form-preview-dialog"
      >
        <div className="flex flex-col gap-3 pr-10 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-3 sm:flex-1">
            <EyeIcon className="mt-1 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <DialogTitle className="font-bold font-display text-lg">
                <Trans>Pré-visualização</Trans>
              </DialogTitle>
              <DialogDescription className="text-muted-foreground text-sm">
                <Trans>Como o colaborador vê o link. Nenhuma resposta é gravada.</Trans>
              </DialogDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-lg border p-1">
              {(
                [
                  ['phone', SmartphoneIcon, <Trans key="phone">Celular</Trans>],
                  ['full', MonitorIcon, <Trans key="full">Largura total</Trans>],
                ] as const
              ).map(([mode, Icon, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={width === mode}
                  onClick={() => setWidth(mode)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold text-sm transition',
                    width === mode ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                  data-testid={`form-preview-width-${mode}`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={send} data-testid="form-preview-reset">
              <RotateCcwIcon className="mr-1.5 h-4 w-4" />
              <Trans>Recomeçar</Trans>
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 justify-center overflow-auto rounded-xl bg-muted p-1.5 sm:p-3">
          <iframe
            ref={frameRef}
            src={FORM_PREVIEW_PATH}
            title="Pré-visualização do formulário"
            className="h-full rounded-lg border bg-background shadow-card"
            style={{ width: width === 'phone' ? PHONE_WIDTH : '100%', maxWidth: '100%' }}
            data-testid="form-preview-frame"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
