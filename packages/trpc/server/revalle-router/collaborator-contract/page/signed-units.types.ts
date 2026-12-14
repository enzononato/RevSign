import { z } from 'zod';

import { ZContractIdSchema } from './shared.types';

// REVALLE (v.45): as unidades com contratos assinados, para o diálogo "Baixar contratos assinados".

export const ZGetCollaboratorContractSignedUnitsRequestSchema = z.object({ contractId: ZContractIdSchema });

export const ZGetCollaboratorContractSignedUnitsResponseSchema = z.object({
  /** Documentos concluídos (o PDF selado) do contrato. */
  total: z.number().int(),
  /** Pela unidade do RH de cada pessoa (achada pelo CPF), na ordem da tela; "Sem unidade" no fim. */
  units: z.array(z.object({ unit: z.string(), count: z.number().int() })),
});
