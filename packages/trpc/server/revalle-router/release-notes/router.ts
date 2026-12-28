import {
  dismissReleaseNotesBanner,
  getReleaseNotesStatus,
  markReleaseNotesSeen,
} from '@documenso/lib/server-only/revalle/release-notes/seen';
import { z } from 'zod';

import { authenticatedProcedure, router } from '../../trpc';

const ZReleaseNotesStatusSchema = z.object({
  latestVersion: z.string(),
  latestTitle: z.string(),
  /** O selo "Novo" no item Novidades do menu. */
  isNew: z.boolean(),
  /** O aviso curto no topo da página, depois da atualização. */
  showBanner: z.boolean(),
});

/** REVALLE (v.65): Novidades em destaque: o selo "Novo", o aviso depois da atualização e a marca de vista, por pessoa. */
export const releaseNotesRouter = router({
  status: authenticatedProcedure
    .input(z.void())
    .output(ZReleaseNotesStatusSchema)
    .query(async ({ ctx }) => await getReleaseNotesStatus(ctx.user.id)),

  markSeen: authenticatedProcedure
    .input(z.void())
    .output(ZReleaseNotesStatusSchema)
    .mutation(async ({ ctx }) => await markReleaseNotesSeen(ctx.user.id)),

  dismissBanner: authenticatedProcedure
    .input(z.void())
    .output(ZReleaseNotesStatusSchema)
    .mutation(async ({ ctx }) => await dismissReleaseNotesBanner(ctx.user.id)),
});
