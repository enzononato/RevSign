import { z } from 'zod';

import { ZContractIdSchema } from './shared.types';

// REVALLE (v.46): "Encerrar contrato". O motivo é conferido de novo no servidor (3 a 300 caracteres, sem os espaços das
// pontas); aqui só o teto, para a mensagem em português vir da camada de baixo.
export const ZEndCollaboratorContractRequestSchema = z.object({
  contractId: ZContractIdSchema,
  reason: z.string().max(1000),
  /** "Avisar que um termo novo, atualizado, vai ser enviado" (a página de assinatura de quem não assinou). */
  newTermNotice: z.boolean(),
});

export const ZEndCollaboratorContractResponseSchema = z.object({
  /** Linhas que viraram "Encerrado". */
  endedCount: z.number(),
  /** Documentos cancelados agora (rascunhos da fila e enviados sem resposta). */
  cancelledCount: z.number(),
});
