/**
 * REVALLE (v.67): o manual de uso do RevSign. Módulo puro (sem banco, sem servidor), usado pela página Ajuda e pelo
 * servidor MCP. Mudou uma função? Atualize o artigo dela na mesma versão (ver `revalle/docs/ajuda-e-mcp.md`).
 */

export const HELP_AREAS = {
  CONTA: { slug: 'conta', title: 'Conta e acesso' },
  ASSINAR: { slug: 'assinar', title: 'Assinar documentos' },
  ENVIAR: { slug: 'enviar', title: 'Enviar e acompanhar' },
  TIMES: { slug: 'times', title: 'Revendas e times' },
  NOTAS: { slug: 'notas', title: 'Notas fiscais' },
  CONTRATOS: { slug: 'contratos', title: 'Contratos e termos de equipamento' },
  FORMULARIOS: { slug: 'formularios', title: 'Formulários e termos' },
  ADMIN: { slug: 'admin', title: 'Administração' },
} as const;

export type HelpArea = keyof typeof HELP_AREAS;

/** O perfil que a pessoa precisa ter para usar a função (o artigo continua visível, com o aviso). */
export const HELP_PROFILES = {
  FINANCEIRO: 'Financeiro',
  CONTABILIDADE: 'Contabilidade',
  CRIADOR_FORMULARIOS: 'Criador de formulários',
} as const;

export type HelpProfile = keyof typeof HELP_PROFILES;

export type HelpArticle = {
  /** Endereço em /ajuda/<id>: minúsculas, números e hífen. Não mude depois de publicado. */
  id: string;
  title: string;
  area: HelpArea;
  /** Para quem serve, numa frase curta. */
  audience: string;
  /** Perfis que usam a função (basta um). O administrador não precisa de aviso. */
  profiles?: HelpProfile[];
  /** Só o administrador vê o artigo, na página e no MCP. */
  adminOnly?: boolean;
  /** A resposta em uma ou duas frases. */
  summary: string;
  /** Palavras que a pessoa usaria e que não estão no título. */
  keywords: string[];
  /** Passo a passo, na ordem. Sem número no texto. */
  steps: string[];
  /** O que é bom saber (opcional). */
  notes?: string[];
  /** O que NÃO dá para fazer. */
  limits: string[];
  /** Perguntas reais, com resposta curta (opcional). */
  questions?: { question: string; answer: string }[];
  /** A tela do RevSign onde se faz isso. Rota que existe, sem parâmetro. */
  link: { label: string; to: string };
};

/** "Precisa do perfil Financeiro ou Contabilidade.", ou `null`. */
export const helpProfileNotice = (article: Pick<HelpArticle, 'profiles'>): string | null => {
  if (!article.profiles?.length) {
    return null;
  }

  const names = article.profiles.map((profile) => HELP_PROFILES[profile]);

  return `Precisa do perfil ${names.join(' ou ')}. Quem dá o perfil é um administrador.`;
};
