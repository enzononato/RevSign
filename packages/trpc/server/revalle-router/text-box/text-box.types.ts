import { z } from 'zod';

/** A caixa de texto (v.50): página a partir de 1, posição e tamanho em % da página (como os campos). */
export const ZTextBoxRectSchema = z.object({
  page: z.number().int().min(1).max(10_000),
  positionX: z.number().finite(),
  positionY: z.number().finite(),
  width: z.number().finite(),
  height: z.number().finite(),
});

// O id nasce no editor (a tela não espera a gravação): letras, números, `_` e `-`.
const ZTextBoxIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

// O limite de 96 letras é conferido no servidor depois de limpar o texto (mensagem em português); aqui só um teto.
const ZTextBoxTextSchema = z.string().max(2000);

export const ZTextBoxSchema = ZTextBoxRectSchema.extend({
  id: z.string(),
  envelopeItemId: z.string(),
  text: z.string(),
});

export const ZFindTextBoxesRequestSchema = z.object({ envelopeId: z.string().min(1) });

export const ZFindTextBoxesResponseSchema = z.object({ boxes: z.array(ZTextBoxSchema) });

const ZTextBoxItemRequestSchema = z.object({
  envelopeId: z.string().min(1),
  envelopeItemId: z.string().min(1),
  id: ZTextBoxIdSchema,
});

export const ZCreateTextBoxRequestSchema = ZTextBoxItemRequestSchema.extend({
  rect: ZTextBoxRectSchema,
  text: ZTextBoxTextSchema.optional(),
});

export const ZUpdateTextBoxRequestSchema = ZTextBoxItemRequestSchema.extend({
  rect: ZTextBoxRectSchema.optional(),
  text: ZTextBoxTextSchema.optional(),
});

export const ZTextBoxResponseSchema = ZTextBoxSchema;

export const ZDeleteTextBoxRequestSchema = ZTextBoxItemRequestSchema;

export const ZDeleteTextBoxResponseSchema = z.object({ ok: z.literal(true) });

export type TTextBox = z.infer<typeof ZTextBoxSchema>;
export type TTextBoxRect = z.infer<typeof ZTextBoxRectSchema>;
