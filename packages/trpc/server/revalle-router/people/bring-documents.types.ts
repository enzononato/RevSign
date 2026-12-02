import { BRING_STAY_REASONS } from '@documenso/lib/server-only/revalle/units/bring-documents-plan';
import { z } from 'zod';

/** REVALLE (v.32): `revalle.people.bringDocuments.{preview,run}`. Só o admin. */
const ZBringStayReasonSchema = z.enum(BRING_STAY_REASONS);

export const ZBringDocumentsPreviewResponseSchema = z.object({
  moveCount: z.number(),
  movePeopleCount: z.number(),
  invoiceUnitChangeCount: z.number(),
  invoiceUnitChangeGroups: z.array(
    z.object({ fromUnitName: z.string().nullable(), toUnitName: z.string(), count: z.number() }),
  ),
  invoiceUnitChanges: z.array(
    z.object({
      envelopeId: z.string(),
      title: z.string(),
      ownerName: z.string(),
      fromUnitName: z.string().nullable(),
      toUnitName: z.string(),
    }),
  ),
  leaveFolderCount: z.number(),
  maybeHumanMoved: z.array(z.object({ envelopeId: z.string(), title: z.string(), ownerName: z.string() })),
  repairPendingCount: z.number(),
  stayByReason: z.record(ZBringStayReasonSchema, z.number()),
  peopleWithoutTeamCount: z.number(),
  peopleWithoutTeam: z.array(
    z.object({
      userId: z.number(),
      name: z.string().nullable(),
      email: z.string(),
      reason: ZBringStayReasonSchema,
      count: z.number(),
    }),
  ),
});

export const ZBringDocumentsRunRequestSchema = z.object({
  /** Quantas notas mudam de unidade na prévia que o admin confirmou. */
  confirmedInvoiceUnitChanges: z.number().int().min(0),
});

export const ZBringDocumentsRunResponseSchema = z.object({
  busy: z.boolean(),
  moved: z.number(),
  failed: z.number(),
});

export type TBringDocumentsPreviewResponse = z.infer<typeof ZBringDocumentsPreviewResponseSchema>;
