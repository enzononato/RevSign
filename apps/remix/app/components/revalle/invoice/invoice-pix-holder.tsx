import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import {
  formatDayMonth,
  PIX_HOLDER_LEVELS,
  type PixHolderCode,
  pixHolderMessage,
} from '@documenso/lib/revalle/invoice/pix-holder';
import type { PixKeyType } from '@documenso/lib/revalle/invoice/pix-key';
import { cn } from '@documenso/ui/lib/utils';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import { Trans } from '@lingui/react/macro';
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react';

export type InvoicePixHolderAlertProps = {
  code: PixHolderCode;
  pixKeyType: PixKeyType;
  /** A chave como quem vê pode vê-la (inteira ou mascarada): o alerta nunca mostra mais do que isso. */
  keyLabel: string;
  supplier: string;
  className?: string;
  testId?: string;
};

/**
 * v.65: o alerta do titular da chave PIX (outro CNPJ, outra filial, CPF numa nota de empresa, chave que não dá para
 * conferir, fornecedor sem CNPJ lido). Vermelho no forte, âmbar no leve, cinza no neutro, verde quando bate.
 */
export const InvoicePixHolderAlert = ({
  code,
  pixKeyType,
  keyLabel,
  supplier,
  className,
  testId = 'invoice-pix-holder',
}: InvoicePixHolderAlertProps) => {
  const level = PIX_HOLDER_LEVELS[code];
  const message = pixHolderMessage({ code, pixKeyType, keyLabel, supplier });
  const Icon = level === 'OK' ? CircleCheckIcon : level === 'INFO' ? InfoIcon : TriangleAlertIcon;

  return (
    <p
      role={level === 'STRONG' ? 'alert' : undefined}
      data-testid={testId}
      data-level={level}
      className={cn(
        'flex items-start gap-2 rounded-lg px-3 py-2 text-sm',
        level === 'STRONG' && 'bg-danger-bg font-semibold text-destructive',
        level === 'LIGHT' && 'bg-warning-bg text-warning-text',
        level === 'INFO' && 'bg-muted text-muted-foreground',
        level === 'OK' && 'bg-success-bg text-success',
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
};

/** v.65: quem marcou "Conferi o titular da chave PIX" e quando (a conferência da chave atual). */
export const InvoicePixHolderChecked = ({ at, byName }: { at: Date; byName: string | null }) => {
  const when = formatRevalleDateTime(at);

  return (
    <p className="text-muted-foreground text-sm" data-testid="invoice-pix-holder-checked">
      {byName ? (
        <Trans>
          Titular da chave conferido por {byName} em {when}.
        </Trans>
      ) : (
        <Trans>Titular da chave conferido em {when}.</Trans>
      )}
    </p>
  );
};

/**
 * v.65: a chave desta nota comparada com a última aprovada para o fornecedor (Financeiro, Contabilidade e admin). Só o
 * resumo da chave guardada ("CNPJ ••••0181").
 */
export const InvoiceSupplierKeyNotice = ({
  supplierKey,
}: {
  supplierKey: { hint: string; approvedAt: Date; differs: boolean; isFromThisNote: boolean };
}) => {
  const day = formatDayMonth(supplierKey.approvedAt);
  const hint = supplierKey.hint;

  if (supplierKey.isFromThisNote) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="invoice-supplier-key-notice" data-differs="false">
        <Trans>Esta chave ficou guardada como a do fornecedor ao aprovar esta nota.</Trans>
      </p>
    );
  }

  if (supplierKey.differs) {
    return (
      <p
        className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-text"
        data-testid="invoice-supplier-key-notice"
        data-differs="true"
      >
        <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 break-words">
          <Trans>
            Chave diferente da última aprovada para este fornecedor ({hint}, aprovada em {day}).
          </Trans>
        </span>
      </p>
    );
  }

  return (
    <p className="text-muted-foreground text-sm" data-testid="invoice-supplier-key-notice" data-differs="false">
      <Trans>Mesma chave aprovada antes para este fornecedor (aprovada em {day}).</Trans>
    </p>
  );
};

export type InvoicePixHolderCheckboxProps = {
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  testId?: string;
};

/**
 * v.65: "Conferi o titular da chave PIX", exigido para aprovar com o alerta forte (v.66: também para trocar a chave da
 * nota já aprovada).
 */
export const InvoicePixHolderCheckbox = ({
  checked,
  disabled,
  onCheckedChange,
  testId = 'finance-pix-holder-check',
}: InvoicePixHolderCheckboxProps) => (
  <label className="flex min-h-11 items-center gap-2 font-semibold text-sm">
    <Checkbox
      checked={checked}
      disabled={disabled}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      data-testid={testId}
    />
    <Trans>Conferi o titular da chave PIX</Trans>
  </label>
);
