import { z } from 'zod';

import { ZContractIdSchema, ZSignatureRectSchema, ZWordFieldsSchema } from './shared.types';

export const ZPreviewWordDocumentRequestSchema = z.object({
  contractId: ZContractIdSchema,
  /** Os valores do exemplo (o mais longo de cada campo), pelo nome comparável. */
  values: ZWordFieldsSchema,
  representativeRect: ZSignatureRectSchema,
  collaboratorRect: ZSignatureRectSchema,
});

export const ZPreviewWordDocumentResponseSchema = z.object({
  pdfBase64: z.string(),
  /** O que mudou em relação ao modelo: `PAGES` (outro número de páginas), `MOVED` (as linhas de assinatura mudaram de lugar) ou texto dentro de um quadro. */
  problems: z.array(z.enum(['PAGES', 'MOVED', 'representative', 'collaborator'])),
});
