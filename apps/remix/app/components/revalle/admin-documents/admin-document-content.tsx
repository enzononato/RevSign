import { CONTENT_FORBIDDEN_MESSAGE } from '@documenso/lib/revalle/content-access/rules';
import { Button } from '@documenso/ui/primitives/button';
import { Trans } from '@lingui/react/macro';
import { DownloadIcon, EyeIcon, FileTextIcon, LockIcon } from 'lucide-react';
import { Link } from 'react-router';

/**
 * REVALLE (v.33): os arquivos do documento na página do admin. Com a permissão, "Ver o PDF" e "Baixar" de cada um (só
 * leitura, com registro); sem ela, só os nomes e o aviso. A nota fiscal continua abrindo na página dela (regras da v.26).
 */
export const AdminDocumentContent = ({
  envelopeId,
  content,
}: {
  envelopeId: string;
  content: { canView: boolean; items: { id: string; title: string }[]; invoiceHref: string | null };
}) => (
  <section aria-labelledby="admin-document-content-title" data-testid="admin-document-content">
    <h2 id="admin-document-content-title" className="font-semibold text-lg">
      <Trans>Conteúdo</Trans>
    </h2>

    {content.canView ? (
      <p className="mt-1 text-muted-foreground text-sm">
        <Trans>Só leitura. Cada abertura e cada download ficam registrados em Acessos ao conteúdo.</Trans>
      </p>
    ) : (
      <p className="mt-2 flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        {CONTENT_FORBIDDEN_MESSAGE}
      </p>
    )}

    {content.items.length === 0 ? (
      <p className="mt-3 text-muted-foreground text-sm">
        <Trans>Este documento não tem arquivos.</Trans>
      </p>
    ) : (
      <ul className="mt-3 divide-y rounded-lg border">
        {content.items.map((item) => {
          const href = `/admin/documents/${envelopeId}/conteudo/${item.id}`;

          return (
            <li key={item.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex min-w-0 items-center gap-2 text-sm">
                <FileTextIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 break-words font-medium">{item.title}</span>
              </p>

              {content.canView && (
                <div className="flex shrink-0 gap-2">
                  {/* `<a>`, não `Link`: o arquivo vem da rota própria, fora da navegação do painel. */}
                  <Button asChild variant="outline" className="h-11 flex-1 sm:h-9 sm:flex-none">
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      <EyeIcon className="mr-1.5 h-4 w-4" aria-hidden />
                      <Trans>Ver o PDF</Trans>
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="h-11 flex-1 sm:h-9 sm:flex-none">
                    <a href={`${href}?download=1`}>
                      <DownloadIcon className="mr-1.5 h-4 w-4" aria-hidden />
                      <Trans>Baixar</Trans>
                    </a>
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    )}

    {content.invoiceHref && (
      <Link
        to={content.invoiceHref}
        className="mt-3 inline-flex font-semibold text-brand-text text-sm underline-offset-4 hover:underline"
      >
        <Trans>Abrir a página da nota fiscal</Trans>
      </Link>
    )}
  </section>
);
