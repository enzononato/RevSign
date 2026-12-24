import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { launchInvoiceNotes } from '@documenso/lib/server-only/revalle/finance/launch';

import { financeProcedure } from './finance-procedure';
import { ZLaunchFinanceInvoiceRequestSchema, ZLaunchFinanceInvoiceResponseSchema } from './launch.types';

const decodeProof = (base64: string) => {
  const bytes = Buffer.from(base64, 'base64');

  if (bytes.length === 0) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'A imagem da prova veio vazia.' });
  }

  return new Uint8Array(bytes);
};

/**
 * v.61, "Marcar como lançada" (uma nota ou o lote): só o Financeiro, e só nas notas das suas unidades (a revenda da nota;
 * uma de fora derruba o lote com 404). A Contabilidade só lê.
 */
export const launchFinanceInvoiceRoute = financeProcedure
  .input(ZLaunchFinanceInvoiceRequestSchema)
  .output(ZLaunchFinanceInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    return await launchInvoiceNotes({
      notes: input.notes,
      note: input.note,
      proof: input.proof ? { fileName: input.proof.fileName, bytes: decodeProof(input.proof.base64) } : null,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata,
    });
  });
