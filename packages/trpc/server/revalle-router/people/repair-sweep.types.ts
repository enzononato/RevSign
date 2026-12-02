import { z } from 'zod';

/** REVALLE (v.30): `revalle.people.repairSweep.{preview,run}`, "Reparar a mudança de 01/12". Só o admin. */
const ZOwnerSchema = z.object({
  userId: z.number(),
  name: z.string().nullable(),
  email: z.string(),
  count: z.number(),
});

export const ZRepairSweepPreviewResponseSchema = z.object({
  revertCount: z.number(),
  ownerCount: z.number(),
  byTeam: z.array(z.object({ teamId: z.number(), unitName: z.string(), teamName: z.string(), count: z.number() })),
  owners: z.array(ZOwnerSchema),
  /** Dos que voltam, os que ficam no espaço pessoal depois do Organizar (o dono não tem time na unidade principal). */
  staysPersonalCount: z.number(),
  staysPersonalOwnerCount: z.number(),
  staysPersonalOwners: z.array(ZOwnerSchema),
  skipped: z.object({
    humanMoved: z.number(),
    reverted: z.number(),
    movedSince: z.number(),
    notSweep: z.number(),
    system: z.number(),
    conflict: z.number(),
    noPersonalTeam: z.number(),
  }),
});

export const ZRepairSweepRunResponseSchema = z.object({
  busy: z.boolean(),
  reverted: z.number(),
  failed: z.number(),
});

export type TRepairSweepPreviewResponse = z.infer<typeof ZRepairSweepPreviewResponseSchema>;
