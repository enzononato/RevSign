import type { ReleaseNote } from '../release-notes';
import { HELP_AREAS, type HelpArticle, helpProfileNotice } from './types';

/** REVALLE (v.67): os artigos em texto (Markdown simples), como o servidor MCP devolve. `baseUrl` sem barra no fim. */

export const helpArticleUrl = (baseUrl: string, article: Pick<HelpArticle, 'id'>) => `${baseUrl}/ajuda/${article.id}`;

const list = (title: string, items: string[] | undefined, numbered = false): string[] =>
  items?.length
    ? ['', `## ${title}`, ...items.map((item, index) => `${numbered ? `${index + 1}.` : '-'} ${item}`)]
    : [];

export const renderHelpArticle = (article: HelpArticle, baseUrl: string): string => {
  const notice = helpProfileNotice(article);

  return [
    `# ${article.title}`,
    `Área: ${HELP_AREAS[article.area].title}`,
    `Para quem: ${article.audience}`,
    ...(notice ? [notice] : []),
    '',
    article.summary,
    ...list('Passo a passo', article.steps, true),
    ...list('Bom saber', article.notes),
    ...list('O que não dá para fazer', article.limits),
    ...(article.questions?.length
      ? ['', '## Perguntas', ...article.questions.map((item) => `- ${item.question} ${item.answer}`)]
      : []),
    '',
    `Tela no RevSign: ${article.link.label} (${baseUrl}${article.link.to})`,
    `Artigo na Ajuda: ${helpArticleUrl(baseUrl, article)}`,
  ].join('\n');
};

export const renderHelpArticleLine = (article: HelpArticle, baseUrl: string): string =>
  [
    `- ${article.title} (id: ${article.id})`,
    `  ${article.summary}`,
    ...(article.profiles?.length ? [`  ${helpProfileNotice(article)}`] : []),
    `  ${helpArticleUrl(baseUrl, article)}`,
  ].join('\n');

export const renderReleaseNotes = (notes: ReleaseNote[], baseUrl: string): string =>
  [
    ...notes.map((note) =>
      [
        `## ${note.version} (${note.date.split('-').reverse().join('/')}): ${note.title}`,
        ...note.changes.map((change) => `- ${change}`),
      ].join('\n'),
    ),
    `Página Novidades: ${baseUrl}/novidades`,
  ].join('\n\n');
