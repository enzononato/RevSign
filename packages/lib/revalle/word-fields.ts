import { normalizeCpf } from './cpf';
import { findUnitCompany, isUnitCompanyWordKey, unitCompanyWordValues } from './unit-companies';
import { foldPlaceholderKey, WORD_BUILTIN_KEYS, WORD_MAX_VALUE_LENGTH, type WordPlaceholder } from './word-template';

// REVALLE (v.37): as planilhas de dados (as do DP) para os campos do Word. Cada planilha tem uma linha de títulos com
// uma coluna de CPF; a coluna de um campo é a que tem o mesmo nome dele (`foldPlaceholderKey`). A junção é pelo CPF.

export type WordFields = Record<string, string>;

export type WordDataEntry = { cpf: string; fields: WordFields };

export type WordDataIndex = {
  entries: WordDataEntry[];
  /** Campos (das planilhas) que têm coluna em pelo menos uma planilha. */
  foundKeys: string[];
  /** Planilhas sem linha de títulos com CPF. */
  unreadableTables: number;
};

/** Até onde procurar a linha de títulos (planilhas do DP às vezes têm um cabeçalho antes). */
const HEADER_SEARCH_ROWS = 10;

export const isBuiltinWordKey = (key: string) => (WORD_BUILTIN_KEYS as readonly string[]).includes(key);

/** Os campos que precisam vir das planilhas de dados. */
export const wordDataKeys = (placeholders: WordPlaceholder[]): string[] =>
  placeholders.filter((placeholder) => !isBuiltinWordKey(placeholder.key)).map((placeholder) => placeholder.key);

const padCpf = (value: string) => {
  const digits = normalizeCpf(value);

  // Planilha que trata o CPF como número perde os zeros à esquerda.
  return digits.length >= 9 && digits.length < 11 ? digits.padStart(11, '0') : digits;
};

const cellValue = (value: string | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, WORD_MAX_VALUE_LENGTH);

/**
 * Junta as planilhas de dados pelo CPF, só com as colunas dos campos (`keys`). O mesmo CPF em mais de uma linha: valem
 * os valores preenchidos que aparecerem primeiro.
 */
export const buildWordDataIndex = (tables: string[][][], keys: string[]): WordDataIndex => {
  const wanted = new Set(keys);
  const byCpf = new Map<string, WordFields>();
  const found = new Set<string>();
  let unreadableTables = 0;

  for (const table of tables) {
    const headerIndex = table
      .slice(0, HEADER_SEARCH_ROWS)
      .findIndex((row) => row.some((cell) => foldPlaceholderKey(String(cell ?? '')) === 'CPF'));

    if (headerIndex < 0) {
      unreadableTables += 1;
      continue;
    }

    const header = table[headerIndex].map((cell) => foldPlaceholderKey(String(cell ?? '')));
    const cpfColumn = header.indexOf('CPF');
    const columns = new Map<string, number>();

    header.forEach((key, index) => {
      if (wanted.has(key) && !columns.has(key)) {
        columns.set(key, index);
        found.add(key);
      }
    });

    for (const row of table.slice(headerIndex + 1)) {
      const cpf = padCpf(String(row[cpfColumn] ?? ''));

      if (cpf.length !== 11) {
        continue;
      }

      const fields = byCpf.get(cpf) ?? {};

      for (const [key, index] of columns) {
        const value = cellValue(row[index]);

        if (value && !fields[key]) {
          fields[key] = value;
        }
      }

      byCpf.set(cpf, fields);
    }
  }

  return {
    entries: [...byCpf].map(([cpf, fields]) => ({ cpf, fields })),
    foundKeys: keys.filter((key) => found.has(key)),
    unreadableTables,
  };
};

/**
 * O que falta para o documento desta pessoa: sem linha nas planilhas de dados, ou um campo obrigatório vazio. Sem campos
 * de planilha no Word, nada falta.
 */
export const wordRowIssues = (placeholders: WordPlaceholder[], fields: WordFields | undefined): string[] => {
  const dataPlaceholders = placeholders.filter((placeholder) => !isBuiltinWordKey(placeholder.key));

  if (dataPlaceholders.length === 0) {
    return [];
  }

  if (!fields) {
    return ['Sem dados na planilha de dados'];
  }

  return dataPlaceholders
    .filter((placeholder) => !placeholder.optional && !fields[placeholder.key]?.trim())
    .map((placeholder) => `Falta ${placeholder.label}`);
};

/** Só os campos do Word, cada valor limpo (o resto da linha não vai para o banco). */
export const pickWordFields = (placeholders: WordPlaceholder[], fields: WordFields | undefined): WordFields => {
  const picked: WordFields = {};

  for (const key of wordDataKeys(placeholders)) {
    const value = cellValue(fields?.[key]);

    if (value) {
      picked[key] = value;
    }
  }

  return picked;
};

/** v.42: o erro da prévia quando o Word usa os dados da empresa e a unidade do RH não leva a uma revenda da tabela. */
export const UNIT_COMPANY_MISSING_ISSUE = 'Revenda do RH sem dados da empresa';

/**
 * O que vai para o documento desta pessoa e o que falta (v.42). Os campos das planilhas (`pickWordFields`) mais os da
 * empresa da revenda, que o servidor tira da unidade do RH (`hr`; null quando o CPF não está no RH): um valor das
 * planilhas com o nome de um campo da empresa nunca entra. Revenda sem empresa na tabela é erro, a não ser que todos os
 * campos da empresa no Word tenham `?`.
 */
export const wordRowData = (
  placeholders: WordPlaceholder[],
  fields: WordFields | undefined,
  hr: { unidade: string | null } | null,
): { issues: string[]; fields: WordFields } => {
  const issues = wordRowIssues(placeholders, fields);
  const picked = pickWordFields(placeholders, fields);
  const companyPlaceholders = placeholders.filter((placeholder) => isUnitCompanyWordKey(placeholder.key));

  if (companyPlaceholders.length === 0 || !hr) {
    return { issues, fields: picked };
  }

  const company = findUnitCompany(hr.unidade);

  if (!company) {
    const isRequired = companyPlaceholders.some((placeholder) => !placeholder.optional);

    return { issues: isRequired ? [...issues, UNIT_COMPANY_MISSING_ISSUE] : issues, fields: picked };
  }

  const values = unitCompanyWordValues(company);

  for (const placeholder of companyPlaceholders) {
    picked[placeholder.key] = values[placeholder.key];
  }

  return { issues, fields: picked };
};

/** O pior caso para a conferência do layout: o valor mais longo de cada campo entre as pessoas. */
export const longestWordValues = (rows: Array<Record<string, string>>): Record<string, string> => {
  const longest: Record<string, string> = {};

  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      if (value.length > (longest[key]?.length ?? -1)) {
        longest[key] = value;
      }
    }
  }

  return longest;
};
