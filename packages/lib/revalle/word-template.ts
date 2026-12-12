import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { UNIT_COMPANY_WORD_KEYS } from './unit-companies';

// REVALLE (v.37): o contrato em Word (.docx) com campos como {{NOME}} e {{ENDEREÇO}}, preenchido para cada colaborador.
// O Word guarda o texto em pedaços (`<w:t>`), e o corretor ou uma troca de formatação parte um campo em vários pedaços:
// os campos são procurados no texto juntado e o valor vai no primeiro pedaço (com a formatação dele).

export type WordPlaceholder = {
  /** Nome comparável: maiúsculas, sem acento, sem espaço, `_`, `-` e `.` ("ENDERECO"). */
  key: string;
  /** Como está escrito no Word (sem as chaves e sem o `?`). */
  label: string;
  /** `{{CAMPO?}}`: pode ficar vazio. */
  optional: boolean;
};

/** Campos que vêm da lista e do RH, não das planilhas de dados (v.42: também os da empresa da revenda do RH). */
export const WORD_BUILTIN_KEYS = ['NOME', 'CPF', 'EMAIL', ...UNIT_COMPANY_WORD_KEYS] as const;

export const WORD_MAX_PLACEHOLDERS = 30;
export const WORD_MAX_VALUE_LENGTH = 300;

export class WordTemplateError extends Error {
  constructor(public readonly code: 'WORD_INVALID' | 'WORD_TOO_MANY_FIELDS') {
    super(code);
  }
}

export const foldPlaceholderKey = (label: string): string =>
  label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[\s_.-]+/g, '');

const PLACEHOLDER = /\{\{\s*([^{}]{1,60}?)\s*\}\}/g;
const TEXT_NODE = /<w:t(\s[^>]*)?>([^<]*)<\/w:t>/g;
const PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

const decodeXml = (text: string) =>
  text.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (entity, name: string) => {
    if (name === 'lt') {
      return '<';
    }

    if (name === 'gt') {
      return '>';
    }

    if (name === 'quot') {
      return '"';
    }

    if (name === 'apos') {
      return "'";
    }

    if (name === 'amp') {
      return '&';
    }

    const code = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);

    const isXmlChar = code === 0x9 || code === 0xa || code === 0xd || (code >= 0x20 && code <= 0x10ffff);

    return isXmlChar && !isNonCharacter(code) ? String.fromCodePoint(code) : entity;
  });

const isNonCharacter = (code: number) => (code >= 0xd800 && code <= 0xdfff) || code === 0xfffe || code === 0xffff;

const encodeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const parseLabel = (raw: string): { label: string; optional: boolean } | null => {
  const trimmed = raw.trim();
  const optional = trimmed.endsWith('?');
  const label = (optional ? trimmed.slice(0, -1) : trimmed).trim();

  // Só letras, números, espaço e `_-.`: "{{ algo qualquer, com vírgula }}" não é campo.
  if (!label || !/^[\p{L}\p{N} _.-]+$/u.test(label) || !foldPlaceholderKey(label)) {
    return null;
  }

  return { label, optional };
};

// O fflate aloca o tamanho que cada arquivo do .docx declara: sem teto, um Word de 5 MB pode pedir gigabytes de memória.
const WORD_MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;
const WORD_MAX_ZIP_ENTRIES = 2000;

const readParts = (docx: Uint8Array): Record<string, Uint8Array> => {
  let files: Record<string, Uint8Array>;
  let unzippedBytes = 0;
  let entries = 0;

  try {
    files = unzipSync(docx, {
      filter: (file) => {
        unzippedBytes += file.originalSize;
        entries += 1;

        if (unzippedBytes > WORD_MAX_UNZIPPED_BYTES || entries > WORD_MAX_ZIP_ENTRIES) {
          throw new WordTemplateError('WORD_INVALID');
        }

        return true;
      },
    });
  } catch {
    throw new WordTemplateError('WORD_INVALID');
  }

  if (!files['word/document.xml']) {
    throw new WordTemplateError('WORD_INVALID');
  }

  return files;
};

type TextNode = { start: number; end: number; attrs: string; text: string };

// Um campo nunca atravessa parágrafos (nem células, que terminam num parágrafo): "{{" no fim de um e "NOME}}" no
// começo do outro não formam campo.
const paragraphsOf = (xml: string) => xml.split(/(?<=<\/w:p>)/);

const replaceInParagraph = (xml: string, replace: (raw: string) => string | null): string => {
  const nodes: TextNode[] = [];

  for (const match of xml.matchAll(TEXT_NODE)) {
    nodes.push({
      start: match.index,
      end: match.index + match[0].length,
      attrs: match[1] ?? '',
      text: decodeXml(match[2]),
    });
  }

  const joined = nodes.map((node) => node.text).join('');
  const offsets: number[] = [];
  let total = 0;

  for (const node of nodes) {
    offsets.push(total);
    total += node.text.length;
  }

  const nodeAt = (position: number) => {
    let index = 0;

    while (index + 1 < nodes.length && offsets[index + 1] <= position) {
      index += 1;
    }

    return index;
  };

  const texts = nodes.map((node) => node.text);
  const touched = new Set<number>();
  const matches = [...joined.matchAll(PLACEHOLDER)];

  // De trás para a frente: as posições dos campos anteriores não mudam.
  for (const match of matches.reverse()) {
    const value = replace(match[1]);

    if (value === null) {
      continue;
    }

    const from = match.index;
    const to = from + match[0].length;
    const first = nodeAt(from);
    const last = nodeAt(to - 1);

    for (let index = first; index <= last; index += 1) {
      const nodeStart = offsets[index];
      const cutFrom = Math.max(from - nodeStart, 0);
      const cutTo = Math.min(to - nodeStart, nodes[index].text.length);
      const current = texts[index];

      texts[index] = current.slice(0, cutFrom) + (index === first ? value : '') + current.slice(cutTo);
      touched.add(index);
    }
  }

  if (touched.size === 0) {
    return xml;
  }

  let result = '';
  let cursor = 0;

  nodes.forEach((node, index) => {
    if (!touched.has(index)) {
      return;
    }

    const attrs = /xml:space=/.test(node.attrs) ? node.attrs : `${node.attrs} xml:space="preserve"`;

    result += `${xml.slice(cursor, node.start)}<w:t${attrs}>${encodeXml(texts[index])}</w:t>`;
    cursor = node.end;
  });

  return result + xml.slice(cursor);
};

/** Troca os campos de um XML do Word; `replace` devolve o texto do campo ou null para deixá-lo como está. */
const replaceInXml = (xml: string, replace: (raw: string) => string | null): string =>
  paragraphsOf(xml)
    .map((paragraph) => replaceInParagraph(paragraph, replace))
    .join('');

/** Os campos do Word, na ordem em que aparecem (cada um uma vez; obrigatório vence opcional). */
export const extractWordPlaceholders = (docx: Uint8Array): WordPlaceholder[] => {
  const files = readParts(docx);
  const found = new Map<string, WordPlaceholder>();

  for (const [name, bytes] of Object.entries(files)) {
    if (!PART.test(name)) {
      continue;
    }

    const paragraphs = paragraphsOf(strFromU8(bytes)).map((paragraph) =>
      [...paragraph.matchAll(TEXT_NODE)].map((match) => decodeXml(match[2])).join(''),
    );

    for (const match of paragraphs.flatMap((text) => [...text.matchAll(PLACEHOLDER)])) {
      const parsed = parseLabel(match[1]);

      if (!parsed) {
        continue;
      }

      const key = foldPlaceholderKey(parsed.label);
      const existing = found.get(key);

      if (!existing) {
        found.set(key, { key, label: parsed.label, optional: parsed.optional });
      } else if (existing.optional && !parsed.optional) {
        found.set(key, { ...existing, optional: false });
      }
    }
  }

  if (found.size > WORD_MAX_PLACEHOLDERS) {
    throw new WordTemplateError('WORD_TOO_MANY_FIELDS');
  }

  return [...found.values()];
};

const cleanValue = (value: string) =>
  value
    // biome-ignore lint/suspicious/noControlCharactersInRegex: caracteres de controle não podem ir para o XML do Word
    .replace(/[\u0000-\u001f\u007f\ufffe\uffff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, WORD_MAX_VALUE_LENGTH);

/**
 * O Word com os campos trocados pelos valores (`values` pelo `key`). Campo sem valor fica vazio; o que não é campo fica
 * como está. Devolve um arquivo novo.
 */
export const fillWordTemplate = (docx: Uint8Array, values: Record<string, string>): Uint8Array => {
  const files = readParts(docx);
  const output: Record<string, Uint8Array> = {};

  for (const [name, bytes] of Object.entries(files)) {
    if (!PART.test(name)) {
      output[name] = bytes;
      continue;
    }

    output[name] = strToU8(
      replaceInXml(strFromU8(bytes), (raw) => {
        const parsed = parseLabel(raw);

        return parsed ? cleanValue(values[foldPlaceholderKey(parsed.label)] ?? '') : null;
      }),
    );
  }

  return zipSync(output);
};

/** 11 números → 000.000.000-00 (outro tamanho volta como veio). */
export const formatCpfForWord = (cpf: string): string => {
  const digits = cpf.replace(/\D/g, '');

  return digits.length === 11
    ? `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
    : cpf;
};

/** Os valores dos campos de uma pessoa: os da lista e do RH por cima dos das planilhas. */
export const wordValuesOf = ({
  name,
  cpf,
  email,
  fields,
}: {
  name: string;
  cpf: string;
  email: string;
  fields?: Record<string, string> | null;
}): Record<string, string> => ({
  ...(fields ?? {}),
  NOME: name,
  CPF: formatCpfForWord(cpf),
  EMAIL: email,
});
