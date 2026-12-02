import { trpc } from '@documenso/trpc/react';
import { Label } from '@documenso/ui/primitives/label';
import { RadioGroup, RadioGroupItem } from '@documenso/ui/primitives/radio-group';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { FileTextIcon } from 'lucide-react';

/**
 * REVALLE (v.30): no "Editar" da página Pessoas, ao trocar a unidade principal, as notas que a pessoa já enviou por
 * outras unidades podem ir junto ("Levar também…", padrão Não). Sem nota assim, não aparece. A lista (título e unidade)
 * é só da tela do admin.
 */
export const SentInvoicesQuestion = ({
  userId,
  organisationId,
  unitName,
  teamName,
  value,
  disabled,
  onChange,
}: {
  userId: number;
  organisationId: string;
  unitName: string;
  teamName: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) => {
  const { t } = useLingui();
  const { data, isPending, isError } = trpc.revalle.people.sentInvoices.useQuery(
    { userId, organisationId },
    { refetchOnWindowFocus: false, gcTime: 0 },
  );

  if (isPending) {
    return <div className="h-16 animate-pulse rounded-lg bg-muted" aria-hidden />;
  }

  if (isError) {
    return (
      <p className="rounded-lg border p-3 text-muted-foreground text-sm">
        <Trans>Não deu para ver as notas que esta pessoa enviou. Elas ficam onde estão.</Trans>
      </p>
    );
  }

  if (!data || data.total === 0) {
    return null;
  }

  const total = data.total;
  const more = total - data.invoices.length;

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-bg/60 p-3 text-sm"
      aria-labelledby="person-sent-invoices-title"
      data-testid="person-sent-invoices"
    >
      <p id="person-sent-invoices-title" className="font-semibold">
        {t`${plural(total, {
          one: 'Levar também a # nota que esta pessoa já enviou para',
          other: 'Levar também as # notas que esta pessoa já enviou para',
        })} ${unitName} · ${teamName}?`}
      </p>

      <ul className="flex flex-col gap-1">
        {data.invoices.map((invoice) => {
          const fromUnit = invoice.unitName;
          const fromTeam = invoice.teamName;

          return (
            <li key={invoice.envelopeId} className="flex min-w-0 items-start gap-1.5">
              <FileTextIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-words">
                {invoice.title}{' '}
                <span className="text-muted-foreground text-xs">
                  <Trans>
                    (hoje em {fromUnit} · {fromTeam})
                  </Trans>
                </span>
              </span>
            </li>
          );
        })}
        {more > 0 && (
          <li className="text-muted-foreground text-xs">
            <Trans>e mais {more}</Trans>
          </li>
        )}
      </ul>

      <RadioGroup
        value={value ? 'yes' : 'no'}
        onValueChange={(next) => onChange(next === 'yes')}
        className="flex flex-wrap gap-5"
        disabled={disabled}
      >
        <div className="flex items-center gap-2">
          <RadioGroupItem id="person-sent-invoices-yes" value="yes" />
          <Label htmlFor="person-sent-invoices-yes" className="font-normal">
            <Trans>Sim, levar as notas</Trans>
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem id="person-sent-invoices-no" value="no" />
          <Label htmlFor="person-sent-invoices-no" className="font-normal">
            <Trans>Não, deixar onde estão</Trans>
          </Label>
        </div>
      </RadioGroup>

      <p className="text-muted-foreground text-xs">
        <Trans>
          As versões de cada nota vão juntas. O Financeiro da unidade nova passa a ver as notas; o da unidade antiga
          deixa de ver.
        </Trans>
      </p>
    </section>
  );
};
