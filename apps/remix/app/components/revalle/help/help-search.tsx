import { searchHelpArticles } from '@documenso/lib/revalle/help/search';
import { HELP_AREAS, type HelpArea, type HelpArticle } from '@documenso/lib/revalle/help/types';
import { Input } from '@documenso/ui/primitives/input';
import { Trans, useLingui } from '@lingui/react/macro';
import { ChevronRightIcon, SearchIcon } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

const ArticleLink = ({ article, showArea = false }: { article: HelpArticle; showArea?: boolean }) => (
  <li>
    <Link
      to={`/ajuda/${article.id}`}
      className="flex min-h-11 items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-[15px] leading-snug">{article.title}</span>
        {showArea && (
          <span className="mt-0.5 block text-muted-foreground text-sm leading-snug">
            {HELP_AREAS[article.area].title}. {article.summary}
          </span>
        )}
      </span>
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  </li>
);

/**
 * REVALLE (v.67): a busca e as áreas da Ajuda. Procura só nos artigos que o servidor mandou (os de Admin só vêm para
 * administrador). A busca fica no endereço (`?q=`) para voltar do artigo com o mesmo resultado.
 */
export const HelpSearch = ({ articles }: { articles: HelpArticle[] }) => {
  const { t } = useLingui();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const deferredQuery = useDeferredValue(query.trim());

  const results = useMemo(() => searchHelpArticles(articles, deferredQuery), [articles, deferredQuery]);

  const areas = useMemo(
    () =>
      (Object.keys(HELP_AREAS) as HelpArea[]).flatMap((area) => {
        const inArea = articles.filter((article) => article.area === area);

        return inArea.length > 0 ? [{ area, articles: inArea }] : [];
      }),
    [articles],
  );

  const onQueryChange = (value: string) => {
    setQuery(value);

    const url = new URL(window.location.href);

    if (value.trim()) {
      url.searchParams.set('q', value.trim());
    } else {
      url.searchParams.delete('q');
    }

    // Sem navegar: a página não precisa pedir nada ao servidor a cada letra.
    window.history.replaceState(window.history.state, '', url);
  };

  return (
    <>
      <div className="relative mt-6">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={query}
          maxLength={200}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t`Escreva a sua dúvida`}
          aria-label={t`Buscar na Ajuda`}
          className="h-12 pl-12 text-base"
          data-testid="help-search"
        />
      </div>

      {deferredQuery ? (
        <section className="mt-6" aria-live="polite" data-testid="help-results">
          {results.length > 0 ? (
            <ul className="divide-y overflow-hidden rounded-card bg-card shadow-card">
              {results.map((article) => (
                <ArticleLink key={article.id} article={article} showArea />
              ))}
            </ul>
          ) : (
            <p className="rounded-card bg-card p-5 text-muted-foreground shadow-card">
              <Trans>Nada encontrado. Tente outras palavras, ou limpe a busca para ver todos os artigos.</Trans>
            </p>
          )}
        </section>
      ) : (
        <div className="mt-8 flex flex-col gap-8" data-testid="help-areas">
          {areas.map(({ area, articles: inArea }) => (
            <section key={area} id={HELP_AREAS[area].slug} aria-labelledby={`help-area-${area}`}>
              <h2 id={`help-area-${area}`} className="font-bold font-display text-lg tracking-[-0.02em]">
                {HELP_AREAS[area].title}
              </h2>
              <ul className="mt-3 divide-y overflow-hidden rounded-card bg-card shadow-card">
                {inArea.map((article) => (
                  <ArticleLink key={article.id} article={article} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
};
