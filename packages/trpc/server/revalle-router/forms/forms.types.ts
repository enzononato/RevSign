import { REVALLE_FORM_KINDS, ZRevalleFormDefinition } from '@documenso/lib/revalle/forms/types';
import { z } from 'zod';

// REVALLE (v.57): entradas das rotas `revalle.forms.*`. As saídas são os tipos das funções do servidor (sem `.output`,
// como as outras rotas que devolvem tipos ricos).

const ZFormId = z.string().min(1).max(64);

export const ZFormIdRequestSchema = z.object({ formId: ZFormId });

export const ZSaveFormRequestSchema = z.object({
  id: ZFormId.nullish(),
  definition: ZRevalleFormDefinition,
});

export const ZSetFormClosedRequestSchema = z.object({ formId: ZFormId, closed: z.boolean() });

export const ZFormFiltersSchema = z.object({
  unit: z.string().max(150).nullish(),
  sector: z.string().max(150).nullish(),
  position: z.string().max(150).nullish(),
  search: z.string().max(150).nullish(),
});

export const ZFormResultsRequestSchema = z.object({ formId: ZFormId, filters: ZFormFiltersSchema.optional() });

export const ZSetFormCreatorRequestSchema = z.object({ userId: z.number().int().positive(), isCreator: z.boolean() });

const ZCode = z.string().min(1).max(64);

export const ZPublicFormRequestSchema = z.object({ code: ZCode });

export const ZPublicVerifyRequestSchema = z.object({
  code: ZCode,
  cpf: z.string().max(32),
  birthDate: z.string().max(32),
});

export const ZPublicSubmitRequestSchema = z.object({
  code: ZCode,
  pass: z.string().min(1).max(1000),
  answers: z.record(z.string().max(40), z.unknown()).nullish(),
  accepted: z.boolean().optional(),
  email: z.string().max(254).nullish(),
});

export const ZFormKindSchema = z.enum(REVALLE_FORM_KINDS);
