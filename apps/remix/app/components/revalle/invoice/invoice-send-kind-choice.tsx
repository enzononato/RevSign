import { useOptionalCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription } from '@documenso/ui/primitives/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { RadioGroup, RadioGroupItem } from '@documenso/ui/primitives/radio-group';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useRouteLoaderData } from 'react-router';

import { useOptionalCurrentTeam } from '~/providers/team';

/** "Apenas assinar" = o envio não é nota fiscal; "Nota fiscal" = pede a conta e o centro e passa pelo Financeiro. */
export type InvoiceSendKind = 'SIGN_ONLY' | 'INVOICE';

export type InvoiceSendKindChoiceProps = {
  /** `null` enquanto a pessoa não respondeu (arquivo sem texto): nenhuma opção marcada. */
  value: InvoiceSendKind | null;
  disabled?: boolean;
  className?: string;
  onChange: (value: InvoiceSendKind) => void;
};

/**
 * Escolha do topo do diálogo de envio: só assinar ou nota fiscal. Cartões de rádio (o cartão inteiro escolhe), no mesmo
 * desenho da escolha "Como enviar" do diálogo. Setas do teclado trocam a opção (Radix).
 */
export const InvoiceSendKindChoice = ({ value, disabled, className, onChange }: InvoiceSendKindChoiceProps) => {
  const { t } = useLingui();

  // v.26: nota fiscal só sai de um time de unidade. O aviso vem antes do envio; o servidor recusa com o mesmo texto.
  const currentTeam = useOptionalCurrentTeam();
  const layoutData = useRouteLoaderData('routes/_authenticated+/_layout') as { unitTeamIds?: number[] } | undefined;
  const isOutsideUnitTeam =
    value === 'INVOICE' && currentTeam !== null && !(layoutData?.unitTeamIds ?? []).includes(currentTeam.id);

  // v.27: no envio de nota, a unidade e o time em destaque, para quem está em várias unidades não mandar pela errada.
  // "Trocar" abre aqui mesmo o seletor dos times de unidade da pessoa (o seletor do menu fica inerte atrás do diálogo,
  // e no celular ele está dentro do menu fechado). Escolher um time abre os documentos dele.
  const { organisations } = useSession();
  const currentOrganisation = useOptionalCurrentOrganisation();
  const isInUnitTeam =
    value === 'INVOICE' && currentTeam !== null && (layoutData?.unitTeamIds ?? []).includes(currentTeam.id);
  // A unidade em negrito, como na spec; como valor (elemento), o texto continua "Enviando pela unidade {unidade} · {time}".
  const unidade = <strong className="font-bold">{currentOrganisation?.name ?? ''}</strong>;
  const time = currentTeam?.name ?? '';
  const unitTeamChoices = useMemo(() => {
    const unitTeamIds = new Set(layoutData?.unitTeamIds ?? []);

    return organisations.flatMap((organisation) =>
      organisation.teams
        .filter((team) => unitTeamIds.has(team.id))
        .map((team) => ({ id: team.id, url: team.url, label: `${organisation.name} · ${team.name}` })),
    );
  }, [organisations, layoutData?.unitTeamIds]);

  const options = [
    {
      value: 'SIGN_ONLY' as const,
      title: <Trans>Apenas assinar</Trans>,
      description: <Trans>Sem conta contábil, centro de custo ou OBZ. Vai direto para quem assina.</Trans>,
    },
    {
      value: 'INVOICE' as const,
      title: <Trans>Nota fiscal</Trans>,
      description: <Trans>Pede conta contábil e centro de custo e passa pela aprovação do Financeiro.</Trans>,
    },
  ];

  return (
    <>
      <RadioGroup
        // Sem resposta, o Radix precisa de uma string vazia (não `undefined`) para continuar controlado.
        value={value ?? ''}
        onValueChange={(next) => {
          if (next === 'SIGN_ONLY' || next === 'INVOICE') {
            onChange(next);
          }
        }}
        aria-label={t`O que este envio é`}
        className={cn('mb-4 gap-3', className)}
        disabled={disabled}
        data-testid="invoice-send-kind"
      >
        {options.map((option) => (
          // O cartão inteiro é o rótulo: clicar em qualquer ponto escolhe a opção, e o toque tem a altura do cartão.
          <label
            key={option.value}
            htmlFor={`invoice-send-kind-${option.value}`}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
              value === option.value && 'border-primary bg-primary/5',
              disabled && 'cursor-not-allowed opacity-70',
            )}
          >
            <RadioGroupItem
              id={`invoice-send-kind-${option.value}`}
              value={option.value}
              aria-labelledby={`invoice-send-kind-${option.value}-title`}
              aria-describedby={`invoice-send-kind-${option.value}-description`}
              className="mt-0.5"
              data-testid={`invoice-send-kind-${option.value}`}
            />

            <span className="flex min-w-0 flex-col gap-1">
              <span id={`invoice-send-kind-${option.value}-title`} className="font-medium text-foreground text-sm">
                {option.title}
              </span>

              <span id={`invoice-send-kind-${option.value}-description`} className="text-muted-foreground text-xs">
                {option.description}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>

      {isInUnitTeam && (
        <div
          className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3"
          data-testid="invoice-send-unit"
        >
          <p className="min-w-0 text-foreground text-sm">
            <Trans>
              Enviando pela unidade {unidade} · {time}
            </Trans>
          </p>

          {/* Só com mais de um time de unidade há para onde trocar. */}
          {unitTeamChoices.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="min-h-11 shrink-0 rounded-md px-2 font-semibold text-primary text-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                disabled={disabled}
                data-testid="invoice-send-unit-switch"
              >
                <Trans>Trocar</Trans>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
                {/* O rascunho não vai junto: fica neste time, e o envio recomeça no time escolhido. */}
                <DropdownMenuLabel
                  className="font-normal text-muted-foreground text-xs"
                  data-testid="invoice-send-unit-hint"
                >
                  <Trans>Este rascunho fica neste time. No outro time, envie o arquivo de novo.</Trans>
                </DropdownMenuLabel>

                <DropdownMenuSeparator />

                {unitTeamChoices.map((choice) => (
                  <DropdownMenuItem key={choice.id} asChild>
                    <Link
                      to={`/t/${choice.url}/documents`}
                      className="flex items-center gap-2"
                      aria-current={choice.id === currentTeam?.id ? 'true' : undefined}
                    >
                      <CheckIcon
                        className={cn('h-4 w-4 shrink-0', choice.id === currentTeam?.id ? 'opacity-100' : 'opacity-0')}
                        aria-hidden
                      />
                      <span className="min-w-0 truncate">{choice.label}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}

      {isOutsideUnitTeam && (
        <Alert variant="destructive" className="mb-4 py-3" data-testid="invoice-unit-team-required">
          <AlertDescription>
            <Trans>Nota fiscal deve ser enviada pelo time da sua unidade. Troque para o time no topo da tela.</Trans>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
};
