import { uploadWordModel } from '@documenso/lib/server-only/revalle/collaborator-contract/word-model';

import { collaboratorContractPageProcedure } from './page-procedure';
import { ZUploadWordModelRequestSchema, ZUploadWordModelResponseSchema } from './upload-word-model.types';

/** v.37: "Contrato em Word": guarda o arquivo, lê os campos e devolve o PDF do modelo. */
export const uploadWordModelRoute = collaboratorContractPageProcedure
  .input(ZUploadWordModelRequestSchema)
  .output(ZUploadWordModelResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { fileName, docxBase64 } = input;

    const result = await uploadWordModel({
      userId: ctx.user.id,
      fileName,
      docx: new Uint8Array(Buffer.from(docxBase64, 'base64')),
    });

    // Só o tamanho dos campos: o texto do Word pode ter dado pessoal.
    ctx.logger.info({ input: { placeholders: result.placeholders.length } });

    return {
      wordModelId: result.wordModelId,
      documentDataId: result.documentDataId,
      fileName: result.fileName,
      placeholders: result.placeholders,
      pdfBase64: Buffer.from(result.pdf).toString('base64'),
    };
  });
