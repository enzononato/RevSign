import { isInactiveSituacao } from '../../../revalle/collaborator-rows';

/**
 * REVALLE (v.26): as 7 unidades, na ordem da tela. Na v.26 o nome também era a chave na base do RH; desde a v.28 o TI
 * liga cada unidade ao código do RH (`RevalleUnit.hrUnitName`, ex.: "RV-JZ") na página da unidade.
 */
export const REVALLE_DEFAULT_UNITS = [
  'Juazeiro',
  'Bonfim',
  'Petrolina',
  'Ribeira do Pombal',
  'Paulo Afonso',
  'Alagoinhas',
  'Serrinha',
] as const;

/** Sem acento, minúsculas, espaços simples. */
export const foldName = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * A unidade do RH bate com a unidade do RevSign quando o nome é o mesmo (sem acento nem maiúsculas; o código, ex.:
 * "RV-JZ", bate assim) ou termina com ele como palavra inteira: "Senhor do Bonfim" é a unidade "Bonfim". "Juazeiro do
 * Norte" não é "Juazeiro".
 */
export const matchesHrUnit = (hrUnidade: string, hrUnitName: string): boolean => {
  const hr = foldName(hrUnidade);
  const unit = foldName(hrUnitName);

  if (!hr || !unit) {
    return false;
  }

  return hr === unit || hr.endsWith(` ${unit}`);
};

/**
 * A ordem da unidade na tela: a posição entre as 7 (pela chave do RH ou pelo nome da unidade, porque a chave do RH pode
 * ser o código, ex.: "RV-JZ"); as outras no fim.
 */
export const defaultUnitOrder = ({ name, hrUnitName }: { name: string; hrUnitName: string }): number => {
  const keys = [foldName(hrUnitName), foldName(name)];
  const index = REVALLE_DEFAULT_UNITS.findIndex((unit) => keys.includes(foldName(unit)));

  return index === -1 ? REVALLE_DEFAULT_UNITS.length : index;
};

const SEPARATORS = new Set(['-', '\u2013', '\u2014']);

/** As formas do código que podem vir no fim do setor: o código inteiro e a última parte dele ("RV-JZ" → "JZ"). */
const unitCodeSuffixes = (hrUnitName: string | null | undefined): Set<string> => {
  const code = foldName(hrUnitName ?? '');
  const parts = code.split(/[-\u2013\u2014]/).map((part) => part.trim());
  const last = parts[parts.length - 1] ?? '';

  return new Set([code, last].filter((value) => value !== ''));
};

/**
 * Tira do fim do setor o sufixo " - X", "-X" ou " – X" quando X é o código da unidade do RH inteiro ou a última parte
 * dele ("ESTAGIO - JZ" com "RV-JZ" → "ESTAGIO"). Outro sufixo fica. Nunca deixa o nome vazio.
 */
const cutUnitSuffix = (setor: string, hrUnitName: string | null | undefined): string => {
  const suffixes = unitCodeSuffixes(hrUnitName);

  if (suffixes.size === 0) {
    return setor;
  }

  for (let index = 0; index < setor.length; index++) {
    if (!SEPARATORS.has(setor[index])) {
      continue;
    }

    const head = setor.slice(0, index).replace(/[\s\-\u2013\u2014]+$/, '');

    if (head !== '' && suffixes.has(foldName(setor.slice(index + 1)))) {
      return head;
    }
  }

  return setor;
};

/** Palavras pequenas que ficam em minúsculas no meio do nome. */
const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o']);

/** Siglas curtas que ficam em maiúsculas. */
const ACRONYMS = new Set(['TI', 'RH', 'DP', 'ADM', 'CD', 'SAC', 'PCP', 'SESMT', 'CIPA']);

/** Palavras comuns de setor que o RH grava sem acento (chave: sem acento, minúsculas). */
const ACCENTED_WORDS: Record<string, string> = {
  estagio: 'Estágio',
  armazem: 'Armazém',
  logistica: 'Logística',
  administracao: 'Administração',
  manutencao: 'Manutenção',
  operacao: 'Operação',
  operacoes: 'Operações',
  distribuicao: 'Distribuição',
  expedicao: 'Expedição',
  informacao: 'Informação',
  credito: 'Crédito',
  cobranca: 'Cobrança',
  juridico: 'Jurídico',
  seguranca: 'Segurança',
  servicos: 'Serviços',
  gestao: 'Gestão',
  producao: 'Produção',
  patrimonio: 'Patrimônio',
  tecnico: 'Técnico',
  mecanica: 'Mecânica',
  eletrica: 'Elétrica',
  transito: 'Trânsito',
  saude: 'Saúde',
  comercio: 'Comércio',
  analise: 'Análise',
  contabil: 'Contábil',
  fiscal: 'Fiscal',
  trafego: 'Tráfego',
  veiculos: 'Veículos',
  prevencao: 'Prevenção',
  conferencia: 'Conferência',
  recepcao: 'Recepção',
  vigilancia: 'Vigilância',
  diretoria: 'Diretoria',
};

const capitalize = (word: string): string => {
  const lower = word.toLocaleLowerCase('pt-BR');

  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
};

/**
 * REVALLE (v.28): o nome do time a partir do setor do RH. Uma regra só para tudo que liga setor do RH a time (criar os
 * times, "Suas unidades", "Organizar pelo RH", Pessoas e o time principal):
 * - tira o sufixo do código da unidade ("ESTAGIO - JZ" com "RV-JZ" → "ESTAGIO"; outro sufixo fica);
 * - Title Case pt-BR, com as palavras pequenas em minúsculas no meio, as siglas curtas conhecidas em maiúsculas e "/"
 *   preservado ("ADM/JOVEM APRENDIZ" → "ADM/Jovem Aprendiz");
 * - acento pelas palavras comuns de setor ("ESTAGIO" → "Estágio").
 * Comparar setor com time continua pela forma dobrada (`hrSetorKey`).
 */
export const teamNameFromHrSetor = (setor: string, hrUnitName?: string | null): string => {
  const clean = setor.normalize('NFC').replace(/\s+/g, ' ').trim();
  const name = cutUnitSuffix(clean, hrUnitName);
  const words = [...name.matchAll(/[\p{L}\p{N}]+/gu)];

  let result = '';
  let last = 0;

  words.forEach((match, position) => {
    const word = match[0];
    const start = match.index ?? 0;
    const folded = foldName(word);
    const upper = word.toLocaleUpperCase('pt-BR');
    const isEdge = position === 0 || position === words.length - 1;

    let next: string;

    if (ACRONYMS.has(upper)) {
      next = upper;
    } else if (!isEdge && SMALL_WORDS.has(folded)) {
      next = folded;
    } else {
      next = ACCENTED_WORDS[folded] ?? capitalize(word);
    }

    result += name.slice(last, start) + next;
    last = start + word.length;
  });

  return result + name.slice(last);
};

/** Chave de comparação entre setor do RH e nome de time: sem o sufixo do código, sem acento nem maiúsculas. */
export const hrSetorKey = (value: string, hrUnitName?: string | null): string =>
  foldName(cutUnitSuffix(value.replace(/\s+/g, ' ').trim(), hrUnitName));

/**
 * Setores distintos de uma unidade, já com o nome do time (`teamNameFromHrSetor`; repetidos sem acento ou maiúsculas
 * saem, fica o primeiro).
 */
export const setoresForUnit = (
  pairs: { unidade: string; setor: string; situacao?: string | null }[],
  hrUnitName: string,
): string[] => {
  const seen = new Map<string, string>();

  for (const { unidade, setor, situacao } of pairs) {
    // Setor só de desligados não vira time (a mesma lista de situações da lista de colaboradores).
    if (isInactiveSituacao(situacao) || !matchesHrUnit(unidade, hrUnitName)) {
      continue;
    }

    const name = teamNameFromHrSetor(setor, hrUnitName);
    const key = foldName(name);

    if (key && !seen.has(key)) {
      seen.set(key, name);
    }
  }

  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

export type HrUnitSummary = { unidade: string; activePeople: number };

/**
 * REVALLE (v.28): as unidades distintas da base do RH, com quantas pessoas ativas há em cada uma (afastado e sem
 * situação contam como ativos; a mesma regra dos setores). Repetidas sem acento ou maiúsculas viram uma (fica a grafia
 * da primeira). Em ordem pela unidade.
 */
export const summarizeHrUnits = (
  rows: { unidade: string; situacao: string | null; pessoas: number }[],
): HrUnitSummary[] => {
  const byKey = new Map<string, HrUnitSummary>();

  for (const row of rows) {
    const unidade = row.unidade.replace(/\s+/g, ' ').trim();
    const key = foldName(unidade);

    if (!key) {
      continue;
    }

    const summary = byKey.get(key) ?? { unidade, activePeople: 0 };

    if (!isInactiveSituacao(row.situacao)) {
      summary.activePeople += Number.isFinite(row.pessoas) ? row.pessoas : 0;
    }

    byKey.set(key, summary);
  }

  return [...byKey.values()].sort((a, b) => a.unidade.localeCompare(b.unidade, 'pt-BR'));
};

/** Endereço do time (`/t/<url>`): letras, números e hífen, 3 a 30 caracteres. */
export const slugifyTeamUrl = (value: string): string =>
  foldName(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
