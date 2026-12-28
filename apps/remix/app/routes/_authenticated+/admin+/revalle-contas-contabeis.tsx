import { AppError } from '@documenso/lib/errors/app-error';
import { formatCnpj } from '@documenso/lib/revalle/invoice/invoice-check';
import { PIX_KEY_TYPE_LABELS } from '@documenso/lib/revalle/invoice/pix-key';
import { trpc } from '@documenso/trpc/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@documenso/ui/primitives/alert-dialog';
import { Button } from '@documenso/ui/primitives/button';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { FileUpIcon } from 'lucide-react';
import { DateTime } from 'luxon';
import { type ChangeEvent, useEffect, useState } from 'react';

const TIMEZONE = 'America/Bahia';

const formatDate = (date: Date) => DateTime.fromJSDate(new Date(date)).setZone(TIMEZONE).toFormat('dd/MM/yyyy HH:mm');

type CsvInput = { csv: string } | { csvBase64: string; fileName: string };

type Preview = {
  accounts: { code: string }[];
  errors: { line: number; message: string }[];
  encoding: 'utf-8' | 'windows-1252';
};

// O arquivo vai em base64 e é decodificado no servidor (UTF-8, senão Windows-1252 do Excel), igual para tela e teste.
const readFileAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const AiStatusSection = () => {
  const { data } = trpc.revalle.invoice.adminGetSettings.useQuery();

  if (!data) {
    return null;
  }

  const model = data.model;

  return (
    <div className="mt-6 rounded-lg border bg-muted/40 p-4 text-sm">
      {data.aiStatus === 'CONFIGURED' && (
        <p>
          <Trans>Sugestão por IA: Gemini configurado (modelo {model}).</Trans>
        </p>
      )}
      {data.aiStatus === 'NO_KEY' && (
        <p>
          <Trans>Sugestão por IA: sem chave do Gemini. A escolha da conta funciona, mas sem sugestão.</Trans>
        </p>
      )}
      {data.aiStatus === 'DISABLED' && (
        <p>
          <Trans>Sugestão por IA: desligada. A escolha da conta funciona, mas sem sugestão.</Trans>
        </p>
      )}
    </div>
  );
};

const ImportSection = ({ onApplied }: { onApplied: () => void }) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [text, setText] = useState('');
  const [input, setInput] = useState<CsvInput | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileKey, setFileKey] = useState(0);

  const { mutateAsync: previewAccounts, isPending: isPreviewing } =
    trpc.revalle.invoice.adminPreviewAccounts.useMutation();
  const { mutateAsync: importAccounts, isPending: isImporting } =
    trpc.revalle.invoice.adminImportAccounts.useMutation();

  const reset = () => {
    setText('');
    setInput(null);
    setPreview(null);
    setFileKey((key) => key + 1);
  };

  const runPreview = async (next: CsvInput) => {
    setInput(next);
    setPreview(null);

    try {
      const csv = 'csv' in next ? { csv: next.csv } : { csvBase64: next.csvBase64 };

      setPreview(await previewAccounts(csv));
    } catch {
      toast({ title: t`Não foi possível ler a lista.`, variant: 'destructive' });
    }
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (file.size > 1_000_000) {
      toast({ title: t`O arquivo passa de 1 MB.`, variant: 'destructive' });
      return;
    }

    setText('');

    try {
      await runPreview({ csvBase64: await readFileAsBase64(file), fileName: file.name });
    } catch {
      toast({ title: t`Não foi possível ler a lista.`, variant: 'destructive' });
    }
  };

  const onApply = async () => {
    if (!input) {
      return;
    }

    try {
      const csv = 'csv' in input ? { csv: input.csv } : { csvBase64: input.csvBase64 };
      const { created, updated, deactivated } = await importAccounts(csv);

      toast({ title: t`Lista aplicada: ${created} novas, ${updated} alteradas, ${deactivated} desativadas.` });
      reset();
      onApplied();
    } catch {
      toast({ title: t`Não foi possível aplicar a lista.`, variant: 'destructive' });
    }
  };

  const fileName = input && 'fileName' in input ? input.fileName : null;
  const canApply = preview !== null && preview.errors.length === 0 && preview.accounts.length > 0;
  const validCount = preview?.accounts.length ?? 0;

  return (
    <section className="mt-10 border-t pt-8">
      <h3 className="font-display font-extrabold text-xl tracking-[-0.02em]">
        <Trans>Importar lista de contas</Trans>
      </h3>
      <p className="mt-1 text-muted-foreground text-sm">
        <Trans>
          Arquivo CSV separado por ponto e vírgula, com as colunas numero;nome;descricao;tipo. O tipo é pagar, receber
          ou vazio.
        </Trans>
      </p>
      <p className="mt-1 text-muted-foreground text-sm">
        <Trans>
          A lista nova substitui a atual. Contas que saírem ficam inativas: documentos antigos continuam com elas, mas
          elas não aparecem em documentos novos.
        </Trans>
      </p>

      <div className="mt-4 space-y-2">
        <Label htmlFor="revalle-accounts-file">
          <Trans>Enviar arquivo CSV</Trans>
        </Label>
        {/* REVALLE: redesign v3. Mesmo input e mesmo handler; o seletor nativo (inglês) fica escondido atrás de um botão em português, como em /verificar. */}
        <div className="flex min-w-0 max-w-md flex-wrap items-center gap-3 rounded-[13px] border border-input bg-background p-2">
          <input
            key={fileKey}
            id="revalle-accounts-file"
            type="file"
            accept=".csv,text/csv"
            className="peer sr-only"
            disabled={isPreviewing || isImporting}
            onChange={(event) => void onFile(event)}
          />
          <label
            htmlFor="revalle-accounts-file"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-accent px-4 font-semibold text-accent-foreground text-sm transition-colors hover:bg-accent/80 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
          >
            <FileUpIcon aria-hidden className="h-4 w-4" />
            <Trans>Escolher arquivo CSV</Trans>
          </label>
          <span
            className="line-clamp-2 min-w-0 flex-1 text-muted-foreground text-sm [overflow-wrap:anywhere]"
            title={fileName ?? undefined}
          >
            {fileName ?? <Trans>Nenhum arquivo escolhido</Trans>}
          </span>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <Label htmlFor="revalle-accounts-text">
          <Trans>Ou cole a lista aqui</Trans>
        </Label>
        <Textarea
          id="revalle-accounts-text"
          className="min-h-[8rem] font-mono text-xs"
          placeholder="numero;nome;descricao;tipo"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setInput(null);
            setPreview(null);
          }}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={text.trim() === '' || isPreviewing || isImporting}
          onClick={() => void runPreview({ csv: text })}
        >
          <Trans>Ver prévia</Trans>
        </Button>
      </div>

      {preview && (
        <div className="mt-4 rounded-lg border bg-muted/40 p-4 text-sm">
          {fileName && (
            <p className="text-muted-foreground">
              <Trans>Arquivo: {fileName}</Trans>
            </p>
          )}
          {preview.encoding === 'windows-1252' && (
            <p className="text-muted-foreground">
              <Trans>O arquivo não estava em UTF-8; foi lido como Windows-1252 (padrão do Excel).</Trans>
            </p>
          )}
          <p className="font-medium">
            <Trans>Contas válidas: {validCount}</Trans>
          </p>

          {preview.errors.length > 0 && (
            <>
              <p className="mt-2 font-medium text-destructive">
                <Trans>Corrija estes erros e envie de novo. Nada foi gravado.</Trans>
              </p>
              <ul className="mt-1 list-disc pl-5 text-destructive">
                {preview.errors.map(({ line, message }) => (
                  <li key={`${line}-${message}`}>
                    <Trans>
                      Linha {line}: {message}
                    </Trans>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="mt-4 flex gap-2">
            <Button size="sm" disabled={!canApply || isImporting} onClick={() => void onApply()}>
              <Trans>Aplicar</Trans>
            </Button>
            <Button size="sm" variant="ghost" disabled={isImporting} onClick={reset}>
              <Trans>Cancelar</Trans>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
};

const AccountsSection = ({ refreshKey }: { refreshKey: number }) => {
  const { t } = useLingui();

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchInput.trim()), 400);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isPending, refetch } = trpc.revalle.invoice.adminFindAccounts.useQuery({
    query: query || undefined,
    includeInactive,
  });

  useEffect(() => {
    if (refreshKey > 0) {
      void refetch();
    }
  }, [refreshKey, refetch]);

  const kindLabel = (kind: 'PAYABLE' | 'RECEIVABLE' | null) => {
    if (kind === 'PAYABLE') {
      return t`A pagar`;
    }

    if (kind === 'RECEIVABLE') {
      return t`A receber`;
    }

    return '-';
  };

  const shown = data?.accounts.length ?? 0;
  const total = data?.total ?? 0;

  return (
    <section className="mt-10 border-t pt-8">
      <h3 className="font-display font-extrabold text-xl tracking-[-0.02em]">
        <Trans>Contas</Trans>
      </h3>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Input
          className="max-w-sm"
          placeholder={t`Buscar por número ou nome`}
          aria-label={t`Buscar por número ou nome`}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="revalle-accounts-inactive"
            checked={includeInactive}
            onCheckedChange={(checked) => setIncludeInactive(checked === true)}
          />
          <Label htmlFor="revalle-accounts-inactive">
            <Trans>Mostrar inativas</Trans>
          </Label>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60 font-semibold text-muted-foreground text-xs uppercase tracking-[0.04em]">
            <tr>
              <th className="p-3 font-semibold">
                <Trans>Número</Trans>
              </th>
              <th className="p-3 font-semibold">
                <Trans>Nome</Trans>
              </th>
              <th className="p-3 font-semibold">
                <Trans>Descrição</Trans>
              </th>
              <th className="p-3 font-semibold">
                <Trans>Tipo</Trans>
              </th>
              {includeInactive && (
                <th className="p-3 font-semibold">
                  <Trans>Situação</Trans>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {data?.accounts.map((account) => (
              <tr key={account.code} className={account.active ? 'border-t' : 'border-t text-muted-foreground'}>
                <td className="whitespace-nowrap p-3">{account.code}</td>
                <td className="p-3">{account.name}</td>
                <td className="max-w-[20rem] p-3">{account.description || '-'}</td>
                <td className="whitespace-nowrap p-3">{kindLabel(account.kind)}</td>
                {includeInactive && <td className="whitespace-nowrap p-3">{account.active ? t`Ativa` : t`Inativa`}</td>}
              </tr>
            ))}
            {!isPending && shown === 0 && (
              <tr>
                <td colSpan={includeInactive ? 5 : 4} className="p-4 text-center text-muted-foreground">
                  <Trans>Nenhuma conta encontrada.</Trans>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {shown < total && (
        <p className="mt-2 text-muted-foreground text-sm">
          <Trans>
            Mostrando {shown} de {total}. Use a busca para achar as outras.
          </Trans>
        </p>
      )}
    </section>
  );
};

const SettingsSection = () => {
  const { t } = useLingui();
  const { toast } = useToast();

  const { data, refetch } = trpc.revalle.invoice.adminGetSettings.useQuery();
  const { mutateAsync: updateSettings, isPending } = trpc.revalle.invoice.adminUpdateSettings.useMutation();

  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (data) {
      setPrompt(data.prompt);
    }
  }, [data]);

  const onSave = async () => {
    try {
      await updateSettings({ prompt });
      toast({ title: t`Configurações salvas.` });
      void refetch();
    } catch {
      toast({ title: t`Não foi possível salvar. Tente de novo.`, variant: 'destructive' });
    }
  };

  const updatedByName = data?.updatedBy ? (data.updatedBy.name ?? data.updatedBy.email) : null;
  const updatedAt = data?.updatedAt ? formatDate(data.updatedAt) : null;

  return (
    <section className="mt-10 border-t pt-8">
      <h3 className="font-display font-extrabold text-xl tracking-[-0.02em]">
        <Trans>Sugestão da IA</Trans>
      </h3>

      <fieldset className="mt-4 space-y-4" disabled={!data || isPending}>
        <div className="space-y-2">
          <Label htmlFor="revalle-accounts-prompt">
            <Trans>Prompt</Trans>
          </Label>
          <p className="text-muted-foreground text-sm">
            <Trans>
              Orientações para a IA escolher a conta (ex.: regras da empresa). A lista de contas ativas é enviada junto,
              sempre.
            </Trans>
          </p>
          <Textarea
            id="revalle-accounts-prompt"
            className="min-h-[8rem]"
            maxLength={10_000}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </div>

        <Button onClick={() => void onSave()}>
          <Trans>Salvar</Trans>
        </Button>

        {updatedByName && updatedAt && (
          <p className="text-muted-foreground text-sm">
            <Trans>
              Alterado por {updatedByName} em {updatedAt}.
            </Trans>
          </p>
        )}
      </fieldset>
    </section>
  );
};

/**
 * v.61: as notas aprovadas antes da v.61 entraram como "Lançada (antes da v.61)". Se o Financeiro quiser lançar de novo
 * (ou conferir) essas notas, o admin as volta para "A lançar": mostra quantas antes, pede a confirmação e guarda quem fez.
 */
const LegacyLaunchesSection = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);

  const { data, refetch } = trpc.revalle.finance.adminLegacyLaunches.useQuery();
  const { mutateAsync: revert, isPending } = trpc.revalle.finance.adminRevertLegacyLaunches.useMutation();

  if (!data) {
    return null;
  }

  const current = data.current;
  const marked = data.markedCount;
  const ranAt = data.ranAt ? formatDate(data.ranAt) : null;
  const reverted = data.reverted;
  const revertedAt = reverted ? formatDate(reverted.at) : null;
  const revertedBy = reverted?.byName ?? null;
  const revertedCount = reverted?.count ?? 0;

  const onConfirm = async () => {
    try {
      const result = await revert({ expectedCount: current });
      const count = result.reverted;

      toast({ title: t`${count} nota(s) voltaram para "A lançar".` });
      setIsOpen(false);
    } catch (err) {
      toast({
        title: t`Não foi possível voltar as notas`,
        description: AppError.parseError(err).userMessage || t`Tente de novo.`,
        variant: 'destructive',
      });
      setIsOpen(false);
    } finally {
      void refetch();
    }
  };

  return (
    <section className="mt-10 border-t pt-8" data-testid="legacy-launches-section">
      <h3 className="font-display font-extrabold text-xl tracking-[-0.02em]">
        <Trans>Notas aprovadas antes da v.61</Trans>
      </h3>

      <div className="mt-4 space-y-2 text-sm">
        {ranAt ? (
          <p>
            <Trans>
              Em {ranAt}, {marked} nota(s) aprovada(s) antes da v.61 foram marcadas como "Lançada (antes da v.61)".
            </Trans>
          </p>
        ) : (
          <p className="text-muted-foreground">
            <Trans>A marcação das notas antigas ainda não rodou (roda na subida do sistema).</Trans>
          </p>
        )}
        <p data-testid="legacy-launches-current">
          <Trans>Ainda marcadas assim: {current}.</Trans>
        </p>
        {reverted && revertedAt && (
          <p className="text-muted-foreground" data-testid="legacy-launches-reverted">
            {revertedBy ? (
              <Trans>
                Em {revertedAt}, {revertedBy} voltou {revertedCount} nota(s) para "A lançar".
              </Trans>
            ) : (
              <Trans>
                Em {revertedAt}, {revertedCount} nota(s) voltaram para "A lançar".
              </Trans>
            )}
          </p>
        )}
      </div>

      <Button
        className="mt-4"
        variant="outline"
        disabled={current === 0}
        onClick={() => setIsOpen(true)}
        data-testid="legacy-launches-revert"
      >
        <Trans>Voltar as notas antigas para "A lançar"</Trans>
      </Button>

      <AlertDialog open={isOpen} onOpenChange={(value) => !isPending && setIsOpen(value)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Voltar {current} nota(s) para "A lançar"?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>
                As notas aprovadas antes da v.61 saem de "Lançadas" e entram na fila "A lançar" do Financeiro. As notas
                que o Financeiro já marcou como lançadas depois da v.61 não mudam.
              </Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button loading={isPending} onClick={() => void onConfirm()} data-testid="legacy-launches-confirm">
              <Trans>Voltar para "A lançar"</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

/**
 * v.65: as chaves PIX guardadas por fornecedor (a última que o Financeiro aprovou para cada CNPJ). Quem envia uma nota do
 * mesmo fornecedor pode usá-la num clique, sem vê-la. O admin vê a chave inteira e apaga (as notas já enviadas não mudam).
 */
const SupplierPixKeysSection = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [toDelete, setToDelete] = useState<{ id: string; label: string } | null>(null);

  const { data, refetch } = trpc.revalle.finance.adminSupplierPixKeys.useQuery();
  const { mutateAsync: remove, isPending } = trpc.revalle.finance.adminDeleteSupplierPixKey.useMutation();

  if (!data) {
    return null;
  }

  const deletingLabel = toDelete?.label ?? '';

  const onConfirm = async () => {
    if (!toDelete) {
      return;
    }

    try {
      await remove({ id: toDelete.id });
      toast({ title: t`Chave apagada.` });
    } catch (err) {
      toast({
        title: t`Não foi possível apagar a chave`,
        description: AppError.parseError(err).userMessage || t`Tente de novo.`,
        variant: 'destructive',
      });
    } finally {
      setToDelete(null);
      void refetch();
    }
  };

  return (
    <section className="mt-10 border-t pt-8" data-testid="supplier-pix-keys-section">
      <h3 className="font-display font-extrabold text-xl tracking-[-0.02em]">
        <Trans>Chaves PIX por fornecedor</Trans>
      </h3>
      <p className="mt-2 max-w-2xl text-muted-foreground text-sm">
        <Trans>
          A chave fica guardada quando o Financeiro aprova uma nota com PIX (nunca no envio). Quem envia uma nota do
          mesmo fornecedor pode usá-la num clique, sem ver a chave inteira. Apagar não muda as notas já enviadas.
        </Trans>
      </p>

      {data.keys.length === 0 ? (
        <p className="mt-4 text-muted-foreground text-sm" data-testid="supplier-pix-keys-empty">
          <Trans>Nenhuma chave guardada ainda.</Trans>
        </p>
      ) : (
        <ul className="mt-4 flex flex-col divide-y rounded-lg border">
          {data.keys.map((key) => {
            const supplier = key.supplierName
              ? `${key.supplierName} (${formatCnpj(key.supplierCnpj)})`
              : formatCnpj(key.supplierCnpj);
            const approvedAt = formatDate(key.approvedAt);
            const approvedBy = key.approvedByName ?? '-';

            return (
              <li
                key={key.id}
                className="flex flex-col gap-2 p-3 text-sm md:flex-row md:items-center md:justify-between"
                data-testid="supplier-pix-key-row"
              >
                <div className="min-w-0">
                  <p className="break-words font-semibold">{supplier}</p>
                  <p className="break-all">
                    {PIX_KEY_TYPE_LABELS[key.pixKeyType]}: {key.pixKey}
                  </p>
                  <p className="text-muted-foreground">
                    <Trans>
                      Aprovada por {approvedBy} em {approvedAt}
                    </Trans>
                    {key.sourceTitle ? ` · ${key.sourceTitle}` : ''}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="h-11 shrink-0 text-destructive hover:text-destructive"
                  onClick={() => setToDelete({ id: key.id, label: supplier })}
                  data-testid="supplier-pix-key-delete"
                >
                  <Trans>Apagar</Trans>
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(value) => !isPending && !value && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Apagar a chave PIX guardada?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>
                {deletingLabel}: a próxima nota deste fornecedor não oferece mais a chave. Ela volta a ser guardada na
                próxima aprovação com PIX.
              </Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button
              variant="destructive"
              loading={isPending}
              onClick={() => void onConfirm()}
              data-testid="supplier-pix-key-confirm"
            >
              <Trans>Apagar</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

export default function AdminRevalleContasContabeisPage() {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div>
      <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
        <Trans>Contas contábeis</Trans>
      </h2>

      <AiStatusSection />
      <ImportSection onApplied={() => setRefreshKey((key) => key + 1)} />
      <AccountsSection refreshKey={refreshKey} />
      <SettingsSection />
      <LegacyLaunchesSection />
      <SupplierPixKeysSection />
    </div>
  );
}
