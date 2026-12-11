import { useOptionalCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useLocation, useRouteLoaderData } from 'react-router';

import { useOptionalCurrentTeam } from '~/providers/team';

/** "Apenas assinar" = o envio não é nota fiscal; "Nota fiscal" = pede a conta e o centro e passa pelo Financeiro. */
export type InvoiceSendKind = 'SIGN_ONLY' | 'INVOICE';

export type InvoiceSendKindChoiceProps = {
  /** O rascunho do envio: "Trocar" leva ele para o time da pessoa na outra unidade (v.38). */
  envelopeId: string;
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
export const InvoiceSendKindChoice = ({
  envelopeId,
  value,
  disabled,
  className,
  onChange,
}: InvoiceSendKindChoiceProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const location = useLocation();

  // v.26: nota fiscal só sai de um time de unidade. O aviso vem antes do envio; o servidor recusa com o mesmo texto.
  const currentTeam = useOptionalCurrentTeam();
  const layoutData = useRouteLoaderData('routes/_authenticated+/_layout') as { unitTeamIds?: number[] } | undefined;
  const isOutsideUnitTeam =
    value === 'INVOICE' && currentTeam !== null && !(layoutData?.unitTeamIds ?? []).includes(currentTeam.id);

  // v.27: no envio de nota, a unidade e o time em destaque, para quem está em várias unidades não mandar pela errada.
  // "Trocar" abre aqui mesmo o seletor dos times de unidade da pessoa (o seletor do menu fica inerte atrás do diálogo,
  // e no celular ele está dentro do menu fechado). v.38: escolher leva o rascunho junto para aquele time (antes era
  // preciso subir o arquivo de novo) e abre o mesmo rascunho lá; é só clicar em enviar de novo.
  const { organisations } = useSession();
  const currentOrganisation = useOptionalCurrentOrganisation();
  const isInUnitTeam =
    value === 'INVOICE' && currentTeam !== null && (layoutData?.unitTeamIds ?? []).includes(currentTeam.id);
  // A unidade em negrito, como na spec (v.39: sem o time; o texto é "Nota da unidade {unidade}").
  const unidade = <strong className="font-bold">{currentOrganisation?.name ?? ''}</strong>;
  // v.39: a nota é da unidade; o time é só onde a pessoa está nela. O menu lista as unidades, uma vez cada, e a nota vai
  // para o time da pessoa naquela unidade: o atual, na unidade atual; nas outras, o time de mesmo nome (o time padrão
  // tem o mesmo nome em todas as unidades) ou, sem ele, o primeiro.
  const unitChoices = useMemo(() => {
    const unitTeamIds = new Set(layoutData?.unitTeamIds ?? []);

    return organisations.flatMap((organisation) => {
      const teams = organisation.teams.filter((team) => unitTeamIds.has(team.id));
      const team =
        teams.find((candidate) => candidate.id === currentTeam?.id) ??
        teams.find((candidate) => candidate.name === currentTeam?.name) ??
        teams[0];

      return team ? [{ teamId: team.id, organisationId: organisation.id, label: organisation.name }] : [];
    });
  }, [organisations, layoutData?.unitTeamIds, currentTeam?.id, currentTeam?.name]);

  const { mutate: moveDraftUnit, isPending: isMoving } = trpc.revalle.invoice.moveDraftUnit.useMutation({
    onSuccess: ({ teamUrl }) => {
      // A mesma página do rascunho, agora no time da outra unidade. Carga inteira: o editor guarda o rascunho com o time
      // antigo e, numa navegação comum, mandaria para a lista de documentos.
      window.location.assign(`${location.pathname.replace(/^\/t\/[^/]+/, `/t/${teamUrl}`)}${location.search}`);
    },
    onError: (error) => {
      toast({
        title: t`Não foi possível trocar a unidade`,
        description: AppError.parseError(error).userMessage || t`Tente de novo.`,
        variant: 'destructive',
      });
    },
  });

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
            <Trans>Nota da unidade {unidade}</Trans>
          </p>

          {/* Só com mais de uma unidade há para onde trocar. */}
          {unitChoices.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="min-h-11 shrink-0 rounded-md px-2 font-semibold text-primary text-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                disabled={disabled || isMoving}
                data-testid="invoice-send-unit-switch"
              >
                {isMoving ? <Trans>Trocando…</Trans> : <Trans>Trocar a unidade</Trans>}
              </DropdownMenuTrigger>

              {/* Acima do diálogo de envio (z-[1000]): com o z-50 padrão, o menu abria escondido atrás dele. */}
              <DropdownMenuContent
                align="end"
                className="z-[1001] max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto"
              >
                {/* v.38: o rascunho vai junto (arquivo, quem assina e o que já foi escolhido). */}
                <DropdownMenuLabel
                  className="font-normal text-muted-foreground text-xs"
                  data-testid="invoice-send-unit-hint"
                >
                  <Trans>De que unidade é esta nota? O rascunho vai junto.</Trans>
                </DropdownMenuLabel>

                <DropdownMenuSeparator />

                {unitChoices.map((choice) => (
                  <DropdownMenuItem
                    key={choice.organisationId}
                    className="flex items-center gap-2"
                    aria-current={choice.teamId === currentTeam?.id ? 'true' : undefined}
                    disabled={isMoving}
                    data-testid={`invoice-send-unit-choice-${choice.teamId}`}
                    onSelect={() => {
                      if (choice.teamId !== currentTeam?.id) {
                        moveDraftUnit({ envelopeId, teamId: choice.teamId });
                      }
                    }}
                  >
                    <CheckIcon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        choice.teamId === currentTeam?.id ? 'opacity-100' : 'opacity-0',
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 truncate">{choice.label}</span>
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
