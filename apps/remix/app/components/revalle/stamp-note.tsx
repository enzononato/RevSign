import { cn } from '@documenso/ui/lib/utils';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

/** REVALLE (v.74): ninguém desenha nem digita a assinatura; o carimbo com a logo sai quando a pessoa conclui. */
export const RevalleStampNote = ({ className }: { className?: string }) => (
  <div className={cn('w-full', className)}>
    <p className="font-medium text-sm">
      <Trans>Signature</Trans>
    </p>

    <p
      className="mt-2 rounded-lg border border-border bg-muted/40 p-3 text-muted-foreground text-sm"
      data-testid="revalle-stamp-note"
    >
      <Trans>
        Você não precisa desenhar. Ao concluir, o documento recebe o selo do RevSign com seu nome, a data e o código de
        verificação.
      </Trans>
    </p>
  </div>
);

/** Aviso de quem clica no campo de assinatura. */
export const REVALLE_STAMP_FIELD_TOAST = {
  title: msg`O selo entra quando você concluir`,
  description: msg`Não precisa desenhar nem digitar. Leia o documento e clique em "Concluir".`,
};
