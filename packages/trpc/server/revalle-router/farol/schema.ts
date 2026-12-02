import { FAROL_MONTH_PATTERN } from '@documenso/lib/revalle/farol/month';
import { ZFarolDataSchema } from '@documenso/lib/revalle/farol/types';
import { z } from 'zod';

// REVALLE (v.30): farol mensal (Admin → Farol mensal).

const ZMonth = z.string().regex(FAROL_MONTH_PATTERN);
/** "all" ou o id da organização da unidade. */
const ZUnitKey = z.string().min(1).max(64);

const ZSnapshotInfo = z.object({ generatedAt: z.date(), source: z.enum(['JOB', 'ADMIN']) });

export const ZFarolGetRequestSchema = z.object({ month: ZMonth, unitKey: ZUnitKey });

export const ZFarolGetResponseSchema = z.object({
  month: z.string(),
  state: z.enum(['closed', 'partial']),
  unitKey: z.string(),
  data: ZFarolDataSchema,
  previous: ZFarolDataSchema.nullable(),
  snapshot: ZSnapshotInfo.nullable(),
  units: z.array(z.object({ key: z.string(), name: z.string() })),
});

export const ZFarolRecalculateRequestSchema = ZFarolGetRequestSchema;

export const ZFarolRecalculateResponseSchema = ZSnapshotInfo;
