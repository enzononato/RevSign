import { cn } from '@documenso/ui/lib/utils';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import { AlertTriangleIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * REVALLE (v.27): uma unidade na tela "Suas unidades", como encaixe: vazio (contorno), marcado (lavado azul com
 * contorno azul), já da pessoa (cinza, marcado e travado, porque salvar só soma) ou com aviso (âmbar, com a frase embaixo).
 */
export const UnitTile = ({
  id,
  name,
  checked,
  locked = false,
  note,
  warning,
  onCheckedChange,
  testId,
}: {
  id: string;
  name: string;
  checked: boolean;
  /** Já é da pessoa: fica marcada e não sai. */
  locked?: boolean;
  /** Linha pequena embaixo do nome (ex.: "Você já está aqui"). */
  note?: string;
  /** Aviso ao lado da unidade (setor sem time). */
  warning?: string | null;
  onCheckedChange: (checked: boolean) => void;
  testId?: string;
}) => (
  <div
    className={cn(
      'flex min-w-0 flex-col rounded-lg border-[1.5px] transition-colors',
      warning
        ? 'border-warning-text/40 bg-warning-bg'
        : locked
          ? 'border-transparent bg-muted'
          : checked
            ? 'border-2 border-brand-text bg-accent'
            : 'border-input bg-card hover:bg-accent/60',
    )}
    data-testid={testId}
    data-state={warning ? 'warning' : locked ? 'locked' : checked ? 'checked' : 'empty'}
  >
    <label
      htmlFor={id}
      className={cn('flex min-h-11 items-center gap-3 px-3.5 py-2.5', locked ? 'cursor-default' : 'cursor-pointer')}
    >
      <Checkbox
        id={id}
        checked={checked}
        disabled={locked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <span className="flex min-w-0 flex-col">
        <span
          className={cn('truncate font-semibold text-[14.5px]', checked && !locked && !warning && 'text-brand-text')}
        >
          {name}
        </span>
        {note && <span className="text-[12.5px] text-muted-foreground leading-snug">{note}</span>}
      </span>
    </label>

    {warning && (
      <p className="flex gap-2 px-3.5 pb-3 text-[13px] text-warning-text leading-snug" role="alert">
        <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{warning}</span>
      </p>
    )}
  </div>
);

/** "Todas": marca ou desmarca as unidades do bloco (as já da pessoa ficam). */
export const AllUnitsToggle = ({
  id,
  checked,
  onCheckedChange,
  children,
}: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
}) => (
  <label
    htmlFor={id}
    className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-3 rounded-full px-1 font-semibold text-[14px]"
  >
    <Checkbox id={id} checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} />
    {children}
  </label>
);
