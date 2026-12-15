import { ZSignatureRectSchema } from '@documenso/lib/revalle/collaborator-contract-rect';
import { z } from 'zod';

// REVALLE (v.22): partes comuns das rotas da página "Contratos para colaboradores".

export { ZSignatureRectSchema };

export const ZContractIdSchema = z.string().min(1).max(64);

export const ZContractStatusSchema = z.enum([
  'DRAFT',
  'AWAITING_REPRESENTATIVE',
  'SENDING',
  'PAUSED',
  'COMPLETED',
  'REJECTED_BY_REPRESENTATIVE',
  'ENDED',
]);

// v.46: `ENDED` = "Encerrado" (contrato e documento). v.47: `EMAIL_NOT_SENT` = "E-mail não saiu".
export const ZCollaboratorDocStatusSchema = z.enum([
  'QUEUED',
  'FAILED',
  'SENT',
  'EMAIL_NOT_SENT',
  'OPENED',
  'SIGNED',
  'REJECTED',
  'ENDED',
]);

export const ZOkResponseSchema = z.object({ ok: z.literal(true) });

/** v.37: os campos do contrato em Word (como estão no Word e o nome comparável). */
export const ZWordPlaceholderSchema = z.object({ key: z.string(), label: z.string(), optional: z.boolean() });

/** v.37: valores dos campos de uma pessoa (pelo nome comparável). */
export const ZWordFieldsSchema = z
  .record(z.string().max(60), z.string().max(300))
  .refine((fields) => Object.keys(fields).length <= 40, { message: 'Campos demais.' });
