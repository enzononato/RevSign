import { toFormPreviewData } from '@documenso/lib/revalle/forms/preview';
import type { RevalleFormFilters, RevalleFormSignState } from '@documenso/lib/server-only/revalle/forms/results';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@documenso/ui/primitives/alert-dialog';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@documenso/ui/primitives/tabs';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { CopyIcon, DownloadIcon, ExternalLinkIcon, EyeIcon, PencilIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { renderSVG } from 'uqr';

import {
  EmptyState,
  errorMessage,
  formatCount,
  formatShortDateTime,
  PageCard,
} from '~/components/revalle/collaborator-contract-page/contract-ui';
import { InvoiceStatePill, type InvoiceTone } from '~/components/revalle/invoice/invoice-ui';

import { FormLinkBulk, FormLinkSendButton } from './form-link-notice';
import { FormPreviewDialog } from './form-preview-dialog';
import { FormTrackingTeamsCard } from './form-tracking-teams';
import {
  FORMS_PATH,
  FormStatePill,
  formCsvPath,
  formEditPath,
  formKindLabel,
  formSignedPath,
  publicFormUrl,
} from './forms-ui';

// REVALLE (v.57): a página de um formulário: link e QR code para compartilhar, encerrar/reabrir, as respostas com
// filtros, "Quem falta", planilha e, no termo com assinatura, o PDF assinado de cada pessoa.
// v.63: "Times que acompanham". Quem acompanha vê a página só para ler: sem Editar, Encerrar/Reabrir e Apagar (o servidor
// também recusa), com as respostas das revendas dele.

const ALL = '__all';

const SIGN_TONES: Record<RevalleFormSignState, InvoiceTone> = {
  PENDING: 'warning',
  SIGNED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

const SIGN_LABELS: Record<RevalleFormSignState, string> = {
  PENDING: 'Falta assinar',
  SIGNED: 'Assinado',
  REJECTED: 'Recusado',
  CANCELLED: 'Cancelado',
};

const FacetSelect = ({
  label,
  values,
  value,
  onChange,
}: {
  label: string;
  values: string[];
  value: string | null;
  onChange: (value: string | null) => void;
}) => (
  <Select value={value ?? ALL} onValueChange={(next) => onChange(next === ALL ? null : next)}>
    <SelectTrigger className="sm:w-48" aria-label={label}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value={ALL}>{label}</SelectItem>
      {values.map((item) => (
        <SelectItem key={item} value={item}>
          {item}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const useDebounced = (value: string, delay = 300) => {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);

    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
};

const ShareCard = ({ code, isOpen }: { code: string; isOpen: boolean }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [url, setUrl] = useState('');

  // O endereço completo só existe no navegador (window.location.origin).
  useEffect(() => setUrl(publicFormUrl(code)), [code]);

  const qr = useMemo(() => (url ? renderSVG(url, { border: 1 }) : ''), [url]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: t`Link copiado.` });
    } catch {
      toast({ title: t`Não foi possível copiar. Selecione o link e copie.`, variant: 'destructive' });
    }
  };

  const downloadQr = () => {
    const link = document.createElement('a');

    link.href = URL.createObjectURL(new Blob([qr], { type: 'image/svg+xml' }));
    link.download = `qrcode-${code}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <PageCard className="flex flex-col gap-4 md:flex-row md:items-center" testId="form-share">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h2 className="font-bold font-display text-lg">
          <Trans>Link para responder</Trans>
        </h2>
        <p className="text-muted-foreground text-sm">
          {isOpen ? (
            <Trans>
              Mande o link ou mostre o QR code. Não precisa de conta: a pessoa entra com CPF e data de nascimento.
            </Trans>
          ) : (
            <Trans>O formulário não está recebendo respostas agora. Quem abrir o link vê o aviso.</Trans>
          )}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input readOnly value={url} aria-label={t`Link para responder`} data-testid="form-share-url" />
          <Button variant="outline" onClick={() => void copy()}>
            <CopyIcon className="mr-2 h-4 w-4" />
            <Trans>Copiar</Trans>
          </Button>
          <Button variant="outline" asChild>
            <a href={url} target="_blank" rel="noreferrer">
              <ExternalLinkIcon className="mr-2 h-4 w-4" />
              <Trans>Abrir</Trans>
            </a>
          </Button>
        </div>
      </div>
      {qr && (
        <div className="flex flex-col items-center gap-2">
          <div
            className="h-36 w-36 rounded-lg bg-white p-1"
            data-testid="form-share-qr"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: SVG gerado pelo uqr a partir do nosso próprio link
            dangerouslySetInnerHTML={{ __html: qr }}
          />
          <Button variant="ghost" size="sm" onClick={downloadQr}>
            <DownloadIcon className="mr-1 h-4 w-4" />
            <Trans>Baixar QR code</Trans>
          </Button>
        </div>
      )}
    </PageCard>
  );
};

export const FormResults = ({ formId }: { formId: string }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const navigate = useNavigate();
  const utils = trpc.useUtils();

  const [tab, setTab] = useState<'respostas' | 'faltam'>('respostas');
  const [unit, setUnit] = useState<string | null>(null);
  const [sector, setSector] = useState<string | null>(null);
  const [position, setPosition] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const filters: RevalleFormFilters = { unit, sector, position, search: search.trim() || null };

  const { data: form, isError: formError, error: formErr } = trpc.revalle.forms.get.useQuery({ formId });
  const results = trpc.revalle.forms.results.useQuery({ formId, filters }, { placeholderData: (previous) => previous });
  const missing = trpc.revalle.forms.missing.useQuery(
    { formId, filters },
    { enabled: tab === 'faltam', retry: false, placeholderData: (previous) => previous },
  );

  const { mutateAsync: setClosed, isPending: isClosing } = trpc.revalle.forms.setClosed.useMutation();
  const { mutateAsync: deleteForm, isPending: isDeleting } = trpc.revalle.forms.delete.useMutation();

  if (formError) {
    return (
      <EmptyState testId="form-not-found">
        <p>{errorMessage(formErr, t`Formulário não encontrado.`)}</p>
        <Button variant="outline" asChild>
          <Link to={FORMS_PATH}>
            <Trans>Voltar para Formulários</Trans>
          </Link>
        </Button>
      </EmptyState>
    );
  }

  if (!form) {
    return (
      <p className="mt-6 text-muted-foreground">
        <Trans>Carregando...</Trans>
      </p>
    );
  }

  const isOpen = form.closedAt === null && (form.closesAt === null || new Date(form.closesAt).getTime() > Date.now());
  const isSign = form.kind === 'TERM_SIGN';
  const facets = results.data?.facets ?? { units: [], sectors: [], positions: [] };

  const csvQuery = new URLSearchParams();

  if (unit) {
    csvQuery.set('unidade', unit);
  }

  if (sector) {
    csvQuery.set('setor', sector);
  }

  if (position) {
    csvQuery.set('cargo', position);
  }

  if (filters.search) {
    csvQuery.set('q', filters.search);
  }

  const toggleClosed = async () => {
    try {
      await setClosed({ formId, closed: form.closedAt === null });
      await utils.revalle.forms.invalidate();
      toast({ title: form.closedAt === null ? t`Formulário encerrado.` : t`Formulário reaberto.` });
    } catch (err) {
      toast({ title: errorMessage(err, t`Não foi possível gravar. Tente de novo.`), variant: 'destructive' });
    }
  };

  const onDelete = async () => {
    try {
      await deleteForm({ formId });
      await utils.revalle.forms.list.invalidate();
      await navigate(FORMS_PATH);
    } catch (err) {
      setConfirmDelete(false);
      toast({ title: errorMessage(err, t`Não foi possível apagar.`), variant: 'destructive' });
    }
  };

  return (
    <div className="flex flex-col gap-5" data-testid="form-results">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <Link to={FORMS_PATH} className="text-brand-text text-sm underline-offset-4 hover:underline">
            <Trans>Formulários</Trans>
          </Link>
          <h1 className="mt-1 break-words font-black font-display text-[28px] leading-[1.05] tracking-[-0.03em] md:text-[34px]">
            {form.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-sm">
            <FormStatePill form={form} />
            <span>{formKindLabel(form.kind)}</span>
            {form.closesAt && (
              <span>
                <Trans>Prazo:</Trans> {formatShortDateTime(form.closesAt)}
              </span>
            )}
            {form.createdByName && (
              <span>
                <Trans>Criado por</Trans> {form.createdByName}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {form.canManage && (
            <Button variant="outline" asChild>
              <Link to={formEditPath(form.id)} data-testid="form-edit">
                <PencilIcon className="mr-2 h-4 w-4" />
                <Trans>Editar</Trans>
              </Link>
            </Button>
          )}
          <Button variant="outline" onClick={() => setPreviewOpen(true)} data-testid="form-preview">
            <EyeIcon className="mr-2 h-4 w-4" />
            <Trans>Pré-visualizar</Trans>
          </Button>
          {form.canManage && (
            <Button variant="outline" onClick={() => void toggleClosed()} loading={isClosing} data-testid="form-toggle">
              {form.closedAt === null ? <Trans>Encerrar</Trans> : <Trans>Reabrir</Trans>}
            </Button>
          )}
          {form.canManage && form.responseCount === 0 && (
            <Button variant="outline" onClick={() => setConfirmDelete(true)} data-testid="form-delete">
              <Trash2Icon className="mr-2 h-4 w-4" />
              <Trans>Apagar</Trans>
            </Button>
          )}
        </div>
      </div>

      <ShareCard code={form.code} isOpen={isOpen} />

      <FormTrackingTeamsCard
        formId={form.id}
        canManage={form.canManage}
        trackingTeams={form.trackingTeams}
        scopeUnits={form.scopeUnits}
      />

      <Tabs value={tab} onValueChange={(value) => setTab(value as 'respostas' | 'faltam')}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <TabsList>
            <TabsTrigger value="respostas" data-testid="form-tab-responses">
              <Trans>Respostas</Trans> ({formatCount(form.responseCount)})
            </TabsTrigger>
            <TabsTrigger value="faltam" data-testid="form-tab-missing">
              <Trans>Quem falta</Trans>
            </TabsTrigger>
          </TabsList>
          <Button variant="outline" asChild>
            <a
              href={`${formCsvPath(form.id)}${csvQuery.size > 0 ? `?${csvQuery.toString()}` : ''}`}
              data-testid="form-csv"
            >
              <DownloadIcon className="mr-2 h-4 w-4" />
              <Trans>Baixar planilha</Trans>
            </a>
          </Button>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <div className="relative w-full sm:w-64">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={tab === 'respostas' ? t`Nome ou protocolo` : t`Nome`}
              aria-label={t`Buscar`}
            />
          </div>
          <FacetSelect label={t`Todas as unidades`} values={facets.units} value={unit} onChange={setUnit} />
          <FacetSelect label={t`Todos os setores`} values={facets.sectors} value={sector} onChange={setSector} />
          <FacetSelect label={t`Todos os cargos`} values={facets.positions} value={position} onChange={setPosition} />
        </div>

        <TabsContent value="respostas" className="mt-4">
          {results.isError && (
            <p className="text-destructive" role="alert">
              {errorMessage(results.error, t`Não foi possível carregar as respostas.`)}
            </p>
          )}
          {results.data && results.data.rows.length === 0 && (
            <EmptyState testId="form-responses-empty">
              <p>
                <Trans>Nenhuma resposta aqui ainda.</Trans>
              </p>
            </EmptyState>
          )}
          {results.data && results.data.rows.length > 0 && (
            <PageCard className="overflow-x-auto p-0" testId="form-responses">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">
                      <Trans>Pessoa</Trans>
                    </th>
                    <th className="px-4 py-3 font-semibold">
                      <Trans>Cargo, setor e unidade</Trans>
                    </th>
                    <th className="px-4 py-3 font-semibold">
                      <Trans>Respondeu</Trans>
                    </th>
                    {isSign && (
                      <th className="px-4 py-3 font-semibold">
                        <Trans>Assinatura</Trans>
                      </th>
                    )}
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {results.data.rows.map((row) => (
                    <Fragment key={row.id}>
                      <tr className="border-b last:border-0" data-testid="form-response-row">
                        <td className="px-4 py-3 align-top">
                          <span className="block font-semibold">{row.name}</span>
                          <span className="block text-muted-foreground text-xs">
                            {row.cpfMasked} · {row.protocol}
                          </span>
                          {row.codeEmail && (
                            <span
                              className={cn(
                                'mt-1 block text-xs',
                                row.codeEmail.informed ? 'font-medium text-warning-text' : 'text-muted-foreground',
                              )}
                              data-testid="form-code-email"
                            >
                              {row.codeEmail.informed
                                ? `Código em ${row.codeEmail.masked} · e-mail informado pela pessoa, não confirmado pelo RH`
                                : `Código em ${row.codeEmail.masked} (e-mail do Sólides)`}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-muted-foreground">
                          {[row.position, row.sector, row.unit].filter(Boolean).join(' · ') || '-'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 align-top">{formatShortDateTime(row.createdAt)}</td>
                        {isSign && (
                          <td className="px-4 py-3 align-top">
                            {row.sign && (
                              <InvoiceStatePill tone={SIGN_TONES[row.sign.state]} testId="form-sign-state">
                                {SIGN_LABELS[row.sign.state]}
                              </InvoiceStatePill>
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right align-top">
                          {isSign && row.sign?.state === 'SIGNED' ? (
                            <Button variant="outline" size="sm" asChild>
                              <a href={formSignedPath(form.id, row.id)} target="_blank" rel="noreferrer">
                                <Trans>Ver assinado</Trans>
                              </a>
                            </Button>
                          ) : (
                            Object.keys(row.answers).length > 0 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-expanded={expanded === row.id}
                                onClick={() => setExpanded(expanded === row.id ? null : row.id)}
                              >
                                {expanded === row.id ? <Trans>Ocultar respostas</Trans> : <Trans>Ver respostas</Trans>}
                              </Button>
                            )
                          )}
                        </td>
                      </tr>
                      {expanded === row.id && (
                        <tr className="border-b bg-muted/40">
                          <td colSpan={isSign ? 5 : 4} className="px-4 py-3">
                            <dl className="grid gap-2 md:grid-cols-2">
                              {form.questions.map((question) => (
                                <div key={question.id} className="min-w-0">
                                  <dt className="font-semibold text-xs">{question.label}</dt>
                                  <dd className="whitespace-pre-wrap break-words">{row.answers[question.id] || '-'}</dd>
                                </div>
                              ))}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </PageCard>
          )}
        </TabsContent>

        <TabsContent value="faltam" className="mt-4">
          {missing.isError && (
            <p className="text-destructive" role="alert">
              {errorMessage(missing.error, t`Não foi possível carregar quem falta.`)}
            </p>
          )}
          {missing.isPending && !missing.isError && (
            <p className="text-muted-foreground">
              <Trans>Carregando...</Trans>
            </p>
          )}
          {missing.data && (
            <div className="flex flex-col gap-3">
              {/* REVALLE (v.63): o link a quem falta (dono, admin e quem acompanha). */}
              <FormLinkBulk
                formId={form.id}
                filters={filters}
                disabled={!isOpen || missing.data.total === 0}
                onProgress={async () => {
                  await missing.refetch();
                }}
              />
              <p className="text-sm" data-testid="form-missing-count">
                <Trans>Faltam</Trans> <strong>{formatCount(missing.data.total)}</strong> <Trans>de</Trans>{' '}
                {formatCount(missing.data.audienceTotal)} <Trans>pessoas do público (ativas no RH hoje).</Trans>
              </p>
              {missing.data.rows.length > 0 && (
                <PageCard className="overflow-x-auto p-0" testId="form-missing">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          <Trans>Pessoa</Trans>
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          <Trans>Cargo</Trans>
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          <Trans>Setor</Trans>
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          <Trans>Unidade</Trans>
                        </th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {missing.data.rows.map((row, index) => (
                        <tr
                          key={row.ref || `${index}-${row.name}`}
                          className="border-b last:border-0"
                          data-testid="form-missing-row"
                        >
                          <td className="px-4 py-3">
                            <span className="block font-semibold">{row.name}</span>
                            {row.emailMasked && (
                              <span className="block break-all text-muted-foreground text-xs">{row.emailMasked}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{row.position ?? '-'}</td>
                          <td className="px-4 py-3 text-muted-foreground">{row.sector ?? '-'}</td>
                          <td className="px-4 py-3 text-muted-foreground">{row.unit ?? '-'}</td>
                          <td className="px-4 py-3 text-right">
                            <FormLinkSendButton
                              formId={form.id}
                              row={row}
                              disabled={!isOpen}
                              onSent={async () => {
                                await missing.refetch();
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </PageCard>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Apagar este formulário?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>Ele ainda não tem respostas. O link deixa de funcionar.</Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void onDelete();
              }}
              disabled={isDeleting}
              data-testid="form-delete-confirm"
            >
              <Trans>Apagar</Trans>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {previewOpen && (
        <FormPreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          form={
            toFormPreviewData(form) ?? {
              kind: 'FORM',
              emailCode: false,
              title: form.title,
              intro: form.intro,
              termText: null,
              questions: [],
            }
          }
        />
      )}
    </div>
  );
};
