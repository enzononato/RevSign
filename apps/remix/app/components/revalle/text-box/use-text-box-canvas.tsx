import type { PageRenderData } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { ANNOTATION_BOX_PADDING_PT } from '@documenso/lib/revalle/invoice/annotation-box';
import {
  normalizeTextBoxInput,
  placeTextBoxText,
  TEXT_BOX_MAX_FONT_SIZE,
  TEXT_BOX_MAX_LENGTH,
  TEXT_BOX_MIN,
} from '@documenso/lib/revalle/text-box/text-box';
import { konvaTextFontFamily } from '@documenso/lib/universal/field-renderer/field-generic-items';
import type { TTextBox } from '@documenso/trpc/server/revalle-router/text-box/text-box.types';
import { useLingui } from '@lingui/react/macro';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { TrashIcon } from 'lucide-react';
import type { MutableRefObject, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { measureTextOnScreen } from './measure-text';
import { useTextBoxEditRequest, useTextBoxes } from './use-text-boxes';

const BOX_NAME = 'revalle-text-box';
const LISTENER_NAMESPACE = '.revalleTextBox';
const BOX_STROKE = '#64748b';
const BOX_FILL = 'rgba(255, 255, 255, 0.6)';
const PLACEHOLDER_COLOR = '#94a3b8';
const LINE_HEIGHT = 1.4;
// Do alto da linha do Konva (altura de linha 1,4) até a linha de base, em relação à fonte.
const KONVA_TOP_TO_BASELINE_RATIO = 1.0;
// Altura da etiqueta acima da caixa, em pixels de tela; sem espaço acima (caixa no alto da página), ela vai abaixo.
const LABEL_OFFSET_PX = 40;

type UseTextBoxCanvasOptions = {
  stage: MutableRefObject<Konva.Stage | null>;
  pageLayer: MutableRefObject<Konva.Layer | null>;
  pageData: PageRenderData;
  envelopeItemId: string | null;
  /** Algum campo do upstream está selecionado: a caixa deixa de estar. */
  isFieldSelected: boolean;
  /** Uma caixa foi selecionada: o renderizador limpa a seleção dos campos. */
  onSelect: () => void;
};

type BoxNodes = { group: Konva.Group; rect: Konva.Rect; text: Konva.Text };

/**
 * As caixas de texto de quem envia numa página do editor (v.50): um grupo Konva por caixa, fora dos campos do upstream
 * (não entra na seleção em área, no seletor de destinatário nem nos campos salvos), abaixo dos campos, com um
 * Transformer por cima de tudo. O texto aparece em preto, no tamanho e com as quebras do PDF final; vazia, "Escreva
 * aqui" em cinza. Clicar (sem arrastar) abre a escrita no próprio lugar: uma caixa de texto HTML por cima, que quebra a
 * linha sozinha, com o contador "40/96". A etiqueta, o botão de tirar e a escrita são HTML sobre o canvas (`overlay`).
 *
 * Chamar depois do `usePageRenderer`: o efeito que desenha precisa rodar depois do que cria o palco.
 */
export const useTextBoxCanvas = ({
  stage,
  pageLayer,
  pageData,
  envelopeItemId,
  isFieldSelected,
  onSelect,
}: UseTextBoxCanvasOptions): { overlay: ReactNode } => {
  const { t } = useLingui();
  const { isEnabled, boxesOf, moveBox, setText, commitBox, removeBox } = useTextBoxes();
  const { requestedId, clearRequest } = useTextBoxEditRequest();

  const { pageNumber, pageWidth, pageHeight, scale, imageLoadingState } = pageData;

  const pageBoxes = isEnabled ? boxesOf(envelopeItemId, pageNumber) : [];
  const boxesKey = pageBoxes
    .map((box) => [box.id, box.positionX, box.positionY, box.width, box.height, box.text].join(':'))
    .join('|');

  const nodesRef = useRef(new Map<string, BoxNodes>());
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);

  onSelectRef.current = onSelect;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [changingId, setChangingId] = useState<string | null>(null);

  const placeholder = t`Escreva aqui`;

  const select = (id: string | null) => {
    if (id && selectedIdRef.current !== id) {
      onSelectRef.current();
    }

    selectedIdRef.current = id;
    setSelectedId(id);
  };

  /** Escreve o texto do jeito da selagem: posição e tamanho da caixa em pt, origem no topo-esquerda da página. */
  const applyText = (
    node: Konva.Text,
    value: string,
    box: { x: number; y: number; width: number; height: number },
    offset: { x: number; y: number },
  ) => {
    if (!value.trim()) {
      node.setAttrs({
        x: offset.x + ANNOTATION_BOX_PADDING_PT,
        y: offset.y + ANNOTATION_BOX_PADDING_PT,
        width: Math.max(1, box.width - ANNOTATION_BOX_PADDING_PT * 2),
        text: placeholder,
        fontSize: TEXT_BOX_MAX_FONT_SIZE,
        fill: PLACEHOLDER_COLOR,
        wrap: 'word',
      });

      return;
    }

    const layout = placeTextBoxText({ text: value, box, pageHeight, measure: measureTextOnScreen });
    const first = layout.lines[0];

    node.setAttrs({
      x: offset.x + (first ? first.x - box.x : ANNOTATION_BOX_PADDING_PT),
      y: offset.y + (first ? first.baseline - box.y - layout.size * KONVA_TOP_TO_BASELINE_RATIO : 0),
      width: undefined,
      text: layout.lines.map((line) => line.text).join('\n'),
      fontSize: layout.size,
      fill: 'black',
      wrap: 'none',
    });
  };

  useEffect(() => {
    const currentStage = stage.current;
    const layer = pageLayer.current;

    if (!currentStage || !layer || pageBoxes.length === 0 || !envelopeItemId || imageLoadingState !== 'loaded') {
      return;
    }

    const nodes = nodesRef.current;

    const minWidth = (currentStage.width() * TEXT_BOX_MIN.width) / 100;
    const minHeight = (currentStage.height() * TEXT_BOX_MIN.height) / 100;

    const transformer = new Konva.Transformer({
      rotateEnabled: false,
      keepRatio: false,
      flipEnabled: false,
      ignoreStroke: true,
      borderStroke: BOX_STROKE,
      anchorStroke: BOX_STROKE,
      anchorSize: 8,
      boundBoxFunc: (oldBox, newBox) => {
        const isTooSmall =
          (newBox.width < minWidth && newBox.width < oldBox.width) ||
          (newBox.height < minHeight && newBox.height < oldBox.height);
        const isOutside =
          newBox.x < -0.5 ||
          newBox.y < -0.5 ||
          newBox.x + newBox.width > currentStage.width() + 0.5 ||
          newBox.y + newBox.height > currentStage.height() + 0.5;

        return isTooSmall || isOutside ? oldBox : newBox;
      },
    });

    for (const box of pageBoxes) {
      const width = (box.width / 100) * pageWidth;
      const height = (box.height / 100) * pageHeight;

      const group = new Konva.Group({
        name: BOX_NAME,
        id: `${BOX_NAME}-${box.id}`,
        x: (box.positionX / 100) * pageWidth,
        y: (box.positionY / 100) * pageHeight,
        draggable: true,
      });

      // O Transformer segura o retângulo (não o grupo): o texto que passa da borda não aumenta a área de redimensionar.
      const rect = new Konva.Rect({
        width,
        height,
        fill: BOX_FILL,
        stroke: BOX_STROKE,
        strokeWidth: 1,
        dash: [4, 3],
        cornerRadius: 2,
        strokeScaleEnabled: false,
      });

      const text = new Konva.Text({
        fontFamily: konvaTextFontFamily,
        lineHeight: LINE_HEIGHT,
        listening: false,
        visible: box.id !== editingId,
      });

      applyText(text, box.text, { x: group.x(), y: group.y(), width, height }, { x: 0, y: 0 });

      group.add(rect, text);

      // Posições do palco (com a escala da página): a caixa não sai da página ao arrastar.
      group.dragBoundFunc((pos) => ({
        x: Math.max(0, Math.min(currentStage.width() - rect.width() * scale, pos.x)),
        y: Math.max(0, Math.min(currentStage.height() - rect.height() * scale, pos.y)),
      }));

      const commit = () => {
        moveBox(box.id, {
          page: pageNumber,
          positionX: (group.x() / pageWidth) * 100,
          positionY: (group.y() / pageHeight) * 100,
          width: (rect.width() / pageWidth) * 100,
          height: (rect.height() / pageHeight) * 100,
        });
      };

      group.on('mousedown touchstart', () => select(box.id));
      // Clique sem arrastar (o Konva não solta o clique depois de um arraste): abre a escrita.
      group.on('click tap', () => {
        select(box.id);
        setEditingId(box.id);
      });
      group.on('mouseenter', () => {
        currentStage.container().style.cursor = 'move';
      });
      group.on('mouseleave', () => {
        currentStage.container().style.cursor = '';
      });
      group.on('dragstart', () => {
        select(box.id);
        setChangingId(box.id);
      });
      group.on('dragend', () => {
        setChangingId(null);
        commit();
      });

      rect.on('transformstart', () => setChangingId(box.id));

      // Redimensiona o retângulo em vez de esticar; o texto se arruma na nova largura enquanto a pessoa puxa.
      rect.on('transform', () => {
        const nextWidth = rect.width() * rect.scaleX();
        const nextHeight = rect.height() * rect.scaleY();

        rect.setAttrs({ width: nextWidth, height: nextHeight, scaleX: 1, scaleY: 1 });
        applyText(
          text,
          box.text,
          { x: group.x() + rect.x(), y: group.y() + rect.y(), width: nextWidth, height: nextHeight },
          { x: rect.x(), y: rect.y() },
        );
      });

      // A âncora de cima ou da esquerda move o retângulo dentro do grupo: o grupo vai para lá e o retângulo volta a 0,0.
      rect.on('transformend', () => {
        group.position({ x: group.x() + rect.x(), y: group.y() + rect.y() });
        rect.position({ x: 0, y: 0 });
        setChangingId(null);
        commit();
      });

      layer.add(group);
      group.moveToBottom();
      nodes.set(box.id, { group, rect, text });
    }

    layer.add(transformer);
    transformerRef.current = transformer;

    const isBoxTarget = (target: Konva.Node) =>
      target.getParent() === transformer || Boolean(target.findAncestor(`.${BOX_NAME}`, true));

    currentStage.on(
      `mousedown${LISTENER_NAMESPACE} touchstart${LISTENER_NAMESPACE}`,
      (event: KonvaEventObject<Event>) => {
        if (!isBoxTarget(event.target)) {
          select(null);
        }
      },
    );

    const selected = selectedIdRef.current ? nodes.get(selectedIdRef.current) : undefined;

    transformer.nodes(selected && selectedIdRef.current !== editingId ? [selected.rect] : []);
    transformer.moveToTop();
    layer.batchDraw();

    return () => {
      currentStage.off(LISTENER_NAMESPACE);
      currentStage.container().style.cursor = '';
      transformer.destroy();
      transformerRef.current = null;

      for (const { group } of nodes.values()) {
        group.destroy();
      }

      nodes.clear();
    };
  }, [imageLoadingState, scale, pageWidth, pageHeight, pageNumber, envelopeItemId, placeholder, boxesKey, editingId]);

  useEffect(() => {
    const transformer = transformerRef.current;

    if (!transformer) {
      return;
    }

    const selected = selectedId ? nodesRef.current.get(selectedId) : undefined;

    transformer.nodes(selected && selectedId !== editingId ? [selected.rect] : []);
    // Os campos sobem ao serem selecionados (`moveToTop` do upstream): as alças ficam sempre por cima.
    transformer.moveToTop();
    transformer.getLayer()?.batchDraw();
  }, [selectedId, editingId, boxesKey]);

  useEffect(() => {
    if (isFieldSelected) {
      select(null);
      setEditingId(null);
    }
  }, [isFieldSelected]);

  // Outro arquivo: nada fica selecionado.
  useEffect(() => {
    select(null);
    setEditingId(null);
  }, [envelopeItemId]);

  // A caixa selecionada (ou em escrita) foi tirada: solta.
  useEffect(() => {
    if (selectedId && !pageBoxes.some((box) => box.id === selectedId)) {
      select(null);
    }

    if (editingId && !pageBoxes.some((box) => box.id === editingId)) {
      setEditingId(null);
    }
  }, [boxesKey]);

  // A caixa que acabou de ser posta pela paleta abre já para escrever (na página em que ela caiu).
  useEffect(() => {
    if (requestedId && pageBoxes.some((box) => box.id === requestedId)) {
      clearRequest();
      select(requestedId);
      setEditingId(requestedId);
    }
  }, [requestedId, boxesKey]);

  if (!envelopeItemId || pageBoxes.length === 0 || imageLoadingState !== 'loaded') {
    return { overlay: null };
  }

  const activeId = editingId ?? selectedId;
  const active = activeId ? (pageBoxes.find((box) => box.id === activeId) ?? null) : null;

  if (!active || changingId === active.id) {
    return { overlay: null };
  }

  const left = (active.positionX / 100) * pageWidth * scale;
  const top = (active.positionY / 100) * pageHeight * scale;
  const width = (active.width / 100) * pageWidth * scale;
  const height = (active.height / 100) * pageHeight * scale;
  const isLabelBelow = top < LABEL_OFFSET_PX;
  const isEditing = editingId === active.id;

  const overlay = (
    <div
      className="pointer-events-none absolute"
      style={{ left, top, width, height, zIndex: 20 }}
      data-testid="text-box"
      data-text-box-id={active.id}
      data-page={active.page}
    >
      <div
        className="absolute left-0 flex items-center gap-1 whitespace-nowrap"
        style={isLabelBelow ? { top: height + (isEditing ? 22 : 4) } : { bottom: height + 4 }}
      >
        <span className="rounded-sm bg-slate-600 px-1.5 py-0.5 font-medium text-[11px] text-white leading-none">
          {t`Texto`}
        </span>

        <button
          type="button"
          title={t`Tirar a caixa de texto`}
          aria-label={t`Tirar a caixa de texto`}
          className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-sm bg-gray-900 text-gray-300 transition-colors hover:text-white"
          data-testid="text-box-remove"
          // Antes do `blur` da escrita: o clique não pode virar "terminou de escrever" e depois sumir.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            select(null);
            setEditingId(null);
            removeBox(active);
          }}
        >
          <TrashIcon className="h-4 w-4" />
        </button>
      </div>

      {isEditing && (
        <TextBoxEditor
          key={active.id}
          box={active}
          scale={scale}
          minHeight={height}
          placeholder={placeholder}
          onChange={(value) => setText(active.id, value)}
          onDone={() => {
            commitBox(active.id);
            setEditingId(null);
          }}
        />
      )}
    </div>
  );

  return { overlay };
};

type TextBoxEditorProps = {
  box: TTextBox;
  scale: number;
  minHeight: number;
  placeholder: string;
  onChange: (value: string) => void;
  onDone: () => void;
};

/**
 * A escrita no próprio lugar: quebra a linha sozinha (sem rolagem para o lado), cresce para baixo se o texto passar da
 * caixa, Enter termina (o texto é um parágrafo só), Esc também. Até 96 letras, com o contador embaixo.
 */
const TextBoxEditor = ({ box, scale, minHeight, placeholder, onChange, onDone }: TextBoxEditorProps) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  // O texto da escrita fica aqui enquanto a pessoa digita: o cache da tela (de onde vem `box.text`) só se atualiza um
  // instante depois de cada tecla, e uma textarea controlada por ele perdia e embaralhava letras digitadas depressa.
  const [value, setValue] = useState(box.text);

  useEffect(() => {
    const element = ref.current;

    if (element) {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }
  }, []);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element) {
      element.style.height = 'auto';
      element.style.height = `${Math.max(minHeight, element.scrollHeight)}px`;
    }
  }, [value, minHeight, scale]);

  return (
    <div className="absolute top-0 left-0 w-full">
      <textarea
        ref={ref}
        value={value}
        maxLength={TEXT_BOX_MAX_LENGTH}
        rows={1}
        wrap="soft"
        spellCheck
        placeholder={placeholder}
        data-testid="text-box-input"
        className="pointer-events-auto block w-full resize-none overflow-hidden whitespace-pre-wrap break-words rounded-[2px] border border-slate-500 border-dashed bg-white text-black outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-slate-400/50"
        style={{
          minHeight,
          fontSize: TEXT_BOX_MAX_FONT_SIZE * scale,
          lineHeight: LINE_HEIGHT,
          padding: ANNOTATION_BOX_PADDING_PT * scale,
          fontFamily: konvaTextFontFamily,
          overflowWrap: 'anywhere',
        }}
        onChange={(event) => {
          const next = normalizeTextBoxInput(event.target.value).slice(0, TEXT_BOX_MAX_LENGTH);

          setValue(next);
          onChange(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        onBlur={onDone}
      />

      <div className="mt-0.5 flex justify-end">
        <span
          className="rounded-sm bg-white/90 px-1 text-[11px] text-slate-500 tabular-nums leading-tight"
          data-testid="text-box-counter"
        >
          {value.length}/{TEXT_BOX_MAX_LENGTH}
        </span>
      </div>
    </div>
  );
};
