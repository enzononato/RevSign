import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import {
  clampTextBox,
  normalizeTextBoxInput,
  TEXT_BOX_MAX_LENGTH,
  TEXT_BOX_MAX_PER_ITEM,
  type TextBoxRect,
} from '@documenso/lib/revalle/text-box/text-box';
import { alphaid } from '@documenso/lib/universal/id';
import { trpc } from '@documenso/trpc/react';
import type { TTextBox } from '@documenso/trpc/server/revalle-router/text-box/text-box.types';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { useLingui } from '@lingui/react/macro';
import { DocumentStatus } from '@prisma/client';
import { useEffect, useRef, useSyncExternalStore } from 'react';

const SAVE_DEBOUNCE_MS = 400;

const EMPTY_BOXES: TTextBox[] = [];

// Estado do módulo, não da instância (como o bloco "Conta e centro de custo"): a paleta (pôr) e cada página (mover,
// escrever, tirar) usam instâncias diferentes do hook, as páginas saem da tela (lista virtual) com uma gravação ainda
// esperando, e o envio precisa de tudo gravado antes (`flushTextBoxSaves`). Uma fila só: a última gravação de uma caixa
// chega por último (e a criação chega antes de qualquer mudança dela).
let saveQueue: Promise<unknown> = Promise.resolve();
const pendingSaves = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>();
// Cada mudança feita na tela muda a versão da caixa; a resposta de uma gravação só vai para o cache se nada mudou depois.
const localVersions = new Map<string, number>();

const enqueue = <T>(write: () => Promise<T>) => {
  const next = saveQueue.then(write);

  saveQueue = next.catch(() => undefined);

  return next;
};

const cancelPendingSave = (id: string) => {
  const entry = pendingSaves.get(id);

  if (entry) {
    clearTimeout(entry.timer);
    pendingSaves.delete(id);
  }
};

const bumpVersion = (id: string) => {
  const version = (localVersions.get(id) ?? 0) + 1;

  localVersions.set(id, version);

  return version;
};

const runPendingSave = (id: string) => {
  const entry = pendingSaves.get(id);

  if (entry) {
    clearTimeout(entry.timer);
    pendingSaves.delete(id);
    entry.run();
  }
};

/** Grava agora o que esperava a pessoa parar de mexer nas caixas, e espera a fila de gravações terminar. */
export const flushTextBoxSaves = async () => {
  for (const id of [...pendingSaves.keys()]) {
    runPendingSave(id);
  }

  await saveQueue;
};

// A caixa recém-posta abre já para escrever: a paleta pede, a página que mostra a caixa atende.
let editRequest: string | null = null;
const editRequestListeners = new Set<() => void>();

const setEditRequest = (id: string | null) => {
  editRequest = id;

  for (const listener of editRequestListeners) {
    listener();
  }
};

export const useTextBoxEditRequest = () => {
  const id = useSyncExternalStore(
    (listener) => {
      editRequestListeners.add(listener);

      return () => editRequestListeners.delete(listener);
    },
    () => editRequest,
    () => null,
  );

  return { requestedId: id, clearRequest: () => setEditRequest(null) };
};

type UseTextBoxesOptions = {
  /** Relê as caixas do servidor ao montar (a paleta: a cada vez que o passo "Adicionar campos" abre). */
  refetchOnMount?: boolean;
};

/**
 * As caixas de texto de cada arquivo do rascunho aberto no editor (v.50). O cache da consulta `find` é o estado
 * dividido entre a paleta e as páginas: cada mudança vai para ele na hora e para o servidor em seguida (mover,
 * redimensionar e escrever esperam a pessoa parar). O id nasce aqui, então a caixa aparece antes de a gravação voltar.
 * Fora de rascunho as caixas não se editam.
 */
export const useTextBoxes = ({ refetchOnMount = false }: UseTextBoxesOptions = {}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const { envelope } = useCurrentEnvelopeEditor();

  const envelopeId = envelope.id;
  // Modelo também: o documento criado a partir dele leva as caixas de cada arquivo.
  const isDraft = envelope.status === DocumentStatus.DRAFT;
  const findUtils = utils.revalle.textBox.find;

  const { data } = trpc.revalle.textBox.find.useQuery(
    { envelopeId },
    {
      ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
      enabled: isDraft,
      staleTime: Number.POSITIVE_INFINITY,
      refetchOnWindowFocus: false,
    },
  );

  const boxes = data?.boxes ?? EMPTY_BOXES;
  const isEnabled = isDraft && data !== undefined;

  const reload = async () => {
    await flushTextBoxSaves();
    await findUtils.refetch({ envelopeId });
  };

  useEffect(() => {
    if (refetchOnMount && isDraft) {
      void reload();
    }
  }, []);

  // Trocar o PDF de um arquivo apaga as caixas dele no servidor: relê quando os arquivos mudam.
  const itemsKey = envelope.envelopeItems.map((item) => `${item.id}:${item.documentDataId}`).join(',');
  const lastItemsKey = useRef(itemsKey);

  useEffect(() => {
    if (lastItemsKey.current === itemsKey || !isDraft) {
      return;
    }

    lastItemsKey.current = itemsKey;
    void reload();
  }, [itemsKey]);

  const readBox = (id: string) => findUtils.getData({ envelopeId })?.boxes.find((box) => box.id === id) ?? null;

  // Uma leitura em andamento não pode sobrescrever o que acabou de mudar na tela: cancela antes.
  const writeCache = (id: string, update: (box: TTextBox | null) => TTextBox | null) => {
    void findUtils.cancel({ envelopeId });
    findUtils.setData({ envelopeId }, (current) => {
      const list = current?.boxes ?? [];
      const existing = list.find((box) => box.id === id) ?? null;
      const next = update(existing);

      if (!existing) {
        return { boxes: next ? [...list, next] : list };
      }

      return { boxes: next ? list.map((box) => (box.id === id ? next : box)) : list.filter((box) => box.id !== id) };
    });
  };

  const onSaveError = () => {
    toast({
      title: t`Não foi possível salvar a caixa de texto. Tente de novo.`,
      variant: 'destructive',
      duration: 5000,
    });

    void findUtils.refetch({ envelopeId });
  };

  // O cliente do tRPC (não o `useMutation`): a gravação esperando continua depois que a página sai da tela. Grava o que
  // está no cache na hora de gravar (lugar, tamanho e texto); a resposta só devolve o lugar (o texto da tela fica).
  const save = (id: string) => {
    const box = readBox(id);

    if (!box) {
      return;
    }

    const version = localVersions.get(id);
    const { envelopeItemId, page, positionX, positionY, width, height, text } = box;

    void enqueue(
      async () =>
        await utils.client.revalle.textBox.update.mutate({
          envelopeId,
          envelopeItemId,
          id,
          rect: { page, positionX, positionY, width, height },
          text,
        }),
    )
      .then((saved) => {
        if (localVersions.get(id) === version) {
          writeCache(id, (current) =>
            current
              ? {
                  ...current,
                  page: saved.page,
                  positionX: saved.positionX,
                  positionY: saved.positionY,
                  width: saved.width,
                  height: saved.height,
                }
              : null,
          );
        }
      })
      .catch(onSaveError);
  };

  const scheduleSave = (id: string) => {
    cancelPendingSave(id);
    pendingSaves.set(id, {
      run: () => save(id),
      timer: setTimeout(() => {
        pendingSaves.delete(id);
        save(id);
      }, SAVE_DEBOUNCE_MS),
    });
  };

  const countOf = (envelopeItemId: string | null | undefined) =>
    boxes.filter((box) => box.envelopeItemId === envelopeItemId).length;

  /** Põe uma caixa nova no arquivo, grava na hora e pede para abrir a escrita nela. Devolve o id (nulo: no limite). */
  const createBox = (envelopeItemId: string, rect: TextBoxRect): string | null => {
    if (countOf(envelopeItemId) >= TEXT_BOX_MAX_PER_ITEM) {
      toast({
        title: t`Cada arquivo pode ter até ${TEXT_BOX_MAX_PER_ITEM} caixas de texto.`,
        variant: 'destructive',
        duration: 5000,
      });

      return null;
    }

    const id = `rtb_${alphaid()}`;
    const clamped = clampTextBox(rect);

    bumpVersion(id);
    writeCache(id, () => ({ id, envelopeItemId, text: '', ...clamped }));

    void enqueue(
      async () => await utils.client.revalle.textBox.create.mutate({ envelopeId, envelopeItemId, id, rect: clamped }),
    ).catch(onSaveError);

    setEditRequest(id);

    return id;
  };

  /** Arrastou ou redimensionou: o cache muda na hora, o servidor quando a pessoa para. */
  const moveBox = (id: string, rect: TextBoxRect) => {
    const clamped = clampTextBox(rect);

    bumpVersion(id);
    writeCache(id, (current) => (current ? { ...current, ...clamped } : null));
    scheduleSave(id);
  };

  /** Escreveu: um parágrafo só (Enter e quebras viram espaço), até 96 letras. Grava quando a pessoa para. */
  const setText = (id: string, value: string) => {
    const text = normalizeTextBoxInput(value).slice(0, TEXT_BOX_MAX_LENGTH);

    bumpVersion(id);
    writeCache(id, (current) => (current ? { ...current, text } : null));
    scheduleSave(id);
  };

  /** Terminou de escrever (saiu da caixa): grava já o que esperava. */
  const commitBox = (id: string) => runPendingSave(id);

  const removeBox = (box: TTextBox) => {
    cancelPendingSave(box.id);
    bumpVersion(box.id);
    writeCache(box.id, () => null);

    void enqueue(
      async () =>
        await utils.client.revalle.textBox.delete.mutate({
          envelopeId,
          envelopeItemId: box.envelopeItemId,
          id: box.id,
        }),
    ).catch(onSaveError);
  };

  const boxesOf = (envelopeItemId: string | null | undefined, page: number) =>
    boxes.filter((box) => box.envelopeItemId === envelopeItemId && box.page === page);

  return { isEnabled, boxesOf, countOf, createBox, moveBox, setText, commitBox, removeBox };
};
