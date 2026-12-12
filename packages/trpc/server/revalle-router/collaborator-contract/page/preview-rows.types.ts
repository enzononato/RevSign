import type { RowIssue } from '@documenso/lib/revalle/collaborator-rows';
import { z } from 'zod';

import { ZWordFieldsSchema } from './shared.types';

export const ZPreviewRowsRequestSchema = z
  .object({
    text: z.string().max(5_000_000).optional(),
    rows: z
      .array(z.array(z.string().max(500)).max(50))
      .max(10000)
      .optional(),
    /** v.37: rascunho com Word: os dados das planilhas, por CPF, só com as colunas dos campos. */
    wordModelId: z.string().min(1).max(64).optional(),
    wordData: z
      .array(z.object({ cpf: z.string().max(20), fields: ZWordFieldsSchema }))
      .max(20000)
      .optional(),
  })
  .refine((value) => value.text !== undefined || value.rows !== undefined, {
    message: 'Informe a lista.',
  });

// v.37: com Word, também "Sem dados na planilha de dados" e "Falta <campo>"; v.42: "Revenda do RH sem dados da empresa".
const ZRowIssueSchema = z.custom<RowIssue>((value) => typeof value === 'string');

export const ZPreviewResultSchema = z.object({
  rows: z.array(
    z.object({
      line: z.number(),
      name: z.string(),
      email: z.string(),
      cpf: z.string(),
      hrName: z.string().nullable(),
      issues: z.array(ZRowIssueSchema),
      fields: ZWordFieldsSchema.optional(),
    }),
  ),
  ready: z.number(),
  withErrors: z.number(),
  duplicates: z.number(),
});

export type TPreviewRowsRequest = z.infer<typeof ZPreviewRowsRequestSchema>;
