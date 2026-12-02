import type { InvoiceNoteAlert, InvoiceNoteStage, InvoiceNoteStatus } from '@documenso/lib/revalle/invoice/note-status';
import { shortNoteTitles } from '@documenso/lib/revalle/invoice/note-status';
import { cn } from '@documenso/ui/lib/utils';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, ClockIcon, TriangleAlertIcon } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';

/**
 * REVALLE (v.31): o seletor de notas da página da NF num envio com várias notas. Cada aba mostra uma nota (o PDF à
 * esquerda e os cartões dela à direita); a escolhida fica na URL (`#nota-{envelopeItemId}`), a mesma âncora que a lista
 * e o "Corrigir conta" já usam.
 */

export type InvoiceNoteTab = {
  envelopeItemId: string;
  title: string;
  index: number;
  status: InvoiceNoteStatus;
};

const NOTE_HASH_PREFIX = '#nota-';

/** O id da seção (e da âncora) dos cartões da nota. */
export const notePanelId = (envelopeItemId: string) => `nota-${envelopeItemId}`;
export const notePdfPanelId = (envelopeItemId: string) => `nota-pdf-${envelopeItemId}`;
export const noteTabId = (envelopeItemId: string) => `nota-aba-${envelopeItemId}`;

const noteFromHash = (hash: string, ids: readonly string[]) =>
  ids.find((id) => hash === `${NOTE_HASH_PREFIX}${id}`) ?? null;

/**
 * A nota escolhida. O servidor não recebe o `#`, então a primeira renderização é sempre a da primeira nota (a mesma no
 * servidor e no navegador) e a do `#nota-…` entra logo depois. A troca grava o `#` com `replaceState`, fora do roteador:
 * uma navegação com `#` faria o roteador rolar a página até a seção.
 */
export const useSelectedNote = (ids: readonly string[]) => {
  const location = useLocation();
  const [selected, setSelected] = useState<string | null>(null);
  const idsKey = ids.join(',');

  useEffect(() => {
    const id = noteFromHash(location.hash, ids);

    if (id) {
      setSelected(id);
    }
    // `location.key`: um link para a mesma âncora volta a escolher a nota, mesmo depois de trocar de aba.
  }, [location.key, location.hash, idsKey]);

  useEffect(() => {
    const onHashChange = () => {
      const id = noteFromHash(window.location.hash, ids);

      if (id) {
        setSelected(id);
      }
    };

    window.addEventListener('hashchange', onHashChange);

    return () => window.removeEventListener('hashchange', onHashChange);
  }, [idsKey]);

  const select = (id: string) => {
    setSelected(id);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}${NOTE_HASH_PREFIX}${id}`,
    );
  };

  const current = selected && ids.includes(selected) ? selected : (ids[0] ?? null);

  return [current, select] as const;
};

/** Uma linha de situação da aba: ícone, texto e cor (nunca só a cor). */
const NoteStatusLine = ({ status }: { status: InvoiceNoteStage | InvoiceNoteAlert }) => {
  const Icon = status === 'APPROVED' ? CheckIcon : status.startsWith('CHECK_') ? TriangleAlertIcon : ClockIcon;

  return (
    <span
      className={cn(
        'flex items-start gap-1 font-semibold text-xs leading-4',
        status === 'APPROVED' ? 'text-success' : status === 'CHECK_PROBLEM' ? 'text-destructive' : 'text-warning-text',
      )}
      data-testid="invoice-note-tab-status"
      data-status={status}
    >
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        <NoteStatusLabel status={status} />
      </span>
    </span>
  );
};

const NoteStatusLabel = ({ status }: { status: InvoiceNoteStage | InvoiceNoteAlert }) => {
  switch (status) {
    case 'APPROVED':
      return <Trans>Aprovada</Trans>;
    case 'AWAITING_FINANCE':
      return <Trans>Aguardando o Financeiro</Trans>;
    case 'AWAITING_ACCOUNTING':
      return <Trans>Aguardando a Contabilidade</Trans>;
    case 'CHECK_ATTENTION':
      return <Trans>Atenção na conferência</Trans>;
    case 'CHECK_PROBLEM':
      return <Trans>Problema na conferência</Trans>;
  }
};

export const InvoiceNoteSwitcher = ({
  notes,
  selectedId,
  onSelect,
}: {
  notes: InvoiceNoteTab[];
  selectedId: string;
  onSelect: (envelopeItemId: string) => void;
}) => {
  const { t } = useLingui();
  const stripRef = useRef<HTMLDivElement>(null);
  const shortTitles = shortNoteTitles(notes.map((note) => note.title));

  // A aba escolhida (pelo `#nota-…` ou pelo teclado) fica à vista na faixa que rola de lado no celular, sem rolar a página
  // (`scrollIntoView` rolaria a página também).
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(selectedId)}"]`);

    if (!strip || !tab) {
      return;
    }

    const left = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;

    if (left < strip.scrollLeft || left + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 16) });
    }
  }, [selectedId]);

  const focusNote = (index: number) => {
    const note = notes[(index + notes.length) % notes.length];

    onSelect(note.envelopeItemId);
    stripRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(note.envelopeItemId)}"]`)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: notes.length - 1,
    };
    const next = moves[event.key];

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    focusNote(next);
  };

  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label={t`Notas do envio`}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1.5 md:flex-wrap md:overflow-visible"
      data-testid="invoice-note-switcher"
    >
      {notes.map((note, index) => {
        const isSelected = note.envelopeItemId === selectedId;

        return (
          <button
            key={note.envelopeItemId}
            type="button"
            role="tab"
            id={noteTabId(note.envelopeItemId)}
            aria-selected={isSelected}
            aria-controls={`${notePdfPanelId(note.envelopeItemId)} ${notePanelId(note.envelopeItemId)}`}
            tabIndex={isSelected ? 0 : -1}
            title={note.title}
            onClick={() => onSelect(note.envelopeItemId)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              'flex min-h-11 w-[13rem] shrink-0 flex-col items-start gap-0.5 rounded-xl bg-card px-3 py-2 text-left text-sm transition-shadow',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
              isSelected
                ? 'shadow-card ring-2 ring-brand-text'
                : 'text-muted-foreground ring-1 ring-border hover:text-foreground hover:ring-foreground/30',
            )}
            data-testid="invoice-note-tab"
            data-note-id={note.envelopeItemId}
          >
            <span
              className={cn(
                'font-display font-extrabold text-[15px] leading-tight',
                isSelected ? 'text-brand-text' : 'text-foreground',
              )}
            >
              <Trans>Nota {note.index}</Trans>
            </span>
            <span className="w-full truncate text-xs">{shortTitles[index]}</span>
            {note.status.stage && <NoteStatusLine status={note.status.stage} />}
            {note.status.alert && <NoteStatusLine status={note.status.alert} />}
          </button>
        );
      })}
    </div>
  );
};
