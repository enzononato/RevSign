import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  Prisma,
  RevalleBulkSendStatus,
  RevalleCollaboratorContractStatus,
  SendStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { normalizeCollaboratorEmail } from '../../../revalle/collaborator-contract';
import { DOCUMENT_AUDIT_LOG_TYPE, RECIPIENT_DIFF_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { nanoid } from '../../../universal/id';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { logger } from '../../../utils/logger';
import { resendDocument } from '../../document/resend-document';
import { lockCollaboratorContract } from './build-documents';
import { collaboratorContractEndedError } from './end-contract';
import { assertCanTrackCollaboratorContract } from './tracking-access';

// REVALLE (v.49): "Trocar e-mail" de uma pessoa no contrato para colaboradores (admin ou time que acompanha). O
// destinatário continua o mesmo (o CPF esperado e o histórico são dele); muda o e-mail e o link: o token é trocado, e o
// link mandado ao e-mail antigo para de funcionar. O portão recomeça sozinho com o e-mail novo (`ensureRevalleGate`):
// termo e CPF de novo. O convite sai na hora para o e-mail novo, sem
// "Lembrete" (a pessoa nunca foi avisada nele). Se o servidor de e-mail recusar, a troca fica e a varredura da v.47 tenta
// de novo (as tentativas automáticas recomeçam do zero).

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

const notFound = () =>
  new AppError(AppErrorCode.NOT_FOUND, {
    message: 'Pessoa não encontrada neste contrato.',
    userMessage: 'Pessoa não encontrada neste contrato.',
    statusCode: 404,
  });

export type ChangeCollaboratorEmailResult = {
  /** O convite saiu agora para o e-mail novo. `false`: a troca ficou e o RevSign tenta de novo sozinho. */
  sent: boolean;
};

export const changeCollaboratorEmail = async ({
  userId,
  contractId,
  queueId,
  email: rawEmail,
  requestMetadata,
}: {
  userId: number;
  contractId: string;
  queueId: string;
  email: string;
  requestMetadata: ApiRequestMetadata;
}): Promise<ChangeCollaboratorEmailResult> => {
  await assertCanTrackCollaboratorContract({ userId, contractId });

  const email = normalizeCollaboratorEmail(rawEmail);

  if (!email) {
    throw invalid('E-mail inválido.');
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true },
  });

  const changed = await prisma
    .$transaction(async (tx) => {
      // A mesma trava do "Encerrar contrato": a troca nunca cruza com um encerramento.
      await lockCollaboratorContract(tx, contractId);

      const contract = await tx.revalleCollaboratorContract.findUnique({
        where: { id: contractId },
        select: { status: true },
      });

      if (!contract) {
        throw notFound();
      }

      if (contract.status === RevalleCollaboratorContractStatus.ENDED) {
        throw collaboratorContractEndedError();
      }

      const row = await tx.revalleBulkSendQueue.findFirst({
        where: { id: queueId, contractId },
        select: {
          status: true,
          email: true,
          envelopeId: true,
          recipientId: true,
          envelope: { select: { status: true, userId: true, teamId: true } },
        },
      });

      if (!row) {
        throw notFound();
      }

      // Na fila, a varredura pode estar enviando agora mesmo para o e-mail antigo: troca só depois que o convite saiu.
      if (row.status === RevalleBulkSendStatus.QUEUED) {
        throw invalid('Ainda na fila: troque o e-mail depois que o convite sair.');
      }

      if (row.status !== RevalleBulkSendStatus.SENT) {
        throw invalid('Não dá para trocar o e-mail desta pessoa.');
      }

      const recipient = await tx.recipient.findFirst({
        where: { id: row.recipientId, envelopeId: row.envelopeId },
        select: { id: true, email: true, name: true, role: true, signingStatus: true },
      });

      if (
        !recipient ||
        row.envelope.status !== DocumentStatus.PENDING ||
        recipient.signingStatus !== SigningStatus.NOT_SIGNED
      ) {
        throw invalid('Esta pessoa já respondeu: o e-mail não muda mais.');
      }

      const previousEmail = recipient.email;

      if (normalizeCollaboratorEmail(previousEmail) === email) {
        throw invalid('Este já é o e-mail da pessoa.');
      }

      await tx.revalleBulkSendQueue.update({
        where: { id: queueId },
        data: { email, emailRetries: 0, emailRetriedAt: null, resentAt: new Date() },
      });

      // NOT_SENT: o convite ainda não chegou ao e-mail novo. Assim ele sai sem "Lembrete" e, se não sair, a linha mostra
      // "E-mail não saiu" e a varredura tenta de novo.
      await tx.recipient.update({
        where: { id: recipient.id },
        data: { email, token: nanoid(), sendStatus: SendStatus.NOT_SENT },
      });

      await tx.documentAuditLog.create({
        data: createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
          envelopeId: row.envelopeId,
          data: {
            recipientEmail: email,
            recipientName: recipient.name,
            recipientId: recipient.id,
            recipientRole: recipient.role,
            changes: [{ type: RECIPIENT_DIFF_TYPE.EMAIL, from: previousEmail, to: email }],
          },
          user: { id: user.id, name: user.name, email: user.email },
          requestMetadata: requestMetadata.requestMetadata,
        }),
      });

      return { envelopeId: row.envelopeId, recipientId: recipient.id, owner: row.envelope };
    })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw invalid('Este e-mail já é de outra pessoa neste contrato.', 409);
      }

      throw error;
    });

  try {
    await resendDocument({
      id: { type: 'envelopeId', id: changed.envelopeId },
      userId: changed.owner.userId,
      teamId: changed.owner.teamId,
      recipients: [changed.recipientId],
      requestMetadata,
    });

    return { sent: true };
  } catch (error) {
    logger.warn({
      msg: '[RevSign] contrato para colaboradores: e-mail trocado, mas o convite não saiu agora',
      contractId,
      queueId,
      code: error instanceof AppError ? error.code : error instanceof Error ? error.name : 'UNKNOWN',
    });

    return { sent: false };
  }
};
