import { useDocumentElement } from '@documenso/lib/client-only/hooks/use-document-element';
import { PDF_VIEWER_PAGE_SELECTOR } from '@documenso/lib/constants/pdf-viewer';
import { TEXT_BOX_DEFAULT, TEXT_BOX_MAX_PER_ITEM } from '@documenso/lib/revalle/text-box/text-box';
import { cn } from '@documenso/ui/lib/utils';
import { Trans, useLingui } from '@lingui/react/macro';
import { TypeIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { useTextBoxes } from './use-text-boxes';

type Ghost = { x: number; y: number; width: number; height: number; isOverPage: boolean };

/**
 * O botão "Texto" da paleta do editor (v.50), abaixo de "Conta e centro de custo": arrastar até a página põe uma caixa
 * de texto nova (ou clicar e depois clicar na página; Esc desiste). Várias por arquivo, até 20. A caixa nova já abre
 * para escrever.
 */
export const TextBoxPaletteButton = ({ envelopeItemId }: { envelopeItemId: string | null }) => {
  const { t } = useLingui();
  const { isEnabled, countOf, createBox } = useTextBoxes({ refetchOnMount: true });
  const { getPage } = useDocumentElement();

  const [isPlacing, setIsPlacing] = useState(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);

  const isFull = countOf(envelopeItemId) >= TEXT_BOX_MAX_PER_ITEM;

  const stopPlacing = () => {
    setIsPlacing(false);
    setGhost(null);
  };

  const onMouseMove = useCallback((event: MouseEvent) => {
    const $page = document.querySelector(PDF_VIEWER_PAGE_SELECTOR);
    const pageRect = $page?.getBoundingClientRect();
    const width = pageRect ? (pageRect.width * TEXT_BOX_DEFAULT.width) / 100 : 180;
    const height = pageRect ? (pageRect.height * TEXT_BOX_DEFAULT.height) / 100 : 36;

    setGhost({
      x: event.clientX - width / 2,
      y: event.clientY - height / 2,
      width,
      height,
      isOverPage: getPage(event, PDF_VIEWER_PAGE_SELECTOR) !== null,
    });
  }, []);

  const onMouseUp = useCallback(
    (event: MouseEvent) => {
      const $page = getPage(event, PDF_VIEWER_PAGE_SELECTOR);

      if (!$page || !envelopeItemId) {
        stopPlacing();

        return;
      }

      const { top, left, width, height } = $page.getBoundingClientRect();
      const pageNumber = Number.parseInt($page.getAttribute('data-page-number') ?? '1', 10);

      createBox(envelopeItemId, {
        page: pageNumber,
        positionX: ((event.clientX - left) / width) * 100 - TEXT_BOX_DEFAULT.width / 2,
        positionY: ((event.clientY - top) / height) * 100 - TEXT_BOX_DEFAULT.height / 2,
        width: TEXT_BOX_DEFAULT.width,
        height: TEXT_BOX_DEFAULT.height,
      });

      stopPlacing();
    },
    [envelopeItemId, createBox],
  );

  useEffect(() => {
    if (!isPlacing) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        stopPlacing();
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPlacing, onMouseMove, onMouseUp]);

  if (!isEnabled) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        disabled={!envelopeItemId || isFull}
        title={isFull ? t`Cada arquivo pode ter até ${TEXT_BOX_MAX_PER_ITEM} caixas de texto.` : undefined}
        onClick={() => setIsPlacing(true)}
        onMouseDown={() => setIsPlacing(true)}
        data-selected={isPlacing ? true : undefined}
        data-testid="text-box-palette-button"
        className={cn(
          'mt-2.5 flex h-12 w-full cursor-pointer items-center justify-center gap-x-1.5 rounded-lg border-2 border-slate-400 border-dashed bg-white px-4 text-slate-700 text-sm transition-colors',
          'hover:border-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 data-[selected]:border-slate-600 data-[selected]:bg-slate-100',
          'dark:border-slate-500 dark:bg-slate-900 dark:text-slate-300',
        )}
      >
        <TypeIcon className="h-4 w-4 flex-shrink-0" />
        <Trans>Texto</Trans>
      </button>

      {isPlacing && ghost && (
        <div
          className={cn(
            'pointer-events-none fixed z-50 flex flex-col justify-start rounded-[2px] border-2 border-slate-500 border-dashed bg-white/90 p-1 text-[10px] text-slate-400 leading-tight transition-transform duration-200',
            { '-rotate-6 scale-90 opacity-50': !ghost.isOverPage },
          )}
          style={{ top: ghost.y, left: ghost.x, width: ghost.width, height: ghost.height }}
        >
          <span className="truncate">{t`Escreva aqui`}</span>
        </div>
      )}
    </>
  );
};
