import { ADMIN_ARTICLES } from './articles/admin';
import { AJUDA_ARTICLES } from './articles/ajuda';
import { AREAS_ARTICLES } from './articles/areas';
import { BASICO_ARTICLES } from './articles/basico';
import { CONTA_ARTICLES } from './articles/conta';
import { DOCUMENTOS_ARTICLES } from './articles/documentos';
import { NOTAS_ARTICLES } from './articles/notas';
import { HELP_AREAS, type HelpArea, type HelpArticle } from './types';

export * from './types';

/**
 * REVALLE (v.67): todos os artigos, na ordem das áreas. Só no servidor: importar daqui numa tela levaria os artigos de Admin
 * ao navegador de todo mundo (a tela usa `types` e `search`, e recebe do loader os artigos que a pessoa vê). Quem mostra usa `visibleHelpArticles` (Admin só para admin).
 */
export const HELP_ARTICLES: HelpArticle[] = (Object.keys(HELP_AREAS) as HelpArea[]).flatMap((area) =>
  [
    ...BASICO_ARTICLES,
    ...CONTA_ARTICLES,
    ...DOCUMENTOS_ARTICLES,
    ...AJUDA_ARTICLES,
    ...NOTAS_ARTICLES,
    ...AREAS_ARTICLES,
    ...ADMIN_ARTICLES,
  ].filter((article) => article.area === area),
);

export type HelpViewer = { isAdmin: boolean };

export const visibleHelpArticles = ({ isAdmin }: HelpViewer): HelpArticle[] =>
  isAdmin ? HELP_ARTICLES : HELP_ARTICLES.filter((article) => !article.adminOnly);

/** `null` tanto para o artigo que não existe como para o de Admin aberto por quem não é admin (mesma resposta). */
export const findHelpArticle = (id: string, viewer: HelpViewer): HelpArticle | null =>
  visibleHelpArticles(viewer).find((article) => article.id === id) ?? null;

/** Áreas com ao menos um artigo visível para a pessoa. */
export const helpAreasFor = (viewer: HelpViewer) => {
  const articles = visibleHelpArticles(viewer);

  return (Object.keys(HELP_AREAS) as HelpArea[]).flatMap((area) => {
    const inArea = articles.filter((article) => article.area === area);

    return inArea.length > 0 ? [{ area, ...HELP_AREAS[area], articles: inArea }] : [];
  });
};
