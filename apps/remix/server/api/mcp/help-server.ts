import { findHelpArticle, HELP_AREAS, helpAreasFor, visibleHelpArticles } from '@documenso/lib/revalle/help';
import { renderHelpArticle, renderHelpArticleLine, renderReleaseNotes } from '@documenso/lib/revalle/help/render';
import { searchHelpArticles } from '@documenso/lib/revalle/help/search';
import { RELEASE_NOTES } from '@documenso/lib/revalle/release-notes';
import { helpAiIssuer } from '@documenso/lib/server-only/revalle/help-ai/config';
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';

/**
 * REVALLE (v.67): as ferramentas do servidor MCP da Ajuda. Só leitura, só o manual e as Novidades, com a mesma visibilidade
 * da página (artigo de Admin só para administrador). Nada de documentos, notas, pessoas ou configurações: não acrescente
 * aqui ferramenta que leia o banco sem refazer o design.
 */

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const text = (value: string, isError = false) => ({
  content: [{ type: 'text' as const, text: value }],
  ...(isError ? { isError: true } : {}),
});

const AREA_SLUGS = Object.values(HELP_AREAS).map((area) => area.slug);

export const createHelpMcpServer = ({ isAdmin }: { isAdmin: boolean }): McpServer => {
  const viewer = { isAdmin };
  const baseUrl = helpAiIssuer();

  const server = new McpServer(
    { name: 'revsign-ajuda', title: 'Ajuda do RevSign', version: '1.0.0' },
    {
      instructions:
        'Manual de uso do RevSign, o sistema de assinaturas e notas fiscais da Revalle. Para responder como usar o ' +
        'RevSign, busque com buscar_na_ajuda e abra o artigo com abrir_artigo antes de responder. Responda em português, ' +
        'com o passo a passo, diga também o que não dá para fazer e inclua o link do artigo. Se o manual não responder, ' +
        'diga isso e não invente. Este servidor não vê documentos, notas fiscais nem pessoas e não faz ações no RevSign.',
    },
  );

  server.registerTool(
    'buscar_na_ajuda',
    {
      title: 'Buscar na Ajuda do RevSign',
      description:
        'Procura no manual de uso do RevSign os artigos que respondem a uma dúvida (assinar, enviar documento, nota ' +
        'fiscal, formulários, contratos, conta e senha, administração). Devolve título, id, resumo e link. Use primeiro.',
      annotations: READ_ONLY,
      inputSchema: fromJsonSchema<{ pergunta: string; limite?: number }>({
        type: 'object',
        properties: {
          pergunta: {
            type: 'string',
            minLength: 2,
            maxLength: 300,
            description: 'A dúvida em português, com as palavras da pessoa.',
          },
          limite: { type: 'integer', minimum: 1, maximum: 10, description: 'Quantos artigos (padrão: 5).' },
        },
        required: ['pergunta'],
        additionalProperties: false,
      }),
    },
    ({ pergunta, limite }) => {
      const articles = searchHelpArticles(visibleHelpArticles(viewer), pergunta, limite ?? 5);

      return text(
        articles.length > 0
          ? articles.map((article) => renderHelpArticleLine(article, baseUrl)).join('\n\n')
          : 'Nenhum artigo encontrado. Tente outras palavras ou use listar_areas para ver todos os artigos.',
      );
    },
  );

  server.registerTool(
    'abrir_artigo',
    {
      title: 'Abrir um artigo da Ajuda',
      description:
        'Devolve um artigo inteiro do manual do RevSign: para quem serve, passo a passo, o que é bom saber, o que não dá ' +
        'para fazer e o link. Use o id que veio de buscar_na_ajuda ou de listar_areas.',
      annotations: READ_ONLY,
      inputSchema: fromJsonSchema<{ id: string }>({
        type: 'object',
        properties: {
          id: { type: 'string', minLength: 1, maxLength: 100, description: 'Exemplo: enviar-nota-fiscal' },
        },
        required: ['id'],
        additionalProperties: false,
      }),
    },
    ({ id }) => {
      const article = findHelpArticle(id, viewer);

      return article
        ? text(renderHelpArticle(article, baseUrl))
        : text('Artigo não encontrado. Use buscar_na_ajuda para achar o id certo.', true);
    },
  );

  server.registerTool(
    'listar_areas',
    {
      title: 'Listar as áreas da Ajuda',
      description: 'Lista as áreas do manual do RevSign com os artigos de cada uma (título e id).',
      annotations: READ_ONLY,
      inputSchema: fromJsonSchema<{ area?: string }>({
        type: 'object',
        properties: { area: { type: 'string', enum: AREA_SLUGS, description: 'Só uma área (opcional).' } },
        additionalProperties: false,
      }),
    },
    ({ area }) => {
      const areas = helpAreasFor(viewer).filter((item) => !area || item.slug === area);

      return text(
        areas.length > 0
          ? areas
              .map((item) =>
                [
                  `## ${item.title} (${item.slug})`,
                  ...item.articles.map((article) => `- ${article.title} (id: ${article.id})`),
                ].join('\n'),
              )
              .join('\n\n')
          : 'Nenhum artigo nesta área.',
      );
    },
  );

  server.registerTool(
    'ver_novidades',
    {
      title: 'Ver as Novidades do RevSign',
      description: 'O que mudou no RevSign nas últimas versões, a mais recente primeiro.',
      annotations: READ_ONLY,
      inputSchema: fromJsonSchema<{ quantidade?: number }>({
        type: 'object',
        properties: {
          quantidade: { type: 'integer', minimum: 1, maximum: 10, description: 'Quantas versões (padrão: 3).' },
        },
        additionalProperties: false,
      }),
    },
    ({ quantidade }) => text(renderReleaseNotes(RELEASE_NOTES.slice(0, quantidade ?? 3), baseUrl)),
  );

  return server;
};
