import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { getEnvelopeWhereInput } from '@documenso/lib/server-only/envelope/get-envelope-by-id';
import { recordPermissionAccess } from '@documenso/lib/server-only/revalle/content/team-access'; // REVALLE: v.33
import { prisma } from '@documenso/prisma';
import { FieldType } from '@prisma/client';

import { authenticatedProcedure } from '../../trpc';
import {
  ZGetEnvelopeFieldSignaturesRequestSchema,
  ZGetEnvelopeFieldSignaturesResponseSchema,
} from './get-envelope-field-signatures.types';

export const getEnvelopeFieldSignaturesRoute = authenticatedProcedure
  .input(ZGetEnvelopeFieldSignaturesRequestSchema)
  .output(ZGetEnvelopeFieldSignaturesResponseSchema)
  .query(async ({ input, ctx }) => {
    const { teamId, user } = ctx;
    const { envelopeId } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    // Validate the user has access to the envelope.
    const { envelopeWhereInput } = await getEnvelopeWhereInput({
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      type: null,
      userId: user.id,
      teamId,
      revalleReadOnly: true, // REVALLE: v.33
    });

    const envelope = await prisma.envelope.findFirst({
      where: envelopeWhereInput,
      include: {
        fields: {
          where: {
            inserted: true,
            type: FieldType.SIGNATURE,
          },
          include: {
            signature: true,
          },
        },
      },
    });

    if (!envelope) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'Envelope not found',
      });
    }

    // REVALLE: (v.33) as assinaturas são conteúdo: quem só tem a permissão fica registrado antes.
    await recordPermissionAccess({
      userId: user.id,
      envelopeId: envelope.id,
      teamId: envelope.teamId,
      kind: 'VIEW',
      requestMetadata: ctx.metadata.requestMetadata,
    });

    const signatures = envelope.fields.map((field) => ({
      fieldId: field.id,
      signatureImageAsBase64: field.signature?.signatureImageAsBase64 ?? null,
      typedSignature: field.signature?.typedSignature ?? null,
    }));

    return signatures;
  });
