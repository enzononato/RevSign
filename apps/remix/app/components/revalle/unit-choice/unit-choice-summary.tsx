import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Trans, useLingui } from '@lingui/react/macro';
import { Building2Icon } from 'lucide-react';

/**
 * REVALLE (v.27, Task 3): bloco só de leitura "Suas unidades" no perfil, depois de a pessoa confirmar. Unidades e
 * times em que está, a principal e (Financeiro/Contabilidade) as notas que acompanha. Mudar, só com o TI.
 */
export const UnitChoiceSummary = ({ className }: { className?: string }) => {
  const { t } = useLingui();
  const { data } = trpc.revalle.unitChoice.get.useQuery(undefined, { retry: false });

  if (!data?.isCompanyAccount || !data.confirmedAt) {
    return null;
  }

  const units = data.units.filter((unit) => unit.isMember || unit.inTeam);
  const coverage = data.units.filter((unit) => data.coverageOrganisationIds.includes(unit.organisationId));

  return (
    <section
      className={cn(
        'flex flex-col gap-4 rounded-card bg-card p-5 shadow-card md:p-6 dark:shadow-[0_0_0_1px_hsl(var(--border))]',
        className,
      )}
      data-testid="unit-choice-summary"
    >
      <h2 className="font-display font-extrabold text-[18px] leading-tight tracking-[-0.02em]">
        <Trans>Suas unidades</Trans>
      </h2>

      {units.length > 0 ? (
        <ul className="flex flex-col">
          {units.map((unit) => (
            <li
              key={unit.organisationId}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 border-border border-b py-2.5 last:border-0"
            >
              <Building2Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="font-semibold text-[14.5px]">{unit.name}</span>
              <span className="text-[14px] text-muted-foreground">
                {unit.currentTeamNames.length > 0 ? unit.currentTeamNames.join(', ') : t`Sem time`}
              </span>
              {unit.organisationId === data.primaryOrganisationId && (
                <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 font-semibold text-[12px] text-muted-foreground">
                  <Trans>Unidade principal</Trans>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-muted-foreground">
          <Trans>Sem unidade</Trans>
        </p>
      )}

      {(data.isFinance || data.isAccounting) && (
        <p className="text-[14px] leading-snug">
          <span className="font-semibold">
            <Trans>Notas fiscais que você acompanha</Trans>:
          </span>{' '}
          <span className="text-muted-foreground">
            {coverage.length > 0 ? coverage.map((unit) => unit.name).join(', ') : t`nenhuma unidade`}
          </span>
        </p>
      )}

      <p className="text-[13px] text-muted-foreground">
        <Trans>Para mudar, fale com o TI</Trans>
      </p>
    </section>
  );
};
