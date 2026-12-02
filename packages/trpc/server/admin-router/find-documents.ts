import { adminFindDocuments } from '@documenso/lib/server-only/admin/admin-find-documents';
import { mapEnvelopesToDocumentMany } from '@documenso/lib/utils/document';

import { adminProcedure } from '../trpc';
import { ZFindDocumentsRequestSchema, ZFindDocumentsResponseSchema } from './find-documents.types';

export const findDocumentsRoute = adminProcedure
  .input(ZFindDocumentsRequestSchema)
  .output(ZFindDocumentsResponseSchema)
  .query(async ({ input }) => {
    const { query, page, perPage } = input;

    const result = await adminFindDocuments({ query, page, perPage });

    return {
      ...result,
      // REVALLE: (v.33) sem o token de quem assina (com ele o admin montaria o link) nem os valores de formulário do PDF.
      data: result.data.map(mapEnvelopesToDocumentMany).map((document) => ({
        ...document,
        formValues: null,
        recipients: document.recipients.map((recipient) => ({ ...recipient, token: '' })),
      })),
    };
  });
