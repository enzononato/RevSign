import { previewWordDocument } from '@documenso/lib/server-only/revalle/collaborator-contract/word-model';

import { collaboratorContractPageProcedure } from './page-procedure';
import { ZPreviewWordDocumentRequestSchema, ZPreviewWordDocumentResponseSchema } from './preview-word-document.types';

/** v.37: o exemplo com o texto mais longo de cada campo e a conferência do layout (nada é gravado nem vai para o log). */
export const previewWordDocumentRoute = collaboratorContractPageProcedure
  .input(ZPreviewWordDocumentRequestSchema)
  .output(ZPreviewWordDocumentResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { contractId, values, representativeRect, collaboratorRect } = input;

    const { pdf, problems } = await previewWordDocument({
      userId: ctx.user.id,
      contractId,
      values,
      representativeRect,
      collaboratorRect,
    });

    return { pdfBase64: Buffer.from(pdf).toString('base64'), problems };
  });
