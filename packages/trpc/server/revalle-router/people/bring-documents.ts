import { previewBringDocuments, runBringDocuments } from '@documenso/lib/server-only/revalle/units/bring-documents';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import { ZBringDocumentsPreviewResponseSchema, ZBringDocumentsRunResponseSchema } from './bring-documents.types';

/**
 * REVALLE (v.32): `revalle.people.bringDocuments.{preview,run}`, "Levar os documentos para o time de cada pessoa". Só o
 * admin do sistema: sem sessão 401, logado sem ADMIN 403. A prévia só lê. Nada de nome, e-mail ou título nos logs.
 */
export const bringDocumentsRouter = router({
  preview: financeAdminProcedure
    .output(ZBringDocumentsPreviewResponseSchema)
    .query(async () => await previewBringDocuments()),

  run: financeAdminProcedure
    .output(ZBringDocumentsRunResponseSchema)
    .mutation(async ({ ctx }) => await runBringDocuments({ actorId: ctx.user.id, requestMetadata: ctx.metadata })),
});
