import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@documenso/ui/primitives/dialog';
import { Trans, useLingui } from '@lingui/react/macro';

import { DocStatusPill, errorMessage } from './contract-ui';

// REVALLE (v.35): "Ver histórico" de uma pessoa do contrato: a linha do tempo do documento dela, do mais antigo para o
// mais recente, com data e hora (horário de Brasília) e, nos passos feitos pela pessoa, o IP e o navegador. Só metadados
// (o servidor nunca manda valor de campo, código, CPF inteiro, data de nascimento nem link). Tela cheia no celular.

export type HistoryTarget = { queueId: string; name: string; email: string };

// Pontos da linha do tempo: o que é bom, o que é ruim e o resto.
const GOOD = new Set(['SIGNED', 'DOCUMENT_COMPLETED', 'CODE_CONFIRMED', 'IDENTITY_CONFIRMED', 'SIGNED_COPY_SENT']);
const BAD = new Set(['REJECTED', 'LINK_LOCKED', 'CODE_FAILED', 'IDENTITY_FAILED', 'EXPIRED', 'DOCUMENT_CANCELLED']);

export const ContractHistoryDialog = ({
  contractId,
  target,
  onClose,
}: {
  contractId: string;
  target: HistoryTarget | null;
  onClose: () => void;
}) => {
  const { t } = useLingui();

  const query = trpc.revalle.collaboratorContract.page.history.useQuery(
    { contractId, queueId: target?.queueId ?? '' },
    { enabled: target !== null, retry: 1 },
  );

  const data = query.data;
  const person = data?.person;

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[100dvh] max-h-[100dvh] flex-col gap-0 rounded-none border-0 p-0 sm:h-auto sm:max-h-[85vh] sm:max-w-2xl sm:rounded-3xl sm:border"
        data-testid="contract-history-dialog"
      >
        <DialogHeader className="border-border border-b px-5 pt-5 pb-4 text-left sm:px-6 sm:pt-6">
          <DialogTitle className="pr-10">
            <Trans>Histórico</Trans>
          </DialogTitle>
          <DialogDescription className="break-words">
            {target ? (
              <>
                <span className="font-semibold text-foreground">{person?.name || target.name || target.email}</span>
                <span className="block break-all">{person?.email ?? target.email}</span>
              </>
            ) : null}
          </DialogDescription>
          {person && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-muted-foreground text-sm">
              <DocStatusPill status={person.status} />
              {person.cpfMasked && <span className="tabular-nums">CPF {person.cpfMasked}</span>}
              <PersonSummary openedAt={person.openedAt} resendCount={person.resendCount} />
            </div>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6" data-testid="contract-history-body">
          {data ? (
            data.events.length > 0 ? (
              <>
                <p className="mb-3 text-muted-foreground text-xs">
                  <Trans>Do mais antigo para o mais recente. Horário de Brasília.</Trans>
                </p>
                {data.viewsOmitted && (
                  <p className="mb-3 font-semibold text-muted-foreground text-xs" data-testid="history-views-omitted">
                    <Trans>
                      A pessoa abriu o documento muitas vezes: as visualizações mais recentes ficaram de fora. Os outros
                      passos aparecem todos.
                    </Trans>
                  </p>
                )}
                <ol className="relative flex flex-col gap-4 border-border border-l pl-5" data-testid="history-events">
                  {data.events.map((event) => (
                    <li key={event.id} className="relative" data-testid="history-event" data-kind={event.kind}>
                      <span
                        className={cn(
                          'absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-popover',
                          GOOD.has(event.kind) ? 'bg-success' : BAD.has(event.kind) ? 'bg-destructive' : 'bg-primary',
                        )}
                        aria-hidden
                      />
                      <p className="break-words font-semibold text-sm">{event.label}</p>
                      <p className="text-muted-foreground text-xs tabular-nums">
                        <time dateTime={new Date(event.at).toISOString()}>{formatRevalleDateTime(event.at)}</time>
                        {event.detail ? ` · ${event.detail}` : null}
                      </p>
                      {(event.ipAddress || event.browser) && (
                        <p className="break-words text-muted-foreground text-xs">
                          {[event.ipAddress ? `IP ${event.ipAddress}` : null, event.browser]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="py-6 text-center text-muted-foreground text-sm" data-testid="history-empty">
                {person?.status === 'QUEUED' ? (
                  <Trans>Ainda na fila: nada aconteceu com este documento.</Trans>
                ) : (
                  <Trans>Nada registrado ainda.</Trans>
                )}
              </p>
            )
          ) : (
            <div className="flex flex-col items-center gap-3 py-6 text-center text-muted-foreground text-sm">
              {query.isError ? (
                <>
                  <p>{errorMessage(query.error, t`Não foi possível carregar o histórico. Tente de novo.`)}</p>
                  <Button variant="outline" onClick={() => void query.refetch()}>
                    <Trans>Tentar de novo</Trans>
                  </Button>
                </>
              ) : (
                <p>
                  <Trans>Carregando…</Trans>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="border-border border-t px-5 py-4 sm:px-6">
          <Button variant="outline" className="w-full sm:w-auto" onClick={onClose}>
            <Trans>Fechar</Trans>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const PersonSummary = ({ openedAt, resendCount }: { openedAt: Date | null; resendCount: number }) => {
  const opened = openedAt ? formatRevalleDateTime(openedAt) : null;

  return (
    <span className="tabular-nums" data-testid="history-summary">
      {opened ? <Trans>Abriu em {opened}</Trans> : <Trans>Ainda não abriu o link</Trans>}
      {' · '}
      <Trans>Reenvios: {resendCount}</Trans>
    </span>
  );
};
