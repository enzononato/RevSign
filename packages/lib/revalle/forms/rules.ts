import { isValidCpf, normalizeCpf } from '../cpf';
import type { RevalleFormAnswers, RevalleFormAudience, RevalleFormKind, RevalleFormQuestion } from './types';
import { REVALLE_FORM_LIMITS } from './types';

// REVALLE (v.57): regras puras da aba Formulários (sem banco), testadas em rules.test.ts.

/** Sem acento, minúsculas e espaços simples: "Juazeiro " = "juazeiro", "Distribuição" = "distribuicao". */
export const foldFormValue = (value: string | null | undefined): string =>
  (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export type RevalleFormPerson = { cpf: string; unit: string | null; sector: string | null };

/**
 * A pessoa está no público do formulário? Todos os ativos; ou só unidades e setores (uma das unidades marcadas E um dos
 * setores marcados; lista vazia vale qualquer um); ou só os CPFs da lista. Quem chama já conferiu que a pessoa está ativa.
 */
export const isInAudience = (audience: RevalleFormAudience, person: RevalleFormPerson): boolean => {
  if (audience.mode === 'ALL') {
    return true;
  }

  if (audience.mode === 'CPFS') {
    return audience.cpfs.includes(normalizeCpf(person.cpf));
  }

  const matches = (values: string[], value: string | null) =>
    values.length === 0 || values.some((item) => foldFormValue(item) === foldFormValue(value));

  return matches(audience.units, person.unit) && matches(audience.sectors, person.sector);
};

/** CPFs colados (um por linha, com ou sem máscara, separados por vírgula ou espaço): válidos sem repetir e inválidos. */
export const parseCpfList = (text: string): { cpfs: string[]; invalid: string[] } => {
  const cpfs: string[] = [];
  const invalid: string[] = [];

  for (const raw of text.split(/[\n,;\t]+/)) {
    const item = raw.trim();

    if (!item) {
      continue;
    }

    const digits = normalizeCpf(item);

    if (!isValidCpf(digits)) {
      invalid.push(item);
      continue;
    }

    if (!cpfs.includes(digits)) {
      cpfs.push(digits);
    }
  }

  return { cpfs, invalid };
};

export type RevalleFormAnswerError = { questionId: string; message: string };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isValidIsoDate = (value: string) => {
  const match = ISO_DATE.exec(value);

  if (!match) {
    return false;
  }

  const date = new Date(`${value}T12:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/**
 * Confere as respostas com as perguntas: obrigatória preenchida, opção que existe, nota inteira de 0 a 10, data válida e
 * tamanho do texto. Devolve só as respostas das perguntas do formulário (o resto é ignorado), já limpas.
 */
export const validateAnswers = (
  questions: RevalleFormQuestion[],
  raw: Record<string, unknown> | null | undefined,
): { ok: true; answers: RevalleFormAnswers } | { ok: false; errors: RevalleFormAnswerError[] } => {
  const answers: RevalleFormAnswers = {};
  const errors: RevalleFormAnswerError[] = [];
  const input = raw ?? {};

  for (const question of questions) {
    const value = input[question.id];
    const fail = (message: string) => errors.push({ questionId: question.id, message });
    const isEmpty =
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '') ||
      (Array.isArray(value) && value.length === 0);

    if (isEmpty) {
      if (question.required) {
        fail('Responda esta pergunta.');
      }

      continue;
    }

    switch (question.type) {
      case 'SHORT_TEXT':
      case 'LONG_TEXT': {
        const max = question.type === 'SHORT_TEXT' ? REVALLE_FORM_LIMITS.shortTextMax : REVALLE_FORM_LIMITS.longTextMax;

        if (typeof value !== 'string') {
          fail('Resposta inválida.');
        } else if (value.trim().length > max) {
          fail(`Use no máximo ${max} letras.`);
        } else {
          answers[question.id] = value.trim();
        }

        break;
      }
      case 'SINGLE': {
        if (typeof value !== 'string' || !(question.options ?? []).includes(value)) {
          fail('Escolha uma das opções.');
        } else {
          answers[question.id] = value;
        }

        break;
      }
      case 'MULTI': {
        const options = question.options ?? [];

        if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !options.includes(item))) {
          fail('Escolha entre as opções.');
        } else {
          // Na ordem das opções, sem repetir.
          answers[question.id] = options.filter((option) => (value as string[]).includes(option));
        }

        break;
      }
      case 'SCORE': {
        const score = typeof value === 'string' ? Number(value) : value;

        if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 10) {
          fail('Escolha uma nota de 0 a 10.');
        } else {
          answers[question.id] = score;
        }

        break;
      }
      case 'DATE': {
        if (typeof value !== 'string' || !isValidIsoDate(value)) {
          fail('Informe uma data válida.');
        } else {
          answers[question.id] = value;
        }

        break;
      }
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, answers };
};

/** Aceita respostas: não foi fechado à mão e o prazo (se houver) não passou. */
export const formIsOpen = (form: { closedAt: Date | null; closesAt: Date | null }, now: Date = new Date()): boolean =>
  form.closedAt === null && (form.closesAt === null || form.closesAt.getTime() > now.getTime());

/**
 * O que a pessoa viu, num texto estável (mesma definição = mesmo texto = mesmo SHA-256): título, apresentação, texto do
 * termo e as perguntas com as opções.
 */
export const buildFormSnapshot = (form: {
  kind: RevalleFormKind;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
}): string => {
  const lines = [`Tipo: ${form.kind}`, `Título: ${form.title}`];

  if (form.intro.trim()) {
    lines.push('', 'Apresentação:', form.intro.trim());
  }

  if (form.termText?.trim()) {
    lines.push('', 'Termo:', form.termText.trim());
  }

  form.questions.forEach((question, index) => {
    lines.push(
      '',
      `Pergunta ${index + 1} [${question.id}] (${question.type}${question.required ? ', obrigatória' : ''}): ${question.label}`,
    );

    for (const option of question.options ?? []) {
      lines.push(`  - ${option}`);
    }
  });

  return lines.join('\n');
};

/** A resposta em texto, para o CSV e a tabela ("Sim; Não", "8", "2026-12-23"). */
export const formatAnswer = (value: unknown): string => {
  if (value === undefined || value === null) {
    return '';
  }

  if (Array.isArray(value)) {
    return value.join('; ');
  }

  return String(value);
};

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }

  return JSON.stringify(value ?? null);
};

/**
 * Mesmo conteúdo JSON, sem depender da ordem das chaves (o jsonb do Postgres reordena) nem de chaves com `undefined`.
 * Usado para saber se as perguntas mudaram num formulário que já tem respostas.
 */
export const sameFormJson = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);
