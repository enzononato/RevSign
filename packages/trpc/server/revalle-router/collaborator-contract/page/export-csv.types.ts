import { z } from 'zod';

import { ZContractIdSchema } from './shared.types';

export const ZExportCollaboratorContractCsvRequestSchema = z.object({ contractId: ZContractIdSchema });

export const ZExportCollaboratorContractCsvResponseSchema = z.object({
  /**
   * nome;e-mail;CPF;situação;enviado em;abriu em;assinou em;recusou em;reenvios;motivo da falha, com BOM (Excel em
   * português); CPF mascarado.
   */
  csv: z.string(),
  rowCount: z.number(),
});
