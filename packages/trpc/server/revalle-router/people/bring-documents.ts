import { previewBringDocuments, runBringDocuments } from '@documenso/lib/server-only/revalle/units/bring-documents';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZBringDocumentsPreviewResponseSchema,
  ZBringDocumentsRunRequestSchema,
  ZBringDocumentsRunResponseSchema,
} from './bring-documents.types';

/**
 * REVALLE (v.32): `revalle.people.bringDocuments.{preview,run}`, "Levar os documentos para o time de cada pessoa". Só o
 * admin do sistema: sem sessão 401, logado sem ADMIN 403. A prévia só lê. Nada de nome, e-mail ou título nos logs.
 */
export const bringDocumentsRouter = router({
  preview: financeAdminProcedure
    .output(ZBringDocumentsPreviewResponseSchema)
    .query(async () => await previewBringDocuments()),

  run: financeAdminProcedure
    .input(ZBringDocumentsRunRequestSchema)
    .output(ZBringDocumentsRunResponseSchema)
    .mutation(
      async ({ input, ctx }) =>
        await runBringDocuments({ ...input, actorId: ctx.user.id, requestMetadata: ctx.metadata }),
    ),
});
