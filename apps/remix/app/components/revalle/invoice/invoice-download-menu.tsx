import { Button } from '@documenso/ui/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { Trans } from '@lingui/react/macro';
import { ChevronDownIcon, DownloadIcon } from 'lucide-react';

const downloadHref = (envelopeId: string, itemId: string) => `/notas-fiscais/${envelopeId}/pdf/${itemId}?download=1`;

/**
 * REVALLE (v.31): "Baixar PDF" do cabeçalho da página da NF. Um arquivo: o botão baixa direto. Vários: um botão "Baixar"
 * que abre a lista dos arquivos (antes, um botão por arquivo espremia o título).
 */
export const InvoiceDownloadMenu = ({
  envelopeId,
  items,
}: {
  envelopeId: string;
  items: { id: string; title: string }[];
}) => {
  if (items.length === 0) {
    return null;
  }

  if (items.length === 1) {
    return (
      <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
        <a href={downloadHref(envelopeId, items[0].id)} data-testid="invoice-view-download">
          <DownloadIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden />
          <Trans>Baixar PDF</Trans>
        </a>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-11 w-full sm:w-auto" data-testid="invoice-view-download-menu">
          <DownloadIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden />
          <Trans>Baixar</Trans>
          <ChevronDownIcon className="ml-1.5 h-4 w-4 shrink-0" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto"
      >
        {items.map((item) => (
          <DropdownMenuItem key={item.id} asChild className="min-h-11 cursor-pointer">
            <a href={downloadHref(envelopeId, item.id)} data-testid="invoice-view-download">
              <DownloadIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                <Trans>Baixar PDF: {item.title}</Trans>
              </span>
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
