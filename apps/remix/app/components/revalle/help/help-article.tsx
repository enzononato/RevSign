import { HELP_AREAS, type HelpArticle, helpProfileNotice } from '@documenso/lib/revalle/help/types';
import { Button } from '@documenso/ui/primitives/button';
import { Trans } from '@lingui/react/macro';
import { ArrowLeftIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

const Section = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <section className="mt-7">
    <h2 className="font-bold font-display text-lg tracking-[-0.02em]">{title}</h2>
    {children}
  </section>
);

const Bullets = ({ items }: { items: string[] }) => (
  <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

/** REVALLE (v.67): um artigo do manual. */
export const HelpArticleView = ({ article }: { article: HelpArticle }) => {
  const notice = helpProfileNotice(article);

  return (
    <article data-testid="help-article">
      <Link
        to="/ajuda"
        className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-text text-sm hover:underline"
      >
        <ArrowLeftIcon className="h-4 w-4" aria-hidden />
        <Trans>Todos os artigos</Trans>
      </Link>

      <div className="mt-2 rounded-card bg-card p-5 shadow-card md:p-8">
        <p className="font-semibold text-muted-foreground text-sm">{HELP_AREAS[article.area].title}</p>
        <h1 className="mt-1 font-black font-display text-[28px] leading-[1.1] tracking-[-0.03em] md:text-[34px]">
          {article.title}
        </h1>
        <p className="mt-3 text-[17px] leading-relaxed">{article.summary}</p>
        <p className="mt-3 text-muted-foreground text-sm">
          <Trans>Para quem: {article.audience}</Trans>
        </p>
        {notice && (
          <p className="mt-3 rounded-lg border px-4 py-3 text-sm" data-testid="help-profile-notice">
            {notice}
          </p>
        )}

        <Section title={<Trans>Passo a passo</Trans>}>
          <ol className="mt-2 list-decimal space-y-2 pl-6 leading-relaxed marker:font-bold">
            {article.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Section>

        {article.notes && article.notes.length > 0 && (
          <Section title={<Trans>Bom saber</Trans>}>
            <Bullets items={article.notes} />
          </Section>
        )}

        <Section title={<Trans>O que não dá para fazer</Trans>}>
          <Bullets items={article.limits} />
        </Section>

        {article.questions && article.questions.length > 0 && (
          <Section title={<Trans>Perguntas</Trans>}>
            <dl className="mt-2 space-y-3 leading-relaxed">
              {article.questions.map((item) => (
                <div key={item.question}>
                  <dt className="font-semibold">{item.question}</dt>
                  <dd className="mt-0.5">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        <Button asChild className="mt-8 w-full sm:w-auto">
          <Link to={article.link.to}>{article.link.label}</Link>
        </Button>
      </div>
    </article>
  );
};
