import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import {
  type FarolMonth,
  farolMonthLabel,
  farolMonthOptions,
  isFarolMonth,
  lastClosedFarolMonth,
} from '@documenso/lib/revalle/farol/month';
import { FAROL_ALL_UNITS } from '@documenso/lib/revalle/farol/types';
import { releaseNotesOfMonth } from '@documenso/lib/revalle/release-notes';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { DownloadIcon, PrinterIcon, RefreshCwIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';

import { FarolNumbers, FarolRanking, FarolReleases } from '~/components/revalle/farol/farol-blocks';
import { appMetaTags } from '~/utils/meta';

// REVALLE (v.30): Admin → Farol mensal (só admin do sistema; o layout do admin já barra os outros).

export function meta() {
  return appMetaTags(msg`Farol mensal`);
}

// Na impressão só o farol aparece: a casca azul, o menu do admin e os botões ficam de fora.
const PRINT_STYLE = `
@media print {
  @page { margin: 14mm; }
  body * { visibility: hidden !important; }
  [data-farol-print], [data-farol-print] * { visibility: visible !important; }
  [data-farol-print] { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0 !important; }
  html, body { background: #fff !important; }
}
`;

const MONTH_PARAM = 'mes';
const UNIT_PARAM = 'unidade';

export default function AdminFarolMensalPage() {
  const { t } = useLingui();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const months = useMemo(() => farolMonthOptions(new Date(), 24), []);
  const requestedMonth = searchParams.get(MONTH_PARAM) ?? '';
  const month: FarolMonth =
    isFarolMonth(requestedMonth) && months.includes(requestedMonth) ? requestedMonth : lastClosedFarolMonth();
  const unitKey = searchParams.get(UNIT_PARAM) || FAROL_ALL_UNITS;

  const { data, isPending, isError, refetch, isFetching } = trpc.revalle.farol.get.useQuery(
    { month, unitKey },
    { placeholderData: (previous) => previous, retry: false },
  );
  const { mutateAsync: recalculate, isPending: isRecalculating } = trpc.revalle.farol.recalculate.useMutation();

  const view = data && data.month === month && data.unitKey === unitKey ? data : null;
  const units = data?.units ?? [];
  const releases = releaseNotesOfMonth(month);
  const monthLabel = farolMonthLabel(month);

  const setParam = (name: string, value: string) => {
    const next = new URLSearchParams(searchParams);

    next.set(name, value);
    setSearchParams(next, { replace: true });
  };

  const generatedAt = view?.snapshot ? formatRevalleDateTime(view.snapshot.generatedAt) : '';

  const csvHref = `/admin/farol-mensal/csv?${new URLSearchParams({ [MONTH_PARAM]: month, [UNIT_PARAM]: unitKey })}`;

  const onRecalculate = async () => {
    try {
      await recalculate({ month, unitKey });
      toast({ title: t`Retrato de ${monthLabel} recalculado e gravado.` });
      await refetch();
    } catch {
      toast({ title: t`Não foi possível recalcular. Tente de novo.`, variant: 'destructive' });
    }
  };

  return (
    <div data-farol-print data-testid="farol-page">
      <style>{PRINT_STYLE}</style>

      <div className="flex flex-col gap-2">
        <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
          <Trans>Farol mensal</Trans>
        </h2>
        <p className="max-w-2xl text-muted-foreground text-sm print:hidden">
          <Trans>
            O resumo do mês: quem acessou, documentos e notas fiscais, erros e as unidades que mais usaram, comparado
            com o mês anterior. No dia 1, às 06:00, o retrato do mês que fechou fica gravado.
          </Trans>
        </p>
      </div>

      <div className="mt-5 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end print:hidden">
        <div className="flex min-w-0 flex-col gap-1.5 md:w-56">
          <label htmlFor="farol-month" className="font-semibold text-[13px] text-muted-foreground">
            <Trans>Mês</Trans>
          </label>
          <Select value={month} onValueChange={(value) => setParam(MONTH_PARAM, value)}>
            <SelectTrigger id="farol-month" className="h-11" data-testid="farol-month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((option, index) => {
                const optionLabel = farolMonthLabel(option);

                return (
                  <SelectItem key={option} value={option} className="min-h-11">
                    {index === 0 ? t`${optionLabel} (parcial)` : optionLabel}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5 md:w-56">
          <label htmlFor="farol-unit" className="font-semibold text-[13px] text-muted-foreground">
            <Trans>Unidade</Trans>
          </label>
          <Select value={unitKey} onValueChange={(value) => setParam(UNIT_PARAM, value)}>
            <SelectTrigger id="farol-unit" className="h-11" data-testid="farol-unit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FAROL_ALL_UNITS} className="min-h-11">
                <Trans>Todas as unidades</Trans>
              </SelectItem>
              {units.map((unit) => (
                <SelectItem key={unit.key} value={unit.key} className="min-h-11">
                  {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap gap-2 md:ml-auto">
          <Button asChild variant="outline">
            <a href={csvHref} download data-testid="farol-csv">
              <DownloadIcon className="mr-2 h-4 w-4" aria-hidden />
              <Trans>Baixar planilha (.csv)</Trans>
            </a>
          </Button>
          <Button variant="outline" onClick={() => window.print()} data-testid="farol-print">
            <PrinterIcon className="mr-2 h-4 w-4" aria-hidden />
            <Trans>Imprimir / PDF</Trans>
          </Button>
        </div>
      </div>

      {isPending && !view && (
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={`skeleton-${index}`} className="h-32 animate-pulse rounded-[16px] bg-muted" />
          ))}
        </div>
      )}

      {isError && !view && (
        <div className="mt-8 rounded-lg border p-6 text-center text-muted-foreground text-sm">
          <p>
            <Trans>Não foi possível carregar o farol.</Trans>
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
            <Trans>Tentar de novo</Trans>
          </Button>
        </div>
      )}

      {view && (
        <div className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
          <div
            className="mt-6 flex flex-col gap-3 rounded-[16px] bg-muted/60 p-4 md:flex-row md:items-center md:justify-between print:bg-transparent print:p-0"
            data-testid="farol-status"
            data-state={view.state}
            data-snapshot={view.snapshot ? view.snapshot.source : 'none'}
          >
            <div className="min-w-0">
              <p className="font-bold text-[15px]">
                {view.data.unitName} · {monthLabel}
              </p>
              <p className="mt-0.5 text-muted-foreground text-sm">
                {view.state === 'partial' ? (
                  <Trans>Mês corrente: parcial, números até agora.</Trans>
                ) : view.snapshot ? (
                  view.snapshot.source === 'JOB' ? (
                    <Trans>Mês fechado. Retrato gravado em {generatedAt}.</Trans>
                  ) : (
                    <Trans>Mês fechado. Retrato recalculado pelo admin em {generatedAt}.</Trans>
                  )
                ) : (
                  <Trans>
                    Mês fechado sem retrato gravado: números calculados agora. "Recalcular" grava o retrato.
                  </Trans>
                )}
              </p>
            </div>

            {view.state === 'closed' && (
              <Button
                variant="outline"
                className="w-fit shrink-0 print:hidden"
                loading={isRecalculating}
                onClick={() => void onRecalculate()}
                data-testid="farol-recalculate"
              >
                {!isRecalculating && <RefreshCwIcon className="mr-2 h-4 w-4" aria-hidden />}
                <Trans>Recalcular</Trans>
              </Button>
            )}
          </div>

          <FarolNumbers data={view.data} previous={view.previous} month={month} />
          <FarolRanking data={view.data} />
          <FarolReleases releases={releases} />

          <p className="mt-8 text-muted-foreground text-xs">
            <Trans>
              Limites do mês no horário de Brasília. Só contagens: nenhum nome, e-mail ou CPF. O que cada número quer
              dizer está em revalle/docs/farol.md.
            </Trans>
          </p>
        </div>
      )}
    </div>
  );
}
