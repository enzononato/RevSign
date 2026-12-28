import {
  ADMIN_DOCUMENT_SITUATIONS,
  ADMIN_DOCUMENT_TYPES,
  ZAdminDocumentFiltersSchema,
} from '@documenso/lib/revalle/admin-documents/filters';
import { z } from 'zod';

/** REVALLE (v.33): `revalle.adminDocuments.*`, a lista de Admin → Documentos. Só o admin do sistema. */
export const ZAdminDocumentsFindRequestSchema = ZAdminDocumentFiltersSchema.extend({
  page: z.number().int().min(1).max(100_000).default(1),
  perPage: z.number().int().min(5).max(100).default(25),
});

export const ZAdminDocumentsFindResponseSchema = z.object({
  rows: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      date: z.date(),
      type: z.enum(ADMIN_DOCUMENT_TYPES),
      senderName: z.string().nullable(),
      senderEmail: z.string(),
      unitName: z.string().nullable(),
      teamName: z.string(),
      situation: z.enum(ADMIN_DOCUMENT_SITUATIONS).exclude(['TODOS', 'DELETED_SIGNED']),
      signers: z.array(
        z.object({ name: z.string(), email: z.string(), signingStatus: z.enum(['NOT_SIGNED', 'SIGNED', 'REJECTED']) }),
      ),
    }),
  ),
  count: z.number(),
  page: z.number(),
  perPage: z.number(),
  pageCount: z.number(),
});

export const ZAdminDocumentsOptionsResponseSchema = z.object({
  units: z.array(
    // v.60: `url` para o filtro "Revenda" (`?revenda=` aceita o id ou o url da organização).
    z.object({ organisationId: z.string(), name: z.string(), url: z.string(), teams: z.array(z.string()) }),
  ),
});

export type TAdminDocumentsFindResponse = z.infer<typeof ZAdminDocumentsFindResponseSchema>;
