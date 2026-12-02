import { updateRecipient } from '@documenso/lib/server-only/admin/update-recipient';
import { assertAndRecordRecipientEmailChange } from '@documenso/lib/server-only/revalle/content/recipient-email'; // REVALLE: v.33

import { adminProcedure } from '../trpc';
import { ZUpdateRecipientRequestSchema, ZUpdateRecipientResponseSchema } from './update-recipient.types';

export const updateRecipientRoute = adminProcedure
  .input(ZUpdateRecipientRequestSchema)
  .output(ZUpdateRecipientResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { id, name, email, role } = input;

    ctx.logger.info({
      input: {
        id,
      },
    });

    // REVALLE: (v.33) trocar o e-mail dá o documento a quem recebe o link: fica registrado, e nunca para outro admin.
    await assertAndRecordRecipientEmailChange({
      recipientId: id,
      nextEmail: email,
      actorId: ctx.user.id,
      requestMetadata: ctx.metadata.requestMetadata,
    });

    await updateRecipient({ id, name, email, role });
  });
