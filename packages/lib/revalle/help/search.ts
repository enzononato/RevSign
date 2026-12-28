import { HELP_AREAS, type HelpArticle } from './types';

/**
 * REVALLE (v.67): busca por texto no manual, usada pela Ajuda (no navegador) e pelo servidor MCP. Sem IA: ignora acento,
 * maiúscula e palavras soltas ("como", "de"), aproxima plural e verbo ("enviei" e "enviar") e dá mais peso ao título.
 */

const STOPWORDS = new Set(
  (
    'a ao aos as o os um uma uns umas de do da dos das em no na nos nas por pelo pela para pra pro com sem e ou que se eu ' +
    'me meu minha meus minhas seu sua seus suas voce voces ele ela eles elas isso isto esse essa este esta aquele aquela ' +
    'como quando onde porque qual quais quem quanto quantos ser sou somos sao foi era estar estou esta estao tem tenho ' +
    'temos ter ha vai vou ir posso pode podem podemos consigo consegue conseguem conseguir da dar faco faz fazer fazem ' +
    'preciso precisa quero quer queria ja mais muito aqui la ai so tambem mas ate entre sobre algum alguma alguem ' +
    'revsign sistema'
  ).split(' '),
);

/** Palavras que as pessoas usam no lugar das do manual. */
const SYNONYMS: Record<string, string> = {
  apagar: 'excluir',
  deletar: 'excluir',
  nf: 'nota',
  nfe: 'nota',
  mail: 'email',
  forms: 'formulario',
  funcionario: 'colaborador',
  funcionarios: 'colaborador',
  filial: 'revenda',
  equipe: 'time',
  gpt: 'chatgpt',
};

export const normalizeHelpText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/e-mail/g, 'email');

const singular = (word: string): string => {
  if (word.length < 4) {
    return word;
  }

  return word
    .replace(/(?:oes|aes)$/, 'ao')
    .replace(/ais$/, 'al')
    .replace(/eis$/, 'el')
    .replace(/ns$/, 'm')
    .replace(/res$/, 'r')
    .replace(/s$/, '');
};

const ENDINGS = /(?:ando|endo|indo|aram|eram|iram|ado|ada|ido|ida|ar|er|ir|ei|ou|am|em|a|e|i|o)$/;

const stem = (word: string): string => {
  const base = singular(word);
  const cut = base.replace(ENDINGS, '');

  return cut.length >= 4 ? cut : base;
};

const words = (text: string): string[] => normalizeHelpText(text).match(/[a-z0-9]+/g) ?? [];

export const helpSearchTerms = (query: string): string[] => {
  const terms = words(query.slice(0, 300))
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .map((word) => stem(SYNONYMS[word] ?? word));

  return [...new Set(terms)].slice(0, 20);
};

type IndexedArticle = { article: HelpArticle; weights: Map<string, number> };

const indexArticle = (article: HelpArticle): IndexedArticle => {
  const weights = new Map<string, number>();

  const add = (text: string, weight: number) => {
    for (const word of words(text)) {
      if (STOPWORDS.has(word)) {
        continue;
      }

      const key = stem(SYNONYMS[word] ?? word);

      weights.set(key, Math.max(weights.get(key) ?? 0, weight));
    }
  };

  add(article.title, 10);
  add(article.keywords.join(' '), 7);
  add((article.questions ?? []).map((item) => item.question).join(' '), 6);
  add(article.summary, 5);
  add(HELP_AREAS[article.area].title, 3);
  add([...article.steps, ...(article.questions ?? []).map((item) => item.answer)].join(' '), 2);
  add([...(article.notes ?? []), ...article.limits, article.audience].join(' '), 1.5);

  return { article, weights };
};

// Os artigos são constantes do código: cada um é indexado uma vez.
const indexCache = new WeakMap<HelpArticle, IndexedArticle>();

const getIndex = (article: HelpArticle): IndexedArticle => {
  const cached = indexCache.get(article);

  if (cached) {
    return cached;
  }

  const indexed = indexArticle(article);

  indexCache.set(article, indexed);

  return indexed;
};

const termWeight = (weights: Map<string, number>, term: string): number => {
  const exact = weights.get(term);

  if (exact !== undefined) {
    return exact;
  }

  if (term.length < 4) {
    return 0;
  }

  let best = 0;

  // Palavra digitada pela metade ("formul") ou derivada ("assinatur" e "assin").
  for (const [word, weight] of weights) {
    if (word.length >= 4 && (word.startsWith(term) || term.startsWith(word))) {
      best = Math.max(best, weight * 0.5);
    }
  }

  return best;
};

/** Só procura em `articles`: quem chama passa os visíveis para a pessoa. Sem termo útil, devolve vazio. */
export const searchHelpArticles = (articles: HelpArticle[], query: string, limit = 20): HelpArticle[] => {
  const terms = helpSearchTerms(query);

  if (terms.length === 0) {
    return [];
  }

  const scored = articles.map((article) => {
    const { weights } = getIndex(article);

    return { article, hits: terms.map((term) => termWeight(weights, term)) };
  });

  // Palavra que aparece em quase todo artigo ("documento") pesa menos que a rara ("boleto").
  const rarity = terms.map((_, index) => {
    const found = scored.filter((item) => item.hits[index] > 0).length;

    return Math.log(1 + articles.length / (found || 1));
  });

  return scored
    .map(({ article, hits }) => {
      const matched = hits.filter((hit) => hit > 0).length;
      const sum = hits.reduce((total, hit, index) => total + hit * rarity[index], 0);

      return { article, score: sum * (matched / terms.length) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.article);
};
