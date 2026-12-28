import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  findHelpArticle,
  HELP_AREAS,
  HELP_ARTICLES,
  helpAreasFor,
  helpProfileNotice,
  visibleHelpArticles,
} from './index';
import { searchHelpArticles } from './search';

const ROUTES_DIR = path.join(__dirname, '../../../../apps/remix/app/routes');

/** Endereços das telas a partir dos nomes dos arquivos de rota (flat routes com pastas "+"). */
const routePaths = (dir: string, prefix: string[] = []): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const segments = entry.name
      .replace(/\.tsx?$/, '')
      .replace(/\+$/, '')
      .split('.')
      .filter((segment) => !segment.startsWith('_') && segment !== 'index');

    if (entry.isDirectory()) {
      return routePaths(path.join(dir, entry.name), [...prefix, ...segments]);
    }

    return [`/${[...prefix, ...segments].join('/')}`];
  });

const allText = (article: (typeof HELP_ARTICLES)[number]) => JSON.stringify(article);

describe('manual da Ajuda', () => {
  it('tem ids únicos e no formato do endereço', () => {
    const ids = HELP_ARTICLES.map((article) => article.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
    expect(ids.length).toBeGreaterThanOrEqual(60);
  });

  it('tem todos os campos preenchidos', () => {
    for (const article of HELP_ARTICLES) {
      const texts = [
        article.title,
        article.audience,
        article.summary,
        article.link.label,
        ...article.keywords,
        ...article.steps,
        ...article.limits,
        ...(article.notes ?? []),
        ...(article.questions ?? []).flatMap((item) => [item.question, item.answer]),
      ];

      expect(
        texts.every((text) => text.trim().length > 0 && text === text.trim()),
        article.id,
      ).toBe(true);
      expect(article.steps.length, article.id).toBeGreaterThan(0);
      expect(article.limits.length, article.id).toBeGreaterThan(0);
      expect(article.keywords.length, article.id).toBeGreaterThan(2);
      expect(article.area in HELP_AREAS, article.id).toBe(true);
    }
  });

  it('aponta para telas que existem', () => {
    expect(existsSync(ROUTES_DIR)).toBe(true);

    const routes = new Set(routePaths(ROUTES_DIR));
    const broken = HELP_ARTICLES.filter((article) => !routes.has(article.link.to)).map(
      (article) => `${article.id}: ${article.link.to}`,
    );

    expect(broken).toEqual([]);
  });

  it('não traz endereço de servidor, variável de ambiente, e-mail de pessoa nem travessão', () => {
    for (const article of HELP_ARTICLES) {
      const text = allText(article);

      expect(text, article.id).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
      expect(text, article.id).not.toMatch(/NEXT_|_PRIVATE_|\bdocker\b|\bSMTP\b/i);
      expect(text, article.id).not.toMatch(/[\w.]+@revalle/);
      expect(text, article.id).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
      expect(text, article.id).not.toContain('—');
    }
  });

  it('esconde os artigos de Admin de quem não é admin', () => {
    const forMember = visibleHelpArticles({ isAdmin: false });

    expect(HELP_ARTICLES.filter((article) => article.area === 'ADMIN' && !article.adminOnly)).toEqual([]);
    expect(forMember.some((article) => article.adminOnly)).toBe(false);
    expect(visibleHelpArticles({ isAdmin: true }).length).toBe(HELP_ARTICLES.length);
    expect(findHelpArticle('admin-pessoas', { isAdmin: false })).toBeNull();
    expect(findHelpArticle('admin-pessoas', { isAdmin: true })?.id).toBe('admin-pessoas');
    expect(helpAreasFor({ isAdmin: false }).map((area) => area.slug)).not.toContain('admin');
    expect(helpAreasFor({ isAdmin: true }).map((area) => area.slug)).toContain('admin');
  });

  it('avisa o perfil necessário', () => {
    expect(helpProfileNotice({ profiles: ['FINANCEIRO', 'CONTABILIDADE'] })).toContain('Financeiro ou Contabilidade');
    expect(helpProfileNotice({})).toBeNull();
  });
});

describe('busca do manual', () => {
  // [pergunta real, artigos que respondem (basta um deles entre os 3 primeiros), é admin]
  const QUESTIONS: [string, string[], boolean?][] = [
    ['um time inteiro pode criar formulários?', ['criar-formulario', 'times-que-acompanham-formulario']],
    ['tem como eu fazer uma pessoa criar um formulário?', ['criar-formulario', 'admin-perfis'], true],
    ['esqueci minha senha', ['entrar-e-esqueci-a-senha']],
    ['como configuro o app autenticador no celular', ['app-autenticador']],
    ['como assino um documento', ['assinar-documento']],
    ['não quero assinar, como recuso', ['recusar-documento']],
    ['como baixo o documento assinado', ['baixar-documento-assinado']],
    ['como sei se o documento é verdadeiro', ['verificar-documento']],
    ['como envio um documento para assinar', ['enviar-documento']],
    ['escrever um texto no pdf', ['caixa-de-texto']],
    [
      'a pessoa não recebeu o e-mail, como mando de novo',
      ['reenviar-e-lembretes', 'reenviar-contrato-ou-trocar-email'],
    ],
    ['alguém de fora da empresa pode assinar', ['pessoa-de-fora-assina']],
    ['enviei o arquivo errado, como apago', ['cancelar-ou-excluir-documento']],
    ['como mando uma nota fiscal', ['enviar-nota-fiscal']],
    ['pagar a nota com pix', ['pagar-nota-com-pix']],
    ['a nota tem três boletos', ['pagar-nota-com-boleto', 'boletos-por-vencimento']],
    ['minha nota foi recusada, e agora', ['nota-fiscal-recusada']],
    ['como aprovo uma nota', ['aprovar-nota-fiscal']],
    ['onde vejo os boletos que vencem hoje', ['boletos-por-vencimento']],
    ['quem falta responder o formulário', ['avisar-quem-falta-formulario', 'acompanhar-respostas-formulario']],
    ['termo de equipamento do notebook', ['termos-de-equipamento']],
    ['por que não vejo o documento do meu colega', ['quem-ve-o-que']],
    ['o e-mail mudou de dono', ['admin-email-mudou-de-dono'], true],
    ['desativar a conta de quem saiu da empresa', ['admin-desativar-reativar-conta'], true],
    ['ligar o chatgpt na ajuda', ['ajuda-no-claude-ou-chatgpt']],
  ];

  const top = (query: string, isAdmin: boolean) =>
    searchHelpArticles(visibleHelpArticles({ isAdmin }), query, 3).map((article) => article.id);

  it.each(QUESTIONS)('%s', (question, expected, isAdmin = false) => {
    const withoutAccent = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const result = top(question, isAdmin);

    expect(
      result.some((id) => expected.includes(id)),
      result.join(', '),
    ).toBe(true);
    expect(top(withoutAccent.toUpperCase(), isAdmin)).toEqual(result);
  });

  it('não acha artigo de Admin na lista de quem não é admin, nem responde a pergunta vazia', () => {
    expect(top('inativar pessoa pela folha', false).filter((id) => id.startsWith('admin-'))).toEqual([]);
    expect(top('como faço para', false)).toEqual([]);
    expect(top('xyzwq', false)).toEqual([]);
  });
});
