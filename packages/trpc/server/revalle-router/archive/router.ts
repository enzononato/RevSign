import { BULK_FAILURE_REASONS } from '@documenso/lib/revalle/document-deletion';
import {
  archiveDocument,
  isDocumentArchived,
  setDocumentsArchived,
  unarchiveDocument,
} from '@documenso/lib/server-only/revalle/document-deletion/archive';
import { z } from 'zod';

import { authenticatedProcedure, router } from '../../trpc';

const ZDocumentSchema = z.object({ envelopeId: z.string().min(1).max(64) });

const ZArchivedSchema = z.object({ isArchived: z.boolean() });

/** REVALLE (v.69): arquivar e desarquivar, sempre na conta de quem chama. */
export const archiveRouter = router({
  status: authenticatedProcedure
    .input(ZDocumentSchema)
    .output(ZArchivedSchema)
    .query(async ({ input, ctx }) => ({ isArchived: await isDocumentArchived({ ...input, user: ctx.user }) })),

  archive: authenticatedProcedure
    .input(ZDocumentSchema)
    .output(ZArchivedSchema)
    .mutation(async ({ input, ctx }) => {
      await archiveDocument({ ...input, user: ctx.user });

      return { isArchived: true };
    }),

  unarchive: authenticatedProcedure
    .input(ZDocumentSchema)
    .output(ZArchivedSchema)
    .mutation(async ({ input, ctx }) => {
      await unarchiveDocument({ ...input, user: ctx.user });

      return { isArchived: false };
    }),

  /** Lote da lista: faz o que dá e diz, um a um, por que o resto ficou. */
  setMany: authenticatedProcedure
    .input(z.object({ envelopeIds: z.array(z.string().min(1).max(64)).min(1).max(100), isArchived: z.boolean() }))
    .output(
      z.object({
        changedCount: z.number(),
        failures: z.array(z.object({ envelopeId: z.string(), reason: z.enum(BULK_FAILURE_REASONS) })),
      }),
    )
    .mutation(async ({ input, ctx }) => await setDocumentsArchived({ ...input, user: ctx.user })),
});
