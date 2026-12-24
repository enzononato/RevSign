import { formCsvCell } from '@documenso/lib/revalle/forms/csv';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@documenso/ui/primitives/dialog';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { keepPreviousData } from '@tanstack/react-query';
import { DownloadIcon, MailQuestionIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

type Confirmed = 'ALL' | 'YES' | 'NO';

const formatWhen = (value: Date | string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bahia' }).format(
    new Date(value),
  );

/**
 * REVALLE (v.60): Admin → Pessoas → "E-mails pessoais informados". Quem disse "não é meu e-mail" na página de um
 * formulário e digitou outro (assinou na hora, opção A): para acompanhar quem trocou e o RH atualizar o Sólides. Só
 * acompanhamento: nada para aprovar.
 */
export const InformedEmailsPanel = () => {
  const [open, setOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [confirmed, setConfirmed] = useState<Confirmed>('ALL');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data } = trpc.revalle.people.informedEmails.useQuery(
    { search: open ? search || null : null, confirmed: open ? confirmed : 'ALL' },
    { placeholderData: keepPreviousData },
  );

  const rows = data?.rows ?? [];

  const downloadCsv = () => {
    const header = [
      'CPF',
      'Nome',
      'E-mail do Sólides',
      'E-mail informado',
      'Confirmado pelo código',
      'Data',
      'Formulário ou termo',
    ];
    const lines = rows.map((row) =>
      [
        row.cpfMasked,
        row.name,
        row.solidesEmail ?? '',
        row.email,
        row.confirmed ? 'Sim' : 'Não',
        formatWhen(row.createdAt),
        row.formTitle,
      ]
        .map(formCsvCell)
        .join(';'),
    );
    const blob = new Blob([`\uFEFF${[header.map(formCsvCell).join(';'), ...lines].join('\r\n')}\r\n`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'emails-pessoais-informados.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div
        className="mt-4 flex max-w-3xl flex-col gap-3 rounded-lg border bg-muted/40 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        data-testid="informed-emails-panel"
      >
        <div className="flex items-start gap-2">
          <MailQuestionIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <p className="font-medium">E-mails pessoais informados: {data?.total ?? 0}</p>
            <p className="text-muted-foreground">
              Quem disse "não é meu e-mail" na página de um termo e recebeu o código em outro. Assinou na hora; o e-mail
              do Sólides recebeu um aviso. Use a lista para atualizar o Sólides.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="informed-emails-open">
          Ver a lista
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col gap-4 sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>E-mails pessoais informados</DialogTitle>
            <DialogDescription>
              Informados pela pessoa, não confirmados pelo RH. "Confirmado pelo código": ela digitou o código que chegou
              nesse e-mail.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              placeholder="Buscar por nome, CPF, e-mail ou termo"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className="sm:max-w-sm"
              data-testid="informed-emails-search"
            />
            <Select value={confirmed} onValueChange={(value) => setConfirmed(value as Confirmed)}>
              <SelectTrigger className="sm:w-56" data-testid="informed-emails-confirmed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos</SelectItem>
                <SelectItem value="YES">Confirmados pelo código</SelectItem>
                <SelectItem value="NO">Sem o código</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              className="sm:ml-auto"
              disabled={rows.length === 0}
              onClick={downloadCsv}
              data-testid="informed-emails-csv"
            >
              <DownloadIcon className="mr-2 h-4 w-4" />
              Baixar CSV
            </Button>
          </div>

          <div className="min-h-0 overflow-auto rounded-lg border">
            {rows.length === 0 ? (
              <p className="p-6 text-center text-muted-foreground" data-testid="informed-emails-empty">
                Ninguém informou outro e-mail{search || confirmed !== 'ALL' ? ' com estes filtros' : ''}.
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Pessoa</th>
                    <th className="px-3 py-2 font-semibold">E-mail do Sólides</th>
                    <th className="px-3 py-2 font-semibold">E-mail informado</th>
                    <th className="px-3 py-2 font-semibold">Código</th>
                    <th className="px-3 py-2 font-semibold">Quando e onde</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b align-top last:border-0" data-testid="informed-emails-row">
                      <td className="px-3 py-2">
                        <span className="block font-semibold">{row.name}</span>
                        <span className="block text-muted-foreground text-xs">{row.cpfMasked}</span>
                      </td>
                      <td className="break-all px-3 py-2 text-muted-foreground">{row.solidesEmail ?? '—'}</td>
                      <td className="break-all px-3 py-2">{row.email}</td>
                      <td className="whitespace-nowrap px-3 py-2">{row.confirmed ? 'Confirmado' : 'Sem o código'}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        <span className="block whitespace-nowrap">{formatWhen(row.createdAt)}</span>
                        <span className="block break-words">{row.formTitle}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
