import { BULK_FAILURE_REASONS } from '@documenso/lib/revalle/document-deletion'; // REVALLE: v.69
import { z } from 'zod';

// READ ME: IF YOU UNCOMMENT THIS THEN UNSKIP THE TEST IN api-access-envelope-bulk.spec.ts
// Keeping this as a private API for a little while until we're sure it's stable and the request/response schemas are finalized.
// export const bulkDeleteEnvelopesMeta: TrpcRouteMeta = {
//   openapi: {
//     method: 'POST',
//     path: '/envelope/bulk/delete',
//     summary: 'Bulk delete envelopes',
//     description: 'Delete multiple envelopes.',
//     tags: ['Envelopes'],
//   },
// };

export const ZBulkDeleteEnvelopesRequestSchema = z.object({
  envelopeIds: z
    .array(z.string())
    .min(1)
    .max(100)
    .describe('The IDs of the envelopes to delete. The maximum number of envelopes you can delete at once is 100.'),
});

export const ZBulkDeleteEnvelopesResponseSchema = z.object({
  deletedCount: z.number(),
  failedIds: z.array(z.string()),
  // REVALLE: (v.69) por que cada um ficou (assinado, sem permissão…).
  failures: z.array(z.object({ envelopeId: z.string(), reason: z.enum(BULK_FAILURE_REASONS) })),
});

export type TBulkDeleteEnvelopesRequest = z.infer<typeof ZBulkDeleteEnvelopesRequestSchema>;
export type TBulkDeleteEnvelopesResponse = z.infer<typeof ZBulkDeleteEnvelopesResponseSchema>;
