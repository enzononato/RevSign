import { ADMIN_DOCUMENT_TYPE_LABELS } from '@documenso/lib/revalle/admin-documents/filters';
import { signatureSummary, unitTeamLabel } from '@documenso/lib/revalle/admin-documents/row';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import type { TAdminDocumentsFindResponse } from '@documenso/trpc/server/revalle-router/admin-documents/schema';
import { cn } from '@documenso/ui/lib/utils';
import { Trans } from '@lingui/react/macro';
import { Trash2Icon } from 'lucide-react';
import { Link } from 'react-router';

import { DocumentStatus } from '~/components/general/document/document-status';

/** Colunas no computador (no celular, cada documento é um cartão). O cabeçalho usa a mesma grade. */
export const ADMIN_DOCUMENTS_GRID =
  'lg:grid lg:grid-cols-[6.5rem_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-4';

/** REVALLE (v.33): um documento em Admin → Documentos. Sem conteúdo: só a situação e quem falta assinar. */
export const AdminDocumentRow = ({ row }: { row: TAdminDocumentsFindResponse['rows'][number] }) => {
  const senderName = row.senderName?.trim() || row.senderEmail;
  const [day, time] = formatRevalleDateTime(row.date).split(' ');

  return (
    <li className={cn('flex flex-col gap-2 p-4 text-sm', ADMIN_DOCUMENTS_GRID)} data-testid="admin-document-row">
      <p className="text-muted-foreground text-xs tabular-nums lg:text-sm">
        <span className="lg:block">{day}</span> <span className="lg:block">{time}</span>
      </p>

      <div className="min-w-0">
        <Link
          to={`/admin/documents/${row.id}`}
          className="block break-words font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:line-clamp-2"
          title={row.title}
        >
          {row.title}
        </Link>
        <p className="mt-0.5 text-muted-foreground text-xs">{ADMIN_DOCUMENT_TYPE_LABELS[row.type]}</p>
      </div>

      <div className="min-w-0">
        <p className="truncate" title={senderName}>
          <span className="text-muted-foreground lg:hidden">
            <Trans>Enviado por</Trans>{' '}
          </span>
          {senderName}
        </p>
        <p className="truncate text-muted-foreground text-xs" title={row.senderEmail}>
          {row.senderEmail}
        </p>
      </div>

      <p className="min-w-0 break-words text-muted-foreground lg:text-foreground">{unitTeamLabel(row)}</p>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 lg:block">
        {row.situation === 'DELETED' ? (
          <span className="inline-flex h-7 w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-danger-bg px-2.5 font-semibold text-[13px] text-destructive">
            <Trash2Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <Trans>Excluído</Trans>
          </span>
        ) : (
          <DocumentStatus status={row.situation} pill />
        )}
        <p className="min-w-0 break-words text-muted-foreground text-xs lg:mt-1">{signatureSummary(row.signers)}</p>
      </div>
    </li>
  );
};
