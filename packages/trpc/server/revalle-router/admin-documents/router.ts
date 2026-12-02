import { adminDocumentFiltersError } from '@documenso/lib/revalle/admin-documents/filters';
import {
  findAdminDocuments,
  getAdminDocumentFilterOptions,
} from '@documenso/lib/server-only/revalle/admin-documents/find';
import { TRPCError } from '@trpc/server';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZAdminDocumentsFindRequestSchema,
  ZAdminDocumentsFindResponseSchema,
  ZAdminDocumentsOptionsResponseSchema,
} from './schema';

/**
 * REVALLE (v.33): Admin → Documentos. Todo admin do sistema: sem sessão 401, logado sem ADMIN 403. Só leitura, sem
 * conteúdo, sem token; a busca e os nomes não vão para os logs.
 */
export const adminDocumentsRouter = router({
  find: financeAdminProcedure
    .input(ZAdminDocumentsFindRequestSchema)
    .output(ZAdminDocumentsFindResponseSchema)
    .query(async ({ input }) => {
      const { page, perPage, ...filters } = input;
      const error = adminDocumentFiltersError(filters);

      if (error) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: error });
      }

      return await findAdminDocuments({ filters, page, perPage });
    }),

  options: financeAdminProcedure
    .output(ZAdminDocumentsOptionsResponseSchema)
    .query(async () => await getAdminDocumentFilterOptions()),
});
