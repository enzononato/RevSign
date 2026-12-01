// REVALLE (v.28): o nome do time a partir do setor do RH. Regra pura, usada no servidor (criar os times, "Suas
// unidades", "Organizar pelo RH", Pessoas, o time principal) e na tela (diálogo de Pessoas).

/** Sem acento, minúsculas, espaços simples (o mesmo de `foldName` das unidades). */
const fold = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** `fold` sem espaço em volta de hífen ou travessão ("RV - JZ" → "rv-jz"). */
const foldCode = (value: string): string => fold(value).replace(/\s*([-\u2013\u2014])\s*/g, '$1');

const SEPARATORS = new Set(['-', '\u2013', '\u2014']);

/** As formas do código que podem vir no fim do setor: o código inteiro e a última parte dele ("RV-JZ" → "JZ"). */
const unitCodeSuffixes = (hrUnitName: string | null | undefined): Set<string> => {
  const code = foldCode(hrUnitName ?? '');
  const parts = code.split(/[-\u2013\u2014]/).map((part) => part.trim());
  const last = parts[parts.length - 1] ?? '';

  return new Set([code, last].filter((value) => value !== ''));
};

/**
 * Tira do fim do setor o sufixo " - X", "-X" ou " – X" quando X é o código da unidade do RH inteiro (também escrito
 * "RV - JZ") ou a última parte dele ("ESTAGIO - JZ" com "RV-JZ" → "ESTAGIO"). Outro sufixo fica. Nunca deixa o nome
 * vazio.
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

    if (head !== '' && suffixes.has(foldCode(setor.slice(index + 1)))) {
      return head;
    }
  }

  return setor;
};

/**
 * Palavras de ligação (2 letras ou mais) que ficam em minúsculas no meio do nome. Letra solta ("Equipe A", "DP E RH")
 * fica maiúscula: pode ser a designação de uma equipe.
 */
const SMALL_WORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'ao',
  'aos',
  'na',
  'nas',
  'no',
  'nos',
  'com',
  'para',
  'por',
  'sem',
]);

/** Palavra do RH toda em maiúsculas com até 3 letras: sigla ou numeral ("PDV", "MKT", "II"); fica como está. */
const isShortUpperToken = (word: string): boolean =>
  /^\p{L}{1,3}$/u.test(word) && word === word.toLocaleUpperCase('pt-BR') && word !== word.toLocaleLowerCase('pt-BR');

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
 * - Title Case pt-BR, com as palavras de ligação em minúsculas no meio ("de", "da", "em"...; letra solta fica), as
 *   siglas curtas conhecidas em maiúsculas, palavra toda em maiúsculas de até 3 letras como está ("PDV", "II") e "/"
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
    const folded = fold(word);
    const upper = word.toLocaleUpperCase('pt-BR');
    const isEdge = position === 0 || position === words.length - 1;

    let next: string;

    if (ACRONYMS.has(upper)) {
      next = upper;
    } else if (SMALL_WORDS.has(folded)) {
      next = isEdge ? capitalize(word) : folded;
    } else if (ACCENTED_WORDS[folded]) {
      next = ACCENTED_WORDS[folded];
    } else if (isShortUpperToken(word)) {
      next = word;
    } else {
      next = capitalize(word);
    }

    result += name.slice(last, start) + next;
    last = start + word.length;
  });

  return result + name.slice(last);
};

/** Chave de comparação entre setor do RH e nome de time: sem o sufixo do código, sem acento nem maiúsculas. */
export const hrSetorKey = (value: string, hrUnitName?: string | null): string =>
  fold(cutUnitSuffix(value.normalize('NFC').replace(/\s+/g, ' ').trim(), hrUnitName));

/**
 * O time da unidade para o setor (do RH ou gravado): o de nome igual (sem acento nem maiúsculas); senão o de mesma
 * `hrSetorKey` (sem o sufixo do código dos dois lados: "ESTAGIO - JZ" é o time "Estágio" e o time "Estagio - JZ" é o
 * setor "Estágio"). A mesma regra de `findSetorTeam`, `getPrimaryUnitTeam` e `savePerson`. Null quando não há.
 */
export const resolveHrSetorTeamName = (
  setor: string | null | undefined,
  teamNames: string[],
  hrUnitName?: string | null,
): string | null => {
  const exact = setor ? fold(setor) : '';

  if (!exact) {
    return null;
  }

  const key = hrSetorKey(setor ?? '', hrUnitName);

  return (
    teamNames.find((name) => fold(name) === exact) ??
    teamNames.find((name) => hrSetorKey(name, hrUnitName) === key) ??
    null
  );
};
