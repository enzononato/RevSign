import type { SignatureRect } from '@documenso/lib/revalle/collaborator-contract-rect';
import type { WordPlaceholder } from '@documenso/lib/revalle/word-template';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Trans, useLingui } from '@lingui/react/macro';
import { FileTextIcon, MonitorIcon, UploadIcon } from 'lucide-react';
import { type DragEvent, useId, useRef, useState } from 'react';

import type { PdfDocumentState } from './contract-pdf';
import { type BoxKind, type ContractBoxes, SignatureBoxesEditor } from './signature-boxes';

// REVALLE (v.22): passo 1 do assistente: título, o PDF e os dois quadros de assinatura (v.36: e o do nome, opcional).
// v.37: ou o contrato em Word, com campos como {{NOME}} preenchidos para cada colaborador.

export const CONTRACT_PDF_MAX_MB = 10;
export const CONTRACT_WORD_MAX_MB = 5;

// Fora da mensagem: chaves dentro de <Trans> viram sintaxe da tradução.
const NAME_FIELD_EXAMPLE = '{{NOME}}';
const OPTIONAL_FIELD_EXAMPLE = '{{COMPLEMENTO?}}';

export type WizardWordModel = { id: string; fileName: string; placeholders: WordPlaceholder[] };

export type StepContractProps = {
  title: string;
  onTitleChange: (title: string) => void;
  titleError: string | null;
  fileName: string | null;
  hasPdf: boolean;
  pdfState: PdfDocumentState;
  pdfError: string | null;
  isUploading: boolean;
  onFile: (file: File) => void;
  boxes: ContractBoxes | null;
  onBoxChange: (kind: BoxKind, rect: SignatureRect) => void;
  onToggleNameBox: () => void;
  currentPage: number;
  onPageChange: (page: number) => void;
  /** v.37: o contrato em Word subido (null = PDF). */
  wordModel: WizardWordModel | null;
};

export const StepContract = ({
  title,
  onTitleChange,
  titleError,
  fileName,
  hasPdf,
  pdfState,
  pdfError,
  isUploading,
  onFile,
  boxes,
  onBoxChange,
  onToggleNameBox,
  currentPage,
  onPageChange,
  wordModel,
}: StepContractProps) => {
  const { t } = useLingui();

  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const fileId = useId();
  const [isDragging, setIsDragging] = useState(false);

  const pickFile = (files: FileList | null) => {
    const file = files?.[0];

    if (file) {
      onFile(file);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    pickFile(event.dataTransfer.files);
  };

  return (
    <div className="flex flex-col gap-6" data-testid="wizard-step-contract">
      <div className="flex max-w-xl flex-col gap-1.5">
        <Label htmlFor={titleId}>
          <Trans>Título do contrato</Trans>
        </Label>
        <Input
          id={titleId}
          value={title}
          maxLength={255}
          placeholder={t`Por exemplo: Termo de confidencialidade 2026`}
          aria-invalid={titleError ? true : undefined}
          aria-describedby={titleError ? `${titleId}-error` : undefined}
          onChange={(event) => onTitleChange(event.target.value)}
          data-testid="contract-title"
        />
        {titleError && (
          <p id={`${titleId}-error`} className="text-destructive text-sm" role="alert">
            {titleError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fileId}>
          <Trans>Contrato (PDF ou Word)</Trans>
        </Label>

        {/* biome-ignore lint/a11y/noStaticElementInteractions: área de soltar arquivo; o botão ao lado faz o mesmo pelo teclado */}
        <div
          className={cn(
            'flex flex-col items-start gap-3 rounded-xl border-[1.5px] border-dashed p-4 transition-colors sm:flex-row sm:items-center',
            isDragging ? 'border-primary bg-accent' : 'border-border bg-muted/30',
            pdfError && 'border-destructive',
          )}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          data-testid="contract-pdf-drop"
        >
          <FileTextIcon className="h-8 w-8 shrink-0 text-muted-foreground" aria-hidden />

          <div className="min-w-0 flex-1 text-sm">
            {fileName || hasPdf ? (
              <p className="truncate font-semibold" data-testid="contract-pdf-name">
                {fileName ?? wordModel?.fileName ?? t`PDF do rascunho`}
              </p>
            ) : (
              <p className="font-semibold">
                <Trans>Arraste o PDF ou o Word até aqui ou escolha o arquivo.</Trans>
              </p>
            )}
            <p className="text-muted-foreground">
              <Trans>
                PDF até {CONTRACT_PDF_MAX_MB} MB, ou Word (.docx) até {CONTRACT_WORD_MAX_MB} MB com campos como{' '}
                {NAME_FIELD_EXAMPLE} para preencher com os dados de cada colaborador.
              </Trans>
            </p>
          </div>

          <input
            ref={inputRef}
            id={fileId}
            type="file"
            accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            onChange={(event) => {
              pickFile(event.target.files);
              event.target.value = '';
            }}
            data-testid="contract-pdf-input"
          />

          <Button
            type="button"
            variant="outline"
            loading={isUploading}
            onClick={() => inputRef.current?.click()}
            data-testid="contract-pdf-choose"
          >
            {!isUploading && <UploadIcon className="mr-2 h-4 w-4" aria-hidden />}
            {isUploading ? (
              <Trans>Enviando o arquivo…</Trans>
            ) : hasPdf ? (
              <Trans>Trocar o arquivo</Trans>
            ) : (
              <Trans>Escolher arquivo</Trans>
            )}
          </Button>
        </div>

        {pdfError && (
          <p className="text-destructive text-sm" role="alert" data-testid="contract-pdf-error">
            {pdfError}
          </p>
        )}
      </div>

      {hasPdf && wordModel && <WordFieldsPanel wordModel={wordModel} />}

      {hasPdf && (
        <div className="flex flex-col gap-3">
          <div>
            <h3 className="font-display font-extrabold text-[17px]">
              <Trans>Onde cada um assina</Trans>
            </h3>
            <p className="text-muted-foreground text-sm">
              <Trans>
                Os dois quadros são obrigatórios. O representante assina no azul; cada colaborador, no verde.
              </Trans>{' '}
              {wordModel ? (
                <Trans>
                  Desenhe os quadros fora do texto que muda de pessoa para pessoa (o representante assina este modelo,
                  com os campos à mostra).
                </Trans>
              ) : (
                <Trans>O quadro roxo, opcional, põe o nome de cada colaborador no PDF dele.</Trans>
              )}
            </p>
          </div>

          {/* No celular não dá para posicionar com precisão: só o aviso. */}
          <div
            className="flex items-start gap-3 rounded-xl bg-warning-bg p-4 text-sm text-warning-text md:hidden"
            data-testid="contract-small-screen"
          >
            <MonitorIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p className="font-semibold">
              <Trans>Use uma tela maior para posicionar as assinaturas</Trans>
            </p>
          </div>

          <div className="hidden md:block">
            {pdfState.status === 'ready' && boxes ? (
              <SignatureBoxesEditor
                pdf={pdfState.pdf}
                boxes={boxes}
                onChange={onBoxChange}
                onToggleName={wordModel ? undefined : onToggleNameBox}
                currentPage={currentPage}
                onPageChange={onPageChange}
              />
            ) : pdfState.status === 'error' ? (
              <p className="rounded-xl bg-danger-bg p-4 text-destructive text-sm" role="alert">
                <Trans>Não foi possível abrir a prévia do PDF. Escolha o arquivo de novo.</Trans>
              </p>
            ) : (
              <div
                className="flex aspect-[1/1.2] max-w-[720px] animate-pulse items-center justify-center rounded-md bg-muted text-muted-foreground text-sm"
                data-testid="contract-preview-loading"
              >
                <Trans>Carregando a prévia…</Trans>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** v.37: os campos encontrados no Word e de onde cada um vem. */
const WordFieldsPanel = ({ wordModel }: { wordModel: WizardWordModel }) => {
  const { t } = useLingui();

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted/40 p-4 text-sm" data-testid="word-fields">
      <p className="font-bold">
        <Trans>Campos do Word</Trans>
      </p>

      {wordModel.placeholders.length === 0 ? (
        <p className="font-semibold text-warning-text" data-testid="word-fields-none">
          <Trans>
            Este Word não tem campos entre chaves duplas, como {NAME_FIELD_EXAMPLE}: todos recebem o mesmo texto.
          </Trans>
        </p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label={t`Campos do Word`}>
          {wordModel.placeholders.map((placeholder) => (
            <li
              key={placeholder.key}
              className="rounded-md bg-card px-2 py-0.5 font-mono text-[13px] ring-1 ring-border"
              data-testid="word-field"
            >
              {`{{${placeholder.label}${placeholder.optional ? '?' : ''}}}`}
            </li>
          ))}
        </ul>
      )}

      <p className="text-muted-foreground">
        <Trans>
          NOME vem da base do RH, CPF e EMAIL vêm da lista. EMPRESA, CNPJ EMPRESA, ENDEREÇO EMPRESA e CIDADE EMPRESA vêm
          da revenda do colaborador no RH. Os outros campos vêm das planilhas de dados (no passo 3): o nome do campo é o
          título da coluna. Campo que pode ficar vazio leva ? no fim, como {OPTIONAL_FIELD_EXAMPLE}.
        </Trans>
      </p>
    </div>
  );
};
