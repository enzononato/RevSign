import { prisma } from '@documenso/prisma';
import { EnvelopeType, type Prisma } from '@prisma/client';
import pMap from 'p-map';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  canManageDocument,
  canManageFolder,
  DOCUMENT_CHANGE_FORBIDDEN_CODE,
  DOCUMENT_CHANGE_FORBIDDEN_MESSAGE,
  FOLDER_CHANGE_FORBIDDEN_CODE,
  FOLDER_CHANGE_FORBIDDEN_MESSAGE,
  UNIT_ACCOUNT_DELETE_FORBIDDEN_MESSAGE,
  UNIT_LEAVE_FORBIDDEN_CODE,
  UNIT_LEAVE_FORBIDDEN_MESSAGE,
} from '../../../revalle/document-permission';
import { type EnvelopeIdOptions, unsafeBuildEnvelopeIdQuery } from '../../../utils/envelope';
import { isAdmin } from '../../../utils/is-admin';
import { isCollaboratorContractEnvelope } from '../collaborator-contract/guard';
import { resolveDocumentStanding, teamRoleOf } from './standing';

const refusal = (code: string, message: string, statusCode: number) =>
  new AppError(code, { message, userMessage: message, statusCode });

/** Documento enviado pela conta do e-mail do time: manda também o Gerente/Administrador do time dono desse e-mail. */
const managesSenderTeamEmail = async (userId: number, teamId: number, senderEmail: string) => {
  const teamEmail = await prisma.teamEmail.findFirst({
    where: { teamId, email: senderEmail },
    select: { teamId: true },
  });

  return teamEmail !== null && canManageDocument({ isOwner: false, teamRole: await teamRoleOf(userId, teamId) });
};

/**
 * REVALLE (v.70): a guarda de TODA alteração de documento (nome, configurações, destinatários, campos, arquivos, links,
 * pasta, envio, reenvio, cancelamento), chamada no começo de cada função ou rota que grava. Quem não vê o documento: 404. Quem
 * vê, ou o recebeu, e não manda nele: 403. Modelo e documento que não existe passam: a própria função responde.
 *
 * Também passam: o admin do sistema no documento de contrato para colaboradores (que só ele altera) e o Gerente do time dono
 * do e-mail que enviou. Os fluxos internos (contratos, formulários, notas do Financeiro, Patrimônio) agem como quem enviou e
 * têm a própria conferência de quem pode.
 */
export const assertCanChangeDocument = async ({
  id,
  recipientId,
  userId,
  teamId,
}: {
  userId: number;
  teamId: number;
} & ({ id: EnvelopeIdOptions; recipientId?: undefined } | { id?: undefined; recipientId: number })): Promise<void> => {
  const where: Prisma.EnvelopeWhereInput = id
    ? unsafeBuildEnvelopeIdQuery(id, null)
    : { recipients: { some: { id: recipientId } } };

  const [envelope, user] = await Promise.all([
    prisma.envelope.findFirst({
      where,
      select: {
        id: true,
        type: true,
        status: true,
        userId: true,
        teamId: true,
        user: { select: { email: true } },
        recipients: { select: { email: true } },
      },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, roles: true } }),
  ]);

  if (!envelope || envelope.type !== EnvelopeType.DOCUMENT) {
    return;
  }

  const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Document not found', statusCode: 404 });

  if (!user) {
    throw notFound();
  }

  const { isVisible, isRecipient, canManage } = await resolveDocumentStanding({
    id: { type: 'envelopeId', id: envelope.id },
    envelope,
    user,
    teamId,
  });

  if (!isVisible && !isRecipient) {
    throw notFound();
  }

  if (isVisible) {
    if (canManage) {
      return;
    }

    if (isAdmin(user) && (await isCollaboratorContractEnvelope(envelope.id))) {
      return;
    }

    if (await managesSenderTeamEmail(userId, teamId, envelope.user.email)) {
      return;
    }
  }

  throw refusal(DOCUMENT_CHANGE_FORBIDDEN_CODE, DOCUMENT_CHANGE_FORBIDDEN_MESSAGE, 403);
};

/** Do lote de mover: os que a pessoa pode mover (modelo segue como sempre: quem alcança, move). */
export const findMovableEnvelopeIds = async ({
  envelopeIds,
  envelopeType,
  userId,
  teamId,
}: {
  envelopeIds: string[];
  envelopeType: EnvelopeType;
  userId: number;
  teamId: number;
}): Promise<string[]> => {
  if (envelopeType !== EnvelopeType.DOCUMENT) {
    return envelopeIds;
  }

  const movable = await pMap(
    envelopeIds,
    async (envelopeId) =>
      await assertCanChangeDocument({ id: { type: 'envelopeId', id: envelopeId }, userId, teamId })
        .then(() => [envelopeId])
        .catch((err) => {
          if (err instanceof AppError) {
            return [];
          }

          throw err;
        }),
    { concurrency: 10 },
  );

  return movable.flat();
};

/** Renomear, mover, mudar quem vê, fixar e apagar pasta. Quem chama já conferiu que a pessoa vê a pasta (senão, 404). */
export const assertCanChangeFolder = ({
  folder,
  userId,
  teamRole,
}: {
  folder: { userId: number };
  userId: number;
  /** O papel no time da pasta. */
  teamRole: string;
}): void => {
  if (!canManageFolder({ isOwner: folder.userId === userId, teamRole })) {
    throw refusal(FOLDER_CHANGE_FORBIDDEN_CODE, FOLDER_CHANGE_FORBIDDEN_MESSAGE, 403);
  }
};

/** Sair por conta própria de uma organização que é unidade: ninguém, nem o admin. Quem tira é o TI, em Admin → Pessoas. */
export const assertNotLeavingUnit = async (organisationId: string): Promise<void> => {
  if ((await prisma.revalleUnit.count({ where: { organisationId } })) > 0) {
    throw refusal(UNIT_LEAVE_FORBIDDEN_CODE, UNIT_LEAVE_FORBIDDEN_MESSAGE, 409);
  }
};

/** Excluir a própria conta estando numa unidade: seria sair dela por outro caminho. O TI exclui em Admin → Usuários. */
export const assertCanDeleteOwnAccount = async (userId: number): Promise<void> => {
  const units = await prisma.revalleUnit.count({ where: { organisation: { members: { some: { userId } } } } });

  if (units > 0) {
    throw refusal(UNIT_LEAVE_FORBIDDEN_CODE, UNIT_ACCOUNT_DELETE_FORBIDDEN_MESSAGE, 409);
  }
};
