import { INVOICE_DESCRIPTION_MAX_LENGTH } from '@documenso/lib/revalle/invoice/description';
import { trpc } from '@documenso/trpc/react';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useId, useLayoutEffect, useRef, useState } from 'react';

const SAVE_DEBOUNCE_MS = 700;
// A caixa cresce com o texto até umas 6 linhas; depois rola.
const MAX_HEIGHT_PX = 152;

// Estado do módulo, não do componente: o bloco da nota desmonta quando o diálogo troca de desenho (uma nota → um bloco por
// arquivo) ou fecha, com uma gravação ainda esperando, e o envio precisa de tudo gravado antes (`flushInvoiceDescriptionSaves`).
// Uma fila só: a última digitação de uma nota chega por último.
let saveQueue: Promise<unknown> = Promise.resolve();
const pendingSaves = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>();
// O último texto digitado de cada arquivo nesta página: o bloco que monta de novo parte dele, e não do estado do servidor,
// que pode ser de antes da última gravação.
const typedValues = new Map<string, string>();

const enqueue = <T,>(write: () => Promise<T>) => {
  const next = saveQueue.then(write);

  saveQueue = next.catch(() => undefined);

  return next;
};

const takePendingSave = (envelopeItemId: string) => {
  const entry = pendingSaves.get(envelopeItemId);

  if (entry) {
    clearTimeout(entry.timer);
    pendingSaves.delete(envelopeItemId);
  }

  return entry;
};

/**
 * v.61: a chave PIX e o vencimento da nota usam a mesma fila (e o mesmo `flushInvoiceDescriptionSaves` antes do envio):
 * agenda `run` para quando a pessoa parar de digitar, no lugar do que esperava com a mesma `key`.
 */
export const scheduleInvoiceFieldSave = (key: string, run: () => void, delayMs = SAVE_DEBOUNCE_MS) => {
  takePendingSave(key);

  pendingSaves.set(key, {
    run,
    timer: setTimeout(() => {
      pendingSaves.delete(key);
      run();
    }, delayMs),
  });
};

/** v.61: grava agora o que esperava com esta `key` (ao sair da caixa). */
export const runInvoiceFieldSave = (key: string) => takePendingSave(key)?.run();

export const enqueueInvoiceFieldSave = enqueue;

/** Grava agora o que esperava a pessoa parar de digitar, e espera a fila de gravações terminar (antes do envio). */
export const flushInvoiceDescriptionSaves = async () => {
  for (const envelopeItemId of [...pendingSaves.keys()]) {
    takePendingSave(envelopeItemId)?.run();
  }

  await saveQueue;
};

export type InvoiceDescriptionFieldProps = {
  envelopeId: string;
  envelopeItemId: string;
  /** A descrição gravada (do estado da nota). */
  value: string | null;
  disabled?: boolean;
};

/**
 * v.50, "Descrição (opcional)" de uma nota ou de um boleto no diálogo de envio: texto livre que quebra a linha sozinho e
 * cresce um pouco, com o contador "123/500". Grava quando a pessoa para de digitar (e ao sair da caixa), sem travar o
 * botão Enviar; o envio espera a última gravação (`flushInvoiceDescriptionSaves`).
 */
export const InvoiceDescriptionField = ({
  envelopeId,
  envelopeItemId,
  value,
  disabled = false,
}: InvoiceDescriptionFieldProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const fieldId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [text, setText] = useState(() => typedValues.get(envelopeItemId) ?? value ?? '');

  useLayoutEffect(() => {
    const textarea = textareaRef.current;

    if (!textarea) {
      return;
    }

    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight + 2, MAX_HEIGHT_PX)}px`;
  }, [text]);

  // O cliente do tRPC (não o `useMutation`): a gravação esperando continua depois que o bloco sai da tela.
  const save = (description: string) => {
    void enqueue(
      async () => await utils.client.revalle.invoice.setDescription.mutate({ envelopeId, envelopeItemId, description }),
    ).catch(() => {
      toast({
        title: t`Não foi possível salvar a descrição. Tente de novo.`,
        variant: 'destructive',
        duration: 5000,
      });
    });
  };

  const onChange = (next: string) => {
    const description = next.slice(0, INVOICE_DESCRIPTION_MAX_LENGTH);
    const run = () => save(description);

    setText(description);
    typedValues.set(envelopeItemId, description);
    takePendingSave(envelopeItemId);

    pendingSaves.set(envelopeItemId, {
      run,
      timer: setTimeout(() => {
        pendingSaves.delete(envelopeItemId);
        run();
      }, SAVE_DEBOUNCE_MS),
    });
  };

  return (
    <div className="flex flex-col gap-1.5" data-testid="invoice-description-field">
      <label htmlFor={fieldId} className="font-medium text-sm">
        <Trans>Descrição (opcional)</Trans>
      </label>

      <Textarea
        ref={textareaRef}
        id={fieldId}
        value={text}
        rows={2}
        maxLength={INVOICE_DESCRIPTION_MAX_LENGTH}
        disabled={disabled}
        placeholder={t`Do que se trata? Ex.: conserto do ar-condicionado do armazém`}
        className="h-auto min-h-[4.25rem] resize-none break-words"
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => takePendingSave(envelopeItemId)?.run()}
        aria-describedby={`${fieldId}-count`}
        data-testid="invoice-description"
      />

      <p id={`${fieldId}-count`} className="self-end text-muted-foreground text-xs tabular-nums">
        {text.length}/{INVOICE_DESCRIPTION_MAX_LENGTH}
      </p>
    </div>
  );
};
