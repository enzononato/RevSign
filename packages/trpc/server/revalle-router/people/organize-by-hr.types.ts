import { ORGANIZE_LEFT_REASONS } from '@documenso/lib/server-only/revalle/units/organize-by-hr-plan';
import { z } from 'zod';

/** REVALLE (v.27, Task 4): "Organizar pelo RH" (página Pessoas). Prévia: só consulta. */
const ZOrganizeLeftReasonSchema = z.enum(ORGANIZE_LEFT_REASONS);

export const ZOrganizeByHrPreviewResponseSchema = z.object({
  hrAvailable: z.boolean(),
  placeCount: z.number(),
  primaryCount: z.number(),
  moveCount: z.number(),
  movePeopleCount: z.number(),
  stayCount: z.number(),
  conflictCount: z.number(),
  systemStayCount: z.number(),
  leftPeople: z.array(
    z.object({
      userId: z.number(),
      name: z.string().nullable(),
      email: z.string(),
      reason: ZOrganizeLeftReasonSchema,
      count: z.number(),
    }),
  ),
  leftPeopleCount: z.number(),
  leftByReason: z.object({
    NO_CPF_LINK: z.number(),
    HR_UNIT_NOT_FOUND: z.number(),
    SETOR_TEAM_NOT_FOUND: z.number(),
    HR_UNAVAILABLE: z.number(),
  }),
});

export const ZOrganizeByHrRunResponseSchema = z.object({
  /** Outra chamada já está organizando (trava no banco): esta não fez nada. */
  busy: z.boolean(),
  hrAvailable: z.boolean(),
  placed: z.number(),
  primarySet: z.number(),
  placeFailed: z.number(),
  moved: z.number(),
  failed: z.number(),
  stayed: z.number(),
  left: z.number(),
});

export type TOrganizeByHrPreviewResponse = z.infer<typeof ZOrganizeByHrPreviewResponseSchema>;
export type TOrganizeByHrRunResponse = z.infer<typeof ZOrganizeByHrRunResponseSchema>;
