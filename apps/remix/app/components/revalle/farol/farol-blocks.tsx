import {
  compareFarolValue,
  FAROL_BLOCK_LABELS,
  FAROL_METRICS,
  type FarolBlock,
  type FarolMetric,
  farolTrendTone,
  formatFarolTrend,
  formatFarolValue,
} from '@documenso/lib/revalle/farol/metrics';
import { type FarolMonth, farolMonthLabel, previousFarolMonth } from '@documenso/lib/revalle/farol/month';
import type { TFarolData, TFarolRankRow } from '@documenso/lib/revalle/farol/types';
import type { ReleaseNote } from '@documenso/lib/revalle/release-notes';
import { cn } from '@documenso/ui/lib/utils';
import { Trans } from '@lingui/react/macro';
import { ArrowRightIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';

/**
 * REVALLE (v.30): blocos do farol mensal (números com a comparação, ranking com barras simples e as versões do mês).
 * Cartões brancos, números em Nunito pesada e tabulares, variação como pílula de par fundo + texto (DESIGN.md).
 */

const TONE_CLASS = {
  good: 'bg-success-bg text-success',
  bad: 'bg-danger-bg text-destructive',
  neutral: 'bg-muted text-muted-foreground',
} as const;

const BLOCK_ORDER: FarolBlock[] = ['people', 'documents', 'invoices', 'errors'];

const BLOCK_NOTES: Partial<Record<FarolBlock, ReactNode>> = {
  invoices: <Trans>Uso principal. A conferência conta as notas enviadas no mês.</Trans>,
  errors: <Trans>Quando existe a lista correspondente, o número leva até ela.</Trans>,
};

type StatTileProps = {
  metric: FarolMetric;
  data: TFarolData;
  previous: TFarolData | null;
  month: FarolMonth;
};

const StatTile = ({ metric, data, previous, month }: StatTileProps) => {
  const value = metric.value(data);
  const previousValue = previous ? metric.value(previous) : null;
  const trend = compareFarolValue(value, previousValue);
  const tone = farolTrendTone(trend, metric.goodWhen);
  const previousLabel = farolMonthLabel(previousFarolMonth(month)).split(' ')[0];
  const href = metric.link?.(month);
  const previousText = formatFarolValue(previousValue, metric.format);

  return (
    <div
      className="flex min-w-0 flex-col justify-between gap-3 rounded-[16px] border bg-card p-4 print:break-inside-avoid"
      data-testid={`farol-metric-${metric.key}`}
      data-value={value ?? ''}
    >
      <p className="font-semibold text-[13px] text-muted-foreground leading-snug">{metric.label}</p>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="font-display font-extrabold text-[28px] tabular-nums leading-none tracking-[-0.02em]">
          {formatFarolValue(value, metric.format)}
        </p>

        <span
          className={cn(
            'inline-flex h-6 items-center rounded-full px-2.5 font-semibold text-[12.5px] tabular-nums',
            TONE_CLASS[tone],
          )}
          title={previousValue === null ? undefined : `${previousLabel}: ${previousText}`}
        >
          {formatFarolTrend(trend)}
        </span>
      </div>

      <p className="text-[12.5px] text-muted-foreground">
        {previousValue === null ? (
          <Trans>Sem número do mês anterior.</Trans>
        ) : (
          <Trans>
            Em {previousLabel}: {previousText}
          </Trans>
        )}
      </p>

      {href && (
        <Link
          to={href}
          className="inline-flex w-fit items-center gap-1 font-bold text-brand-text text-sm hover:underline print:hidden"
        >
          <Trans>Ver a lista</Trans>
          <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
};

export type FarolNumbersProps = {
  data: TFarolData;
  previous: TFarolData | null;
  month: FarolMonth;
};

export const FarolNumbers = ({ data, previous, month }: FarolNumbersProps) => (
  <>
    {BLOCK_ORDER.map((block, index) => (
      <section key={block} className="mt-8 print:mt-5 print:break-inside-avoid" aria-labelledby={`farol-${block}`}>
        <h3 id={`farol-${block}`} className="font-bold font-display text-lg tracking-[-0.02em]">
          {index + 1}. {FAROL_BLOCK_LABELS[block]}
        </h3>
        {BLOCK_NOTES[block] && <p className="mt-1 text-muted-foreground text-sm">{BLOCK_NOTES[block]}</p>}

        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3 min-[420px]:grid-cols-2 print:grid-cols-3">
          {FAROL_METRICS.filter((metric) => metric.block === block).map((metric) => (
            <StatTile key={metric.key} metric={metric} data={data} previous={previous} month={month} />
          ))}
        </div>
      </section>
    ))}
  </>
);

const RANK_LIMIT = 10;

type RankListProps = {
  title: ReactNode;
  rows: TFarolRankRow[];
  testId: string;
  empty: ReactNode;
};

const RankList = ({ title, rows, testId, empty }: RankListProps) => {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : rows.slice(0, RANK_LIMIT);
  const max = Math.max(1, ...rows.map((row) => row.documentsSent));
  const total = rows.length;

  return (
    <div className="min-w-0 rounded-[16px] border bg-card p-4 print:break-inside-avoid" data-testid={testId}>
      <h4 className="font-bold text-[15px]">{title}</h4>

      {rows.length === 0 ? (
        <p className="mt-3 text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ol className="mt-3 flex flex-col gap-3">
          {visible.map((row, index) => {
            const documentsSent = row.documentsSent;
            const invoicesSent = row.invoicesSent;
            const peopleSignedIn = row.peopleSignedIn;

            return (
              <li key={row.key} className="min-w-0" data-testid={`${testId}-row`}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate font-semibold text-sm">
                    <span className="mr-1.5 text-muted-foreground tabular-nums">{index + 1}.</span>
                    {row.name}
                    {row.unitName && <span className="font-normal text-muted-foreground"> · {row.unitName}</span>}
                  </p>
                  <p className="shrink-0 font-display font-extrabold text-sm tabular-nums">{documentsSent}</p>
                </div>

                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-full rounded-full bg-primary print:bg-black"
                    style={{ width: `${Math.round((documentsSent / max) * 100)}%` }}
                  />
                </div>

                <p className="mt-1 text-[12.5px] text-muted-foreground tabular-nums">
                  <Trans>
                    {documentsSent} documentos · {invoicesSent} notas · {peopleSignedIn} pessoas acessaram
                  </Trans>
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {total > RANK_LIMIT && (
        <button
          type="button"
          className="mt-3 min-h-11 font-bold text-brand-text text-sm hover:underline print:hidden"
          onClick={() => setShowAll((value) => !value)}
        >
          {showAll ? <Trans>Ver só os 10 primeiros</Trans> : <Trans>Ver todos ({total})</Trans>}
        </button>
      )}
    </div>
  );
};

export const FarolRanking = ({ data }: { data: TFarolData }) => (
  <section className="mt-8 print:mt-5" aria-labelledby="farol-ranking">
    <h3 id="farol-ranking" className="font-bold font-display text-lg tracking-[-0.02em]">
      <Trans>5. Unidades e setores que mais usaram</Trans>
    </h3>
    <p className="mt-1 text-muted-foreground text-sm">
      <Trans>Pela quantidade de documentos enviados no mês. Só nomes de unidade e time, nunca de pessoas.</Trans>
    </p>

    <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2 print:grid-cols-2">
      <RankList
        title={<Trans>Por unidade</Trans>}
        rows={data.ranking.units}
        testId="farol-rank-units"
        empty={<Trans>Nenhuma unidade cadastrada.</Trans>}
      />
      <RankList
        title={<Trans>Por time (setor)</Trans>}
        rows={data.ranking.teams}
        testId="farol-rank-teams"
        empty={<Trans>Nenhum time usou o RevSign neste mês.</Trans>}
      />
    </div>
  </section>
);

export const ReleaseNoteCard = ({ note, className }: { note: ReleaseNote; className?: string }) => (
  <article
    className={cn('rounded-[16px] border bg-card p-4 print:break-inside-avoid', className)}
    data-testid="release-note"
    data-version={note.version}
  >
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h4 className="font-display font-extrabold text-[17px] tracking-[-0.02em]">{note.version}</h4>
      <p className="font-semibold text-[15px]">{note.title}</p>
      <p className="text-muted-foreground text-sm tabular-nums">{note.date.split('-').reverse().join('/')}</p>
    </div>

    <ul className="mt-2 list-disc space-y-1 pl-5 text-[14.5px] leading-relaxed">
      {note.changes.map((change) => (
        <li key={change}>{change}</li>
      ))}
    </ul>

    {note.later.length > 0 && (
      <div className="mt-3">
        <p className="font-semibold text-muted-foreground text-sm">
          <Trans>Ficou para depois</Trans>
        </p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground text-sm">
          {note.later.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    )}
  </article>
);

export const FarolReleases = ({ releases }: { releases: ReleaseNote[] }) => (
  <section className="mt-8 print:mt-5" aria-labelledby="farol-releases">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id="farol-releases" className="font-bold font-display text-lg tracking-[-0.02em]">
        <Trans>6. O que mudou no mês</Trans>
      </h3>
      <Link to="/novidades" className="font-bold text-brand-text text-sm hover:underline print:hidden">
        <Trans>Todas as novidades</Trans>
      </Link>
    </div>

    {releases.length === 0 ? (
      <p className="mt-3 text-muted-foreground text-sm">
        <Trans>Nenhuma versão publicada neste mês.</Trans>
      </p>
    ) : (
      <div className="mt-3 flex flex-col gap-3" data-testid="farol-releases">
        {releases.map((note) => (
          <ReleaseNoteCard key={note.version} note={note} />
        ))}
      </div>
    )}
  </section>
);
