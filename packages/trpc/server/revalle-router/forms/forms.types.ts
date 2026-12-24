import { REVALLE_FORM_KINDS, ZRevalleFormDefinition } from '@documenso/lib/revalle/forms/types';
import { z } from 'zod';

// REVALLE (v.57): entradas das rotas `revalle.forms.*`. As saídas são os tipos das funções do servidor (sem `.output`,
// como as outras rotas que devolvem tipos ricos).

const ZFormId = z.string().min(1).max(64);

export const ZFormIdRequestSchema = z.object({ formId: ZFormId });

// REVALLE (v.63): "Times que acompanham" (a lista inteira dos times padrão; vazia = só o dono e os admins).
const ZStandardTeamIds = z.array(z.string().min(1).max(64)).max(100);

export const ZSaveFormRequestSchema = z.object({
  id: ZFormId.nullish(),
  definition: ZRevalleFormDefinition,
  /** v.63: sem o campo, os times ficam como estão. */
  trackingTeamIds: ZStandardTeamIds.nullish(),
});

export const ZSetFormTrackingTeamsRequestSchema = z.object({ formId: ZFormId, standardTeamIds: ZStandardTeamIds });

export const ZSetFormClosedRequestSchema = z.object({ formId: ZFormId, closed: z.boolean() });

export const ZFormFiltersSchema = z.object({
  unit: z.string().max(150).nullish(),
  sector: z.string().max(150).nullish(),
  position: z.string().max(150).nullish(),
  search: z.string().max(150).nullish(),
});

export const ZFormResultsRequestSchema = z.object({ formId: ZFormId, filters: ZFormFiltersSchema.optional() });

// v.63: "Reenviar o link" (a pessoa vem pela referência do "Quem falta", nunca pelo CPF) e "Avisar quem falta".
export const ZFormLinkSendRequestSchema = z.object({ formId: ZFormId, ref: z.string().min(1).max(64) });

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
  /** v.58: o SHA-256 do texto mostrado (public.get → version). */
  version: z.string().max(128).nullish(),
  /** Até a v.57 a página mandava um e-mail digitado; hoje é ignorado (o destinatário sai do RH). */
  email: z.string().max(254).nullish(),
});

/** v.60: pedir o código ("é meu": o e-mail do Sólides; "não é meu": o digitado). */
export const ZPublicSendCodeRequestSchema = z.object({
  code: ZCode,
  pass: z.string().min(1).max(1000),
  choice: z.discriminatedUnion('target', [
    z.object({ target: z.literal('SOLIDES') }),
    z.object({ target: z.literal('OTHER'), email: z.string().max(254) }),
  ]),
});

export const ZPublicConfirmCodeRequestSchema = z.object({
  code: ZCode,
  pass: z.string().min(1).max(1000),
  otp: z.string().max(32),
});

export const ZFormKindSchema = z.enum(REVALLE_FORM_KINDS);
