import { z } from 'zod';

import { ZWordPlaceholderSchema } from './shared.types';

// O Word vai em base64 (até 5 MB de arquivo); decodificado e conferido no servidor.
export const ZUploadWordModelRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  docxBase64: z.string().min(1).max(7_000_000),
});

export const ZUploadWordModelResponseSchema = z.object({
  wordModelId: z.string(),
  /** O PDF do modelo (o Word sem preencher): o PDF do rascunho. */
  documentDataId: z.string(),
  fileName: z.string(),
  placeholders: z.array(ZWordPlaceholderSchema),
  /** O mesmo PDF, para a prévia já aparecer sem outra ida ao servidor. */
  pdfBase64: z.string(),
});
