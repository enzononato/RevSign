import { prisma, sql } from '@documenso/prisma';
import type { DB } from '@documenso/prisma/generated/types';
import { DocumentStatus, EnvelopeType, type Prisma, RecipientRole, SigningStatus } from '@prisma/client';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  type BulkFailureReason,
  bulkFailureReasonOf,
  DOCUMENT_DRAFT_ARCHIVE_CODE,
  DOCUMENT_DRAFT_ARCHIVE_MESSAGE,
  DOCUMENT_WAITING_FOR_YOU_CODE,
  DOCUMENT_WAITING_FOR_YOU_MESSAGE,
  isDocumentWaitingFor,
} from '../../../revalle/document-deletion';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { getEnvelopeWhereInput } from '../../envelope/get-envelope-by-id';

/**
 * REVALLE (v.69): arquivar é só da pessoa: some da lista e das contagens dela, aparece no filtro "Arquivados" e volta com
 * "Desarquivar". Não toca no documento: os outros, a verificação, as notas fiscais, o Admin e a API seguem iguais. O que ainda
 * espera a assinatura da pessoa nunca fica escondido dela, nem com a linha gravada antes.
 */

type ArchiveUser = { id: number; email: string };

const waitingForPersonWhere = (user: ArchiveUser): Prisma.EnvelopeWhereInput => ({
  status: DocumentStatus.PENDING,
  recipients: {
    some: {
      email: insensitiveEquals(user.email),
      role: { not: RecipientRole.CC },
      signingStatus: SigningStatus.NOT_SIGNED,
    },
  },
});

/** Filtro Prisma: o que a pessoa arquivou (`true`) ou o resto (`false`). */
export const archivedByPersonWhere = (user: ArchiveUser, isArchived: boolean): Prisma.EnvelopeWhereInput =>
  isArchived
    ? { revalleArchivedBy: { some: { userId: user.id } }, NOT: waitingForPersonWhere(user) }
    : { OR: [{ revalleArchivedBy: { none: { userId: user.id } } }, waitingForPersonWhere(user)] };

/** O mesmo em Kysely, para a lista e as contagens de Documentos. */
export const archivedByPersonKyselyWhere = (
  eb: ExpressionBuilder<DB, 'Envelope'>,
  user: ArchiveUser,
  isArchived: boolean,
): Expression<SqlBool> => {
  const archived = eb.exists(
    eb
      .selectFrom('RevalleArchivedDocument')
      .whereRef('RevalleArchivedDocument.envelopeId', '=', 'Envelope.id')
      .where('RevalleArchivedDocument.userId', '=', user.id)
      .select(sql.lit(1).as('one')),
  );

  const waiting = eb.and([
    eb('Envelope.status', '=', sql.lit(DocumentStatus.PENDING)),
    eb.exists(
      eb
        .selectFrom('Recipient')
        .whereRef('Recipient.envelopeId', '=', 'Envelope.id')
        .where((reb) => reb(reb.fn('lower', ['Recipient.email']), '=', user.email.toLowerCase()))
        .where('Recipient.role', '!=', sql.lit(RecipientRole.CC))
        .where('Recipient.signingStatus', '=', sql.lit(SigningStatus.NOT_SIGNED))
        .select(sql.lit(1).as('one')),
    ),
  ]);

  return isArchived ? eb.and([archived, eb.not(waiting)]) : eb.or([eb.not(archived), waiting]);
};

/** O documento, se a pessoa o alcança: dona, destinatária (inclusive cópia) ou pelo time dele. */
const loadReachableDocument = async (envelopeId: string, user: ArchiveUser) => {
  const envelope = await prisma.envelope.findFirst({
    where: { id: envelopeId, type: EnvelopeType.DOCUMENT, deletedAt: null },
    select: {
      id: true,
      status: true,
      userId: true,
      teamId: true,
      recipients: { select: { email: true, role: true, signingStatus: true } },
    },
  });

  const isInvolved =
    envelope &&
    (envelope.userId === user.id ||
      (envelope.status !== DocumentStatus.DRAFT &&
        envelope.recipients.some((recipient) => recipient.email.toLowerCase() === user.email.toLowerCase())));

  const isVisible =
    envelope &&
    (isInvolved ||
      (await getEnvelopeWhereInput({
        id: { type: 'envelopeId', id: envelope.id },
        userId: user.id,
        teamId: envelope.teamId,
        type: EnvelopeType.DOCUMENT,
        revalleReadOnly: true, // Só a lista da própria pessoa muda, e nada do documento é devolvido.
      })
        .then(async ({ envelopeWhereInput }) => prisma.envelope.count({ where: envelopeWhereInput }))
        .catch(() => 0)) > 0);

  if (!envelope || !isVisible) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Document not found' });
  }

  return envelope;
};

const refusal = (code: string, message: string) =>
  new AppError(code, { message, userMessage: message, statusCode: 409 });

export const archiveDocument = async ({ envelopeId, user }: { envelopeId: string; user: ArchiveUser }) => {
  const envelope = await loadReachableDocument(envelopeId, user);

  if (envelope.status === DocumentStatus.DRAFT) {
    throw refusal(DOCUMENT_DRAFT_ARCHIVE_CODE, DOCUMENT_DRAFT_ARCHIVE_MESSAGE);
  }

  if (isDocumentWaitingFor(envelope, user.email)) {
    throw refusal(DOCUMENT_WAITING_FOR_YOU_CODE, DOCUMENT_WAITING_FOR_YOU_MESSAGE);
  }

  await prisma.revalleArchivedDocument.createMany({
    data: [{ userId: user.id, envelopeId: envelope.id }],
    skipDuplicates: true,
  });
};

/** Tira só a linha da própria pessoa. O "Esconder" antigo (`documentDeletedAt`) sai junto, se o documento não foi excluído. */
export const unarchiveDocument = async ({ envelopeId, user }: { envelopeId: string; user: ArchiveUser }) => {
  await prisma.$transaction([
    prisma.revalleArchivedDocument.deleteMany({ where: { userId: user.id, envelopeId } }),
    prisma.recipient.updateMany({
      where: {
        envelopeId,
        email: insensitiveEquals(user.email),
        documentDeletedAt: { not: null },
        envelope: { deletedAt: null },
      },
      data: { documentDeletedAt: null },
    }),
  ]);
};

export const setDocumentsArchived = async ({
  envelopeIds,
  isArchived,
  user,
}: {
  envelopeIds: string[];
  isArchived: boolean;
  user: ArchiveUser;
}): Promise<{ changedCount: number; failures: { envelopeId: string; reason: BulkFailureReason }[] }> => {
  const failures: { envelopeId: string; reason: BulkFailureReason }[] = [];
  const ids = [...new Set(envelopeIds)];

  for (const envelopeId of ids) {
    try {
      await (isArchived ? archiveDocument : unarchiveDocument)({ envelopeId, user });
    } catch (error) {
      if (!(error instanceof AppError)) {
        throw error;
      }

      failures.push({ envelopeId, reason: bulkFailureReasonOf(error.code) });
    }
  }

  return { changedCount: ids.length - failures.length, failures };
};

export const isDocumentArchived = async ({ envelopeId, user }: { envelopeId: string; user: ArchiveUser }) =>
  (await prisma.envelope.count({ where: { id: envelopeId, ...archivedByPersonWhere(user, true) } })) > 0;
