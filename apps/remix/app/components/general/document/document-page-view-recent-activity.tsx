import { REVALLE_DEFAULT_LOCALE } from '@documenso/lib/revalle/locale'; // REVALLE (v.54): tempo relativo em pt-BR
import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import { formatDocumentAuditLogAction } from '@documenso/lib/utils/document-audit-logs';
import { formatDocumentsPath } from '@documenso/lib/utils/teams'; // REVALLE:
import { trpc } from '@documenso/trpc/react';
import { AnimateGenericFadeInOut } from '@documenso/ui/components/animate/animate-generic-fade-in-out';
import { cn } from '@documenso/ui/lib/utils';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { AlertTriangle, CheckCheckIcon, CheckIcon, Loader, MailOpen } from 'lucide-react';
import { DateTime } from 'luxon';
import { useMemo } from 'react';
import { useParams } from 'react-router'; // REVALLE:
import { match } from 'ts-pattern';

import { SendReceiptList } from '~/components/revalle/receipts/send-receipt-list'; // REVALLE:
import { useSendStatus } from '~/components/revalle/receipts/use-send-status'; // REVALLE:
import { useOptionalCurrentTeam } from '~/providers/team'; // REVALLE:

export type DocumentPageViewRecentActivityProps = {
  documentId: number;
  userId: number;
};

export const DocumentPageViewRecentActivity = ({ documentId, userId }: DocumentPageViewRecentActivityProps) => {
  const { _, i18n } = useLingui();

  const { data, isLoading, isLoadingError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } =
    trpc.document.auditLog.find.useInfiniteQuery(
      {
        documentId,
        filterForRecentActivity: true,
        orderByColumn: 'createdAt',
        orderByDirection: 'asc',
        perPage: 10,
      },
      {
        getNextPageParam: (lastPage) => lastPage.nextCursor,
      },
    );

  const documentAuditLogs = useMemo(() => (data?.pages ?? []).flatMap((page) => page.data), [data]);

  // REVALLE: os comprovantes de envio, com o link do PDF, numa parte própria embaixo da atividade.
  const team = useOptionalCurrentTeam();
  const { id: envelopeId } = useParams();
  const { data: sendStatus } = useSendStatus({ teamUrl: team?.url, envelopeId });

  return (
    // REVALLE v3: cartão macio
    <section className="flex flex-col rounded-card bg-card shadow-card dark:shadow-[0_0_0_1px_hsl(var(--border))]">
      <div className="flex flex-row items-center justify-between border-b px-5 py-3">
        <h1 className="font-display font-extrabold text-[17px] text-foreground">
          <Trans>Recent activity</Trans>
        </h1>

        {/* Can add dropdown menu here for additional options. */}
      </div>

      {isLoading && (
        <div className="flex h-full items-center justify-center py-16">
          <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {isLoadingError && (
        <div className="flex h-full flex-col items-center justify-center py-16">
          <p className="text-foreground/80 text-sm">
            <Trans>Unable to load document history</Trans>
          </p>
          <button
            onClick={async () => refetch()}
            className="mt-2 text-foreground/70 text-sm hover:text-muted-foreground"
          >
            <Trans>Click here to retry</Trans>
          </button>
        </div>
      )}

      <AnimateGenericFadeInOut>
        {data && (
          <ul role="list" className="space-y-6 p-4">
            {hasNextPage && (
              <li className="relative flex gap-x-4">
                <div className="absolute top-0 -bottom-6 left-0 flex w-6 justify-center">
                  <div className="w-px bg-border" />
                </div>

                <div className="relative flex h-6 w-6 flex-none items-center justify-center bg-card">
                  <div className="h-1.5 w-1.5 rounded-full bg-card ring-1 ring-border" />
                </div>

                <button
                  onClick={async () => fetchNextPage()}
                  className="text-foreground/70 text-xs hover:text-muted-foreground"
                >
                  {isFetchingNextPage ? _(msg`Loading...`) : _(msg`Load older activity`)}
                </button>
              </li>
            )}

            {documentAuditLogs.length === 0 && (
              <div className="flex items-center justify-center py-4">
                <p className="text-muted-foreground text-sm">
                  <Trans>No recent activity</Trans>
                </p>
              </div>
            )}

            {documentAuditLogs.map((auditLog, auditLogIndex) => (
              <li key={auditLog.id} className="relative flex gap-x-4">
                <div
                  className={cn(
                    auditLogIndex === documentAuditLogs.length - 1 ? 'h-6' : '-bottom-6',
                    'absolute top-0 left-0 flex w-6 justify-center',
                  )}
                >
                  <div className="w-px bg-border" />
                </div>

                <div className="relative flex h-6 w-6 flex-none items-center justify-center bg-card text-foreground/40">
                  {match(auditLog.type)
                    .with(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_COMPLETED, () => (
                      <div className="rounded-full border border-border bg-card p-1">
                        <CheckCheckIcon className="h-3 w-3" aria-hidden="true" />
                      </div>
                    ))
                    .with(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_COMPLETED, () => (
                      <div className="rounded-full border border-border bg-card p-1">
                        <CheckIcon className="h-3 w-3" aria-hidden="true" />
                      </div>
                    ))
                    .with(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_REJECTED, () => (
                      <div className="rounded-full border border-border bg-card p-1">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      </div>
                    ))
                    .with(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_OPENED, () => (
                      <div className="rounded-full border border-border bg-card p-1">
                        <MailOpen className="h-3 w-3" aria-hidden="true" />
                      </div>
                    ))
                    .otherwise(() => (
                      <div className="h-1.5 w-1.5 rounded-full bg-card ring-1 ring-border" />
                    ))}
                </div>

                <p
                  className="flex-auto truncate py-0.5 text-muted-foreground text-xs leading-5"
                  title={formatDocumentAuditLogAction(i18n, auditLog, userId).description}
                >
                  {formatDocumentAuditLogAction(i18n, auditLog, userId).description}
                </p>

                <time className="flex-none py-0.5 text-muted-foreground text-xs leading-5">
                  {DateTime.fromJSDate(auditLog.createdAt)
                    .setLocale(REVALLE_DEFAULT_LOCALE)
                    .toRelative({ style: 'short' })}
                </time>
              </li>
            ))}
          </ul>
        )}
      </AnimateGenericFadeInOut>

      {sendStatus && sendStatus.receipts.length > 0 && team && envelopeId && (
        <SendReceiptList
          receipts={sendStatus.receipts}
          max={5}
          moreHref={`${formatDocumentsPath(team.url)}/${envelopeId}/logs`}
          className="border-t px-4 py-4"
        />
      )}
    </section>
  );
};
