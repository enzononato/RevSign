import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { RELEASE_NOTES, releaseNumber } from '../release-notes';
import { HELP_ROUTE_COVERAGE } from './coverage';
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
    expect(ids.length).toBeGreaterThanOrEqual(120);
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

// v.68: o manual acompanha o sistema. Falhou aqui? Veja "Manter o manual" em `revalle/docs/ajuda-e-mcp.md`.
describe('cobertura do manual', () => {
  const ids = new Set(HELP_ARTICLES.map((article) => article.id));

  /** Arquivos de rota de quem está logado, sem a extensão. */
  const routeFiles = (dir: string, prefix = ''): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? routeFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        : /\.tsx?$/.test(entry.name)
          ? [`${prefix}${entry.name.replace(/\.tsx?$/, '')}`]
          : [],
    );

  it('toda versão a partir da v.68 declara os artigos que mudou, ou por que não mudou nenhum', () => {
    for (const { version, help } of RELEASE_NOTES.filter((note) => releaseNumber(note.version) >= 68)) {
      expect(help, `${version}: falta "help" em release-notes.ts`).toBeDefined();

      if (help && 'articles' in help) {
        expect(help.articles.length, `${version}: lista de artigos vazia`).toBeGreaterThan(0);
        expect(new Set(help.articles).size, `${version}: artigo repetido`).toBe(help.articles.length);
        expect(
          help.articles.filter((id) => !ids.has(id)),
          `${version}: artigo que não existe`,
        ).toEqual([]);
      } else {
        expect(help?.none.trim().length, `${version}: escreva o motivo`).toBeGreaterThan(20);
      }
    }
  });

  it('toda rota de quem está logado tem artigo, ou o motivo de não ter', () => {
    const files = routeFiles(path.join(ROUTES_DIR, '_authenticated+'));
    const covered = Object.keys(HELP_ROUTE_COVERAGE);

    expect(files.length).toBeGreaterThan(90);
    expect(
      files.filter((file) => !covered.includes(file)),
      'rota nova: escreva o artigo e ponha em help/coverage.ts',
    ).toEqual([]);
    expect(
      covered.filter((file) => !files.includes(file)),
      'rota que não existe mais: tire de help/coverage.ts',
    ).toEqual([]);

    for (const [file, coverage] of Object.entries(HELP_ROUTE_COVERAGE)) {
      if ('articles' in coverage) {
        expect(coverage.articles.length, file).toBeGreaterThan(0);
        expect(
          coverage.articles.filter((id) => !ids.has(id)),
          file,
        ).toEqual([]);
      } else {
        expect(coverage.none.trim().length, file).toBeGreaterThan(20);
      }
    }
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
    // v.71
    ['o convite não saiu', ['reenviar-e-lembretes', 'acompanhar-documento']],
    ['o que quer dizer abriu o link', ['acompanhar-documento']],
    ['só aparece visualizar e não consigo assinar', ['caixa-de-entrada']],
    ['o codigo nao chega', ['assinar-documento', 'avisos-ao-abrir-para-assinar', 'codigo-por-email-formulario']],
    ['parou de enviar email', ['admin-email-fora-do-ar'], true],
    // v.70
    ['por que não consigo renomear a pasta', ['pastas-de-documentos']],
    ['como saio da unidade', ['sair-da-unidade-ou-excluir-conta']],
    ['quem pode alterar um documento', ['quem-ve-o-que', 'mudar-destinatario-depois-do-envio']],
    // v.68
    ['qual o tamanho maximo do arquivo', ['arquivos-aceitos']],
    ['posso mandar documento em word', ['arquivos-aceitos']],
    ['como faço uma pasta', ['pastas-de-documentos']],
    ['mover documento de pasta', ['pastas-de-documentos', 'acoes-em-varios-documentos']],
    ['apagar varios documentos de uma vez', ['acoes-em-varios-documentos']],
    ['quem pode excluir um documento', ['cancelar-ou-excluir-documento']],
    ['deletar documento', ['cancelar-ou-excluir-documento']],
    ['posso cancelar depois que assinaram', ['cancelar-ou-excluir-documento']],
    ['duplicar documento', ['duplicar-ou-renomear-documento']],
    ['mudar o nome do documento', ['duplicar-ou-renomear-documento']],
    ['tem modelo pronto', ['duplicar-ou-renomear-documento']],
    ['colocar ordem de assinatura', ['papeis-e-ordem-de-assinatura']],
    ['coloquei a pessoa errada pra assinar', ['mudar-destinatario-depois-do-envio']],
    ['quando chega o email de recusa', ['emails-do-documento', 'recusar-documento']],
    ['o link expirou', ['avisos-ao-abrir-para-assinar']],
    ['desenhar assinatura com o dedo', ['desenhar-ou-digitar-assinatura']],
    ['selo da assinatura', ['desenhar-ou-digitar-assinatura']],
    ['onde vejo o que falta assinar', ['caixa-de-entrada']],
    ['baixar certificado', ['certificado-e-historico-do-documento', 'baixar-documento-assinado']],
    ['mudar o prazo para assinar', ['configuracoes-do-documento', 'prazo-e-lembretes-do-time']],
    ['entrar com a digital', ['passkeys']],
    ['mudar minha foto', ['meu-perfil']],
    ['perdi meu celular, como tiro o acesso', ['sessoes-e-atividade', 'app-autenticador', 'passkeys']],
    ['modo escuro', ['tema-claro-ou-escuro']],
    ['o que o gerente pode fazer', ['gerente-do-time']],
    ['relatorio do time', ['analises-do-time']],
    ['mandei a nota pela filial errada', ['escolher-unidade-da-nota']],
    ['esqueci de marcar como nota fiscal', ['marcar-documento-como-nota']],
    ['posso duplicar a nota recusada', ['nota-fiscal-recusada']],
    ['desfazer lancamento', ['lancar-nota-fiscal']],
    ['a ia leu a nota errado', ['leitura-automatica-da-nota']],
    ['o financeiro recebe email da nota', ['emails-da-nota-fiscal']],
    ['o que significa link bloqueado no historico do contrato', ['historico-da-pessoa-no-contrato']],
    ['pausar o envio do contrato', ['pausar-envio-contrato']],
    ['tipos de pergunta', ['tipos-de-pergunta-formulario']],
    ['testar o formulario antes de mandar', ['pre-visualizar-formulario']],
    ['codigo no email do formulario', ['codigo-por-email-formulario']],
    ['mudar a nota de unidade', ['admin-mudar-unidade-da-nota'], true],
    ['devolver notas antigas para a lancar', ['admin-notas-antigas-a-lancar'], true],
    ['criar usuario', ['admin-criar-usuario'], true],
    ['tornar alguem administrador', ['admin-corrigir-conta'], true],
    ['funcionario mudou de revenda', ['admin-pessoa-trocou-de-unidade'], true],
    ['liberar ver o conteudo dos documentos', ['admin-conteudo-dos-documentos'], true],
    ['documento travado, todos assinaram', ['admin-documentos-nao-selados'], true],
    ['colocar aviso para todo mundo', ['admin-aviso-no-topo'], true],
    ['para que serve reparar a mudança', ['admin-reparar-mudanca'], true],
    ['token de api', ['admin-tokens-e-webhooks'], true],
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
