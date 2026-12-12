import { isUnitCompanyWordKey } from '@documenso/lib/revalle/unit-companies';
import { isBuiltinWordKey, type WordDataIndex } from '@documenso/lib/revalle/word-fields';
import type { WordPlaceholder } from '@documenso/lib/revalle/word-template';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  AlertTriangleIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileSpreadsheetIcon,
  Loader2Icon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { readSpreadsheetFile, SpreadsheetError } from './read-spreadsheet';

// REVALLE (v.37): passo 3 com o contrato em Word: as planilhas de dados (as do DP) para os campos e a conferência do
// layout no exemplo com o texto mais longo de cada campo. As planilhas são lidas no navegador; só as colunas dos campos
// vão para o servidor, junto com a conferência da lista.

export type WordDataTable = { fileName: string; rows: string[][] };

export type WordLayoutCheck =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'done'; problems: Array<'PAGES' | 'MOVED' | 'representative' | 'collaborator'>; pdfBase64: string }
  | { status: 'error'; message: string };

export type StepWordDataProps = {
  placeholders: WordPlaceholder[];
  tables: WordDataTable[];
  onTablesChange: (tables: WordDataTable[]) => void;
  index: WordDataIndex;
  layout: WordLayoutCheck;
  onRetryLayout: () => void;
};

export const StepWordData = ({
  placeholders,
  tables,
  onTablesChange,
  index,
  layout,
  onRetryLayout,
}: StepWordDataProps) => {
  const { t } = useLingui();

  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const [readError, setReadError] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);

  const dataPlaceholders = placeholders.filter((placeholder) => !isBuiltinWordKey(placeholder.key));
  // v.42: os dados da empresa não vêm das planilhas: o servidor tira da revenda do colaborador no RH.
  const companyPlaceholders = placeholders.filter((placeholder) => isUnitCompanyWordKey(placeholder.key));

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }

    setReadError(null);
    setIsReading(true);

    const added: WordDataTable[] = [];

    try {
      for (const file of Array.from(files)) {
        try {
          added.push({ fileName: file.name, rows: await readSpreadsheetFile(file) });
        } catch (err) {
          const code = err instanceof SpreadsheetError ? err.code : 'UNREADABLE';

          setReadError(
            code === 'OLD_EXCEL'
              ? t`${file.name}: arquivos .xls antigos não são lidos. No Excel, salve como .xlsx e escolha de novo.`
              : t`${file.name}: não foi possível ler. Escolha um .xlsx ou .csv que abra no Excel.`,
          );
        }
      }
    } finally {
      setIsReading(false);
    }

    if (added.length > 0) {
      // O mesmo nome de arquivo de novo substitui o anterior.
      const names = new Set(added.map((table) => table.fileName));

      onTablesChange([...tables.filter((table) => !names.has(table.fileName)), ...added]);
    }
  };

  return (
    <section
      className="flex flex-col gap-4 rounded-xl p-4 ring-1 ring-border"
      aria-labelledby={headingId}
      data-testid="word-data"
    >
      <div>
        <h3 id={headingId} className="font-display font-extrabold text-[17px]">
          <Trans>Dados para o Word</Trans>
        </h3>
        {dataPlaceholders.length > 0 && (
          <p className="text-muted-foreground text-sm">
            <Trans>
              Suba as planilhas com os dados dos colaboradores (por exemplo, as do DP, uma por unidade). Elas se juntam
              à lista pelo CPF. A primeira aba de cada planilha precisa ter uma coluna CPF.
            </Trans>
          </p>
        )}
      </div>

      {dataPlaceholders.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label={t`Planilhas de dados`}
              onChange={(event) => {
                void onFiles(event.target.files);
                event.target.value = '';
              }}
              data-testid="word-data-input"
            />
            <Button type="button" variant="outline" loading={isReading} onClick={() => inputRef.current?.click()}>
              {!isReading && <UploadIcon className="mr-2 h-4 w-4" aria-hidden />}
              <Trans>Escolher planilhas de dados</Trans>
            </Button>
            <span className="text-muted-foreground text-sm">
              <Trans>.xlsx ou .csv, uma ou várias.</Trans>
            </span>
          </div>

          {readError && (
            <p className="text-destructive text-sm" role="alert" data-testid="word-data-error">
              {readError}
            </p>
          )}

          {tables.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-sm" data-testid="word-data-files">
              {tables.map((table) => (
                <li key={table.fileName} className="flex items-center gap-2">
                  <FileSpreadsheetIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 truncate">{table.fileName}</span>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-0 py-0"
                    onClick={() => onTablesChange(tables.filter((other) => other !== table))}
                    aria-label={t`Tirar ${table.fileName}`}
                  >
                    <Trans>Tirar</Trans>
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {index.unreadableTables > 0 && (
            <p className="font-semibold text-sm text-warning-text">
              <Trans>Uma das planilhas não tem coluna CPF nas primeiras linhas e foi ignorada.</Trans>
            </p>
          )}

          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm" data-testid="word-data-fields">
            {dataPlaceholders.map((placeholder) => {
              const isFound = index.foundKeys.includes(placeholder.key);

              return (
                <li
                  key={placeholder.key}
                  className={cn(
                    'inline-flex items-center gap-1 font-semibold',
                    isFound ? 'text-success' : 'text-destructive',
                  )}
                  data-testid={isFound ? 'word-field-found' : 'word-field-missing'}
                >
                  {isFound ? <CheckIcon className="h-4 w-4" aria-hidden /> : <XIcon className="h-4 w-4" aria-hidden />}
                  <span className="font-mono">{`{{${placeholder.label}}}`}</span>
                  {!isFound && tables.length > 0 && (
                    <span className="font-normal">
                      <Trans>nenhuma planilha tem a coluna "{placeholder.label}"</Trans>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {companyPlaceholders.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm" data-testid="word-company-fields">
          {companyPlaceholders.map((placeholder) => (
            <li key={placeholder.key} className="inline-flex items-center gap-1 font-semibold text-success">
              <CheckIcon className="h-4 w-4" aria-hidden />
              <span className="font-mono">{`{{${placeholder.label}}}`}</span>
              <span className="font-normal text-muted-foreground">
                <Trans>vem da revenda do colaborador (RH)</Trans>
              </span>
            </li>
          ))}
        </ul>
      )}

      <LayoutStatus layout={layout} onRetry={onRetryLayout} />
    </section>
  );
};

const LayoutStatus = ({ layout, onRetry }: { layout: WordLayoutCheck; onRetry: () => void }) => {
  const { t } = useLingui();

  const openExample = (pdfBase64: string) => {
    const bytes = Uint8Array.from(atob(pdfBase64), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));

    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  if (layout.status === 'idle') {
    return null;
  }

  if (layout.status === 'checking') {
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-sm" data-testid="word-layout-checking">
        <Loader2Icon className="h-4 w-4 animate-spin" aria-hidden />
        <Trans>Gerando o exemplo com o texto mais longo de cada campo…</Trans>
      </p>
    );
  }

  if (layout.status === 'error') {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm" role="alert" data-testid="word-layout-error">
        <p className="text-destructive">{layout.message}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          <Trans>Tentar de novo</Trans>
        </Button>
      </div>
    );
  }

  const isOk = layout.problems.length === 0;
  const messages = layout.problems.map((problem) =>
    problem === 'PAGES'
      ? t`O texto ganhou ou perdeu página: os quadros de assinatura ficariam no lugar errado.`
      : problem === 'MOVED'
        ? t`O texto acima ficou mais longo e empurrou as linhas de assinatura para baixo dos quadros.`
        : problem === 'representative'
          ? t`O texto entra no quadro azul (do representante).`
          : t`O texto entra no quadro verde (do colaborador).`,
  );

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-xl p-4 text-sm',
        isOk ? 'bg-success-bg text-success' : 'bg-danger-bg text-destructive',
      )}
      role={isOk ? undefined : 'alert'}
      data-testid={isOk ? 'word-layout-ok' : 'word-layout-problems'}
    >
      <p className="flex items-start gap-2 font-semibold">
        {isOk ? (
          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        )}
        {isOk ? (
          <Trans>O exemplo com o texto mais longo de cada campo cabe: os quadros de assinatura ficam livres.</Trans>
        ) : (
          <Trans>No exemplo com o texto mais longo de cada campo, o layout muda:</Trans>
        )}
      </p>
      {!isOk && (
        <ul className="ml-6 list-disc">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {!isOk && (
        <p className="text-foreground">
          <Trans>Deixe mais espaço antes das assinaturas no Word (ou mova os quadros no passo 1) e suba de novo.</Trans>
        </p>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openExample(layout.pdfBase64)}
          data-testid="word-layout-example"
        >
          <ExternalLinkIcon className="mr-2 h-4 w-4" aria-hidden />
          <Trans>Ver o exemplo</Trans>
        </Button>
      </div>
    </div>
  );
};
