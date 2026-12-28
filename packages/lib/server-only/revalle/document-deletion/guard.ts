import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  type Envelope,
  EnvelopeType,
  Prisma,
  type Recipient,
  RecipientRole,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  canManageDocumentDeletion,
  DOCUMENT_CHANGED_CODE,
  DOCUMENT_CHANGED_MESSAGE,
  DOCUMENT_DELETE_FORBIDDEN_CODE,
  DOCUMENT_DELETE_FORBIDDEN_MESSAGE,
  DOCUMENT_SIGNED_CODE,
  DOCUMENT_SIGNED_MESSAGE,
  isSignedDocument,
  SIGNED_DOCUMENTS_KEPT_CODE,
} from '../../../revalle/document-deletion';
import type { EnvelopeIdOptions } from '../../../utils/envelope';
import { getEnvelopeWhereInput } from '../../envelope/get-envelope-by-id';
import { getMemberRoles } from '../../team/get-member-roles';

/**
 * REVALLE (v.69): a guarda da exclusão, uma só para todos os caminhos (tela, lote, API v1 e v2, Admin, conta, time e
 * organização): documento assinado nunca sai, e quem só recebeu não exclui para os outros. O gatilho do banco (migração v69)
 * é a última trava, para um caminho novo que esqueça de passar por aqui.
 */

const refusal = (code: string, message: string, statusCode: number) =>
  new AppError(code, { message, userMessage: message, statusCode });

export const documentSignedError = () => refusal(DOCUMENT_SIGNED_CODE, DOCUMENT_SIGNED_MESSAGE, 409);

/** Filtro Prisma do documento com assinatura: a mesma regra de `isSignedDocument`. */
export const signedDocumentWhere = {
  type: EnvelopeType.DOCUMENT,
  OR: [
    { status: DocumentStatus.COMPLETED },
    { recipients: { some: { role: { not: RecipientRole.CC }, signingStatus: SigningStatus.SIGNED } } },
  ],
} satisfies Prisma.EnvelopeWhereInput;

/**
 * Quem pode excluir: quem vê o documento e é dono, ou Gerente/Administrador do time dele (a regra de `cancelDocument`). Quem
 * só o recebeu, ou é Membro do time: 403. Quem não tem nada com ele: 404.
 */
export const assertCanDeleteDocument = async ({
  id,
  envelope,
  user,
  teamId,
}: {
  id: EnvelopeIdOptions;
  envelope: Pick<Envelope, 'userId' | 'teamId' | 'status'> & { recipients: Pick<Recipient, 'email'>[] };
  user: { id: number; email: string };
  teamId: number;
}): Promise<void> => {
  const isVisible = await getEnvelopeWhereInput({ id, userId: user.id, teamId, type: EnvelopeType.DOCUMENT })
    .then(async ({ envelopeWhereInput }) =>
      prisma.envelope.findFirst({ where: envelopeWhereInput, select: { id: true } }),
    )
    .then(Boolean)
    .catch(() => false);

  // O rascunho ainda não chegou a ninguém: para o futuro destinatário ele não existe.
  const isRecipient =
    envelope.status !== DocumentStatus.DRAFT &&
    envelope.recipients.some((recipient) => recipient.email.toLowerCase() === user.email.toLowerCase());

  if (!isVisible && !isRecipient) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Document not found' });
  }

  const teamRole = await getMemberRoles({
    teamId: envelope.teamId,
    reference: { type: 'User', id: user.id },
  })
    .then((roles) => roles.teamRole)
    .catch(() => null);

  if (!isVisible || !canManageDocumentDeletion({ isOwner: envelope.userId === user.id, teamRole })) {
    throw refusal(DOCUMENT_DELETE_FORBIDDEN_CODE, DOCUMENT_DELETE_FORBIDDEN_MESSAGE, 403);
  }
};

/**
 * Trava o documento e confere, com o que está gravado agora, que ninguém assinou. Precisa rodar na transação que exclui.
 *
 * Primeiro os destinatários e depois o envelope, a ordem de quem assina (`completeDocumentWithToken` grava o destinatário e
 * só então o histórico, que segura o envelope): se a assinatura chegou antes, a exclusão espera e recusa; se a exclusão
 * chegou antes, a assinatura espera e não acha mais o documento.
 *
 * `expected`: o dono e o time com que a permissão foi conferida; mudaram no meio, recusa.
 */
export const lockUnsignedDocument = async (
  tx: Prisma.TransactionClient,
  envelopeId: string,
  expected?: Pick<Envelope, 'userId' | 'teamId'>,
) => {
  await tx.$queryRaw`SELECT id FROM "Recipient" WHERE "envelopeId" = ${envelopeId} ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Envelope" WHERE id = ${envelopeId} FOR UPDATE`;

  const envelope = await tx.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      status: true,
      userId: true,
      teamId: true,
      recipients: { select: { role: true, signingStatus: true } },
    },
  });

  if (!envelope) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Document not found' });
  }

  if (isSignedDocument(envelope)) {
    throw documentSignedError();
  }

  if (expected && (envelope.userId !== expected.userId || envelope.teamId !== expected.teamId)) {
    throw refusal(DOCUMENT_CHANGED_CODE, DOCUMENT_CHANGED_MESSAGE, 409);
  }

  return envelope;
};

/** Conferência antes de qualquer efeito (e-mail, por exemplo); quem exclui confere de novo com `lockUnsignedDocument`. */
export const assertDocumentUnsigned = async (envelopeId: string): Promise<void> => {
  if ((await prisma.envelope.count({ where: { id: envelopeId, ...signedDocumentWhere } })) > 0) {
    throw documentSignedError();
  }
};

/** O que está saindo com os documentos dentro, para a mensagem dizer o que fazer. */
export type SignedDocumentsHolder = 'ACCOUNT' | 'TEAM' | 'ORGANISATION';

export const signedDocumentsKeptMessage = (holder: SignedDocumentsHolder, count: number): string => {
  const documents = `${count === 1 ? '1 documento assinado' : `${count} documentos assinados`}, que a empresa precisa guardar`;

  switch (holder) {
    case 'ACCOUNT':
      return `Esta conta não pode ser excluída: tem ${documents}. Em vez de excluir, peça à TI para desativar a conta.`;
    case 'TEAM':
      return `Este time não pode ser excluído: tem ${documents}. Transfira os documentos para outro time antes.`;
    case 'ORGANISATION':
      return `Esta organização não pode ser excluída: tem ${documents}.`;
  }
};

/** Recusa (409) se algum dos times tem documento assinado, também os que alguém já tinha excluído (escondidos). */
export const assertNoSignedDocumentsInTeams = async (
  teamIds: number[],
  { holder, tx = prisma }: { holder: SignedDocumentsHolder; tx?: Prisma.TransactionClient },
): Promise<void> => {
  if (teamIds.length === 0) {
    return;
  }

  const count = await tx.envelope.count({ where: { teamId: { in: teamIds }, ...signedDocumentWhere } });

  if (count > 0) {
    throw refusal(SIGNED_DOCUMENTS_KEPT_CODE, signedDocumentsKeptMessage(holder, count), 409);
  }
};

/** O mesmo, travando os documentos dos times até o fim da transação: nenhuma assinatura entra depois da conferência. */
export const lockTeamsWithoutSignedDocuments = async (
  tx: Prisma.TransactionClient,
  teamIds: number[],
  holder: SignedDocumentsHolder,
): Promise<void> => {
  if (teamIds.length === 0) {
    return;
  }

  await tx.$queryRaw`
    SELECT r.id FROM "Recipient" r JOIN "Envelope" e ON e.id = r."envelopeId"
    WHERE e."teamId" IN (${Prisma.join(teamIds)}) AND e.type = 'DOCUMENT'
    ORDER BY r.id FOR UPDATE OF r`;
  await tx.$queryRaw`
    SELECT id FROM "Envelope" WHERE "teamId" IN (${Prisma.join(teamIds)}) ORDER BY id FOR UPDATE`;

  await assertNoSignedDocumentsInTeams(teamIds, { holder, tx });
};
