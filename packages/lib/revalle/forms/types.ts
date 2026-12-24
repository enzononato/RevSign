import { z } from 'zod';

// REVALLE (v.57): aba Formulários. Tipos e validação da definição de um formulário (o que o criador monta na tela).

export const REVALLE_FORM_KINDS = ['FORM', 'TERM_ACCEPT', 'TERM_SIGN'] as const;

export type RevalleFormKind = (typeof REVALLE_FORM_KINDS)[number];

export const REVALLE_FORM_QUESTION_TYPES = ['SHORT_TEXT', 'LONG_TEXT', 'SINGLE', 'MULTI', 'SCORE', 'DATE'] as const;

export type RevalleFormQuestionType = (typeof REVALLE_FORM_QUESTION_TYPES)[number];

export const REVALLE_FORM_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  introMax: 5000,
  termTextMax: 20000,
  questionsMax: 60,
  labelMax: 300,
  optionsMax: 30,
  optionMax: 150,
  shortTextMax: 300,
  longTextMax: 5000,
  cpfsMax: 5000,
  filterValuesMax: 100,
} as const;

export const ZRevalleFormQuestion = z
  .object({
    id: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/),
    label: z.string().trim().min(1, 'Escreva a pergunta.').max(REVALLE_FORM_LIMITS.labelMax),
    type: z.enum(REVALLE_FORM_QUESTION_TYPES),
    required: z.boolean(),
    options: z
      .array(z.string().trim().min(1).max(REVALLE_FORM_LIMITS.optionMax))
      .max(REVALLE_FORM_LIMITS.optionsMax)
      .optional(),
  })
  .superRefine((question, ctx) => {
    const needsOptions = question.type === 'SINGLE' || question.type === 'MULTI';
    const options = question.options ?? [];

    if (needsOptions && options.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Escolha precisa de pelo menos 2 opções.' });
    }

    if (needsOptions && new Set(options.map((option) => option.toLowerCase())).size !== options.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Há opções repetidas.' });
    }
  });

export type RevalleFormQuestion = z.infer<typeof ZRevalleFormQuestion>;

export const ZRevalleFormAudience = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('ALL') }),
  z.object({
    mode: z.literal('FILTER'),
    units: z.array(z.string().trim().min(1).max(150)).max(REVALLE_FORM_LIMITS.filterValuesMax),
    sectors: z.array(z.string().trim().min(1).max(150)).max(REVALLE_FORM_LIMITS.filterValuesMax),
  }),
  z.object({
    mode: z.literal('CPFS'),
    cpfs: z
      .array(z.string().regex(/^\d{11}$/))
      .min(1, 'Cole pelo menos um CPF.')
      .max(REVALLE_FORM_LIMITS.cpfsMax),
  }),
]);

export type RevalleFormAudience = z.infer<typeof ZRevalleFormAudience>;

export const ZRevalleFormDefinition = z
  .object({
    kind: z.enum(REVALLE_FORM_KINDS),
    title: z
      .string()
      .trim()
      .min(REVALLE_FORM_LIMITS.titleMin, 'O título precisa de pelo menos 3 letras.')
      .max(REVALLE_FORM_LIMITS.titleMax),
    intro: z.string().trim().max(REVALLE_FORM_LIMITS.introMax).default(''),
    termText: z.string().trim().max(REVALLE_FORM_LIMITS.termTextMax).nullish(),
    questions: z.array(ZRevalleFormQuestion).max(REVALLE_FORM_LIMITS.questionsMax).default([]),
    audience: ZRevalleFormAudience,
    closesAt: z.coerce.date().nullish(),
    /** v.60: o código no e-mail pessoal. Sem o campo: padrão do tipo na criação, o que estava na edição. */
    emailCode: z.boolean().optional(),
  })
  .superRefine((form, ctx) => {
    if (form.kind !== 'FORM' && !form.termText?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['termText'], message: 'Escreva o texto do termo.' });
    }

    if (form.kind === 'FORM' && form.questions.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'Adicione pelo menos uma pergunta.' });
    }

    const ids = form.questions.map((question) => question.id);

    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'Perguntas com o mesmo identificador.' });
    }

    if (form.audience.mode === 'FILTER' && form.audience.units.length === 0 && form.audience.sectors.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['audience'], message: 'Escolha pelo menos uma unidade ou um setor.' });
    }
  });

export type RevalleFormDefinition = z.infer<typeof ZRevalleFormDefinition>;

export type RevalleFormAnswerValue = string | string[] | number;

export type RevalleFormAnswers = Record<string, RevalleFormAnswerValue>;

/** Mensagem única da página pública para CPF inexistente, data errada, inativo e fora do público. */
export const REVALLE_FORM_IDENTITY_ERROR = 'Não foi possível confirmar seus dados para este formulário.';

export const REVALLE_FORM_KIND_LABELS: Record<RevalleFormKind, string> = {
  FORM: 'Formulário',
  TERM_ACCEPT: 'Termo "li e concordo"',
  TERM_SIGN: 'Termo com assinatura do RevSign',
};

export const REVALLE_FORM_QUESTION_TYPE_LABELS: Record<RevalleFormQuestionType, string> = {
  SHORT_TEXT: 'Texto curto',
  LONG_TEXT: 'Texto longo',
  SINGLE: 'Escolha única',
  MULTI: 'Múltipla escolha',
  SCORE: 'Nota de 0 a 10',
  DATE: 'Data',
};
