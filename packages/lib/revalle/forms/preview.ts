import { parseBirthDateInput } from '../birth-date';
import { isValidCpf, normalizeCpf } from '../cpf';
import {
  REVALLE_FORM_KINDS,
  REVALLE_FORM_QUESTION_TYPES,
  type RevalleFormKind,
  type RevalleFormQuestion,
} from './types';

// REVALLE (v.59): "Pré-visualizar" no construtor e nos resultados. A página /f/pre-visualizar (num iframe, na largura do
// celular ou na largura toda) recebe o formulário ainda não salvo por mensagem da própria janela e mostra a mesma página
// pública, sem falar com o servidor: nada é conferido no RH, nada é gravado, nenhum documento é criado.

/** O tipo da mensagem entre a janela do construtor e o iframe (só da mesma origem). */
export const FORM_PREVIEW_MESSAGE = 'revalle-form-preview';
export const FORM_PREVIEW_READY = 'revalle-form-preview-ready';
export const FORM_PREVIEW_PATH = '/f/pre-visualizar';

export const FORM_PREVIEW_PERSON = {
  name: 'Nome de exemplo',
  position: 'Cargo',
  sector: 'Setor',
  unit: 'Unidade',
} as const;

/** CPF válido fictício (não é de ninguém da base) e uma data qualquer, para o botão "Usar dados de exemplo". */
export const FORM_PREVIEW_SAMPLE_IDENTITY = { cpf: '529.982.247-25', birthDate: '01/01/1990' } as const;

export const FORM_PREVIEW_PROTOCOL = 'F-EXEM-PLO0';

export const FORM_PREVIEW_IDENTITY_HINT =
  'Na pré-visualização, qualquer CPF válido e data no formato dd/mm/aaaa passam. Nada é conferido no RH.';

/** v.60: o e-mail do Sólides de mentira e a ajuda do passo do código. */
// v.63: a máscara nova de `maskFormEmail` para "exemplo.pessoa@gmail.com".
export const FORM_PREVIEW_MASKED_EMAIL = 'exe********oa@gmail.com';

export const FORM_PREVIEW_CODE_HINT = 'Na pré-visualização nenhum e-mail sai: qualquer código de 6 números passa.';

export type FormPreviewData = {
  kind: RevalleFormKind;
  /** v.60: o passo do código no e-mail pessoal. */
  emailCode: boolean;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
};

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

/**
 * O formulário da mensagem, limpo: o rascunho pode estar pela metade (pergunta sem texto, escolha sem opções). Tipos
 * desconhecidos e campos que não são texto saem; o que falta ganha um texto de exemplo.
 */
export const toFormPreviewData = (value: unknown): FormPreviewData | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const raw = value as Record<string, unknown>;
  const kind = REVALLE_FORM_KINDS.find((item) => item === raw.kind);

  if (!kind) {
    return null;
  }

  const questions = (Array.isArray(raw.questions) ? raw.questions : [])
    .slice(0, 100)
    .flatMap((item, index): RevalleFormQuestion[] => {
      if (!item || typeof item !== 'object') {
        return [];
      }

      const question = item as Record<string, unknown>;
      const type = REVALLE_FORM_QUESTION_TYPES.find((entry) => entry === question.type);

      if (!type) {
        return [];
      }

      const options = (Array.isArray(question.options) ? question.options : [])
        .map((option) => text(option, 200).trim())
        .filter(Boolean);
      const needsOptions = type === 'SINGLE' || type === 'MULTI';

      return [
        {
          id: text(question.id, 40) || `q${index}`,
          label: text(question.label, 500).trim() || 'Pergunta sem texto',
          type,
          required: question.required === true,
          options: needsOptions ? (options.length > 0 ? [...new Set(options)] : ['Opção 1', 'Opção 2']) : undefined,
        },
      ];
    });

  return {
    kind,
    emailCode: raw.emailCode === true,
    title: text(raw.title, 200).trim() || 'Formulário sem título',
    intro: text(raw.intro, 5000),
    termText: kind === 'FORM' ? null : text(raw.termText, 50_000) || null,
    questions: kind === 'TERM_SIGN' ? [] : questions,
  };
};

/** Na pré-visualização, a conferência só vê o formato (CPF válido, data dd/mm/aaaa); null quando passa. */
export const formPreviewIdentityError = (cpf: string, birthDate: string): string | null =>
  isValidCpf(normalizeCpf(cpf)) && parseBirthDateInput(birthDate) ? null : FORM_PREVIEW_IDENTITY_HINT;
