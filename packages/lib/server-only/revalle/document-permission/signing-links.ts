import { prisma } from '@documenso/prisma';
import { EnvelopeType } from '@prisma/client';

import { canManageDocument, keepOwnSigningLinks } from '../../../revalle/document-permission';
import { isAdmin } from '../../../utils/is-admin';
import { isCollaboratorContractEnvelope } from '../collaborator-contract/guard';
import { teamRoleOf } from './standing';

type EnvelopeWithLinks = {
  id: string;
  type: EnvelopeType;
  userId: number;
  teamId: number;
  recipients: { email: string; token: string }[];
};

/**
 * REVALLE (v.71): o link de assinatura (o token) de cada pessoa só chega a ela mesma e a quem manda no documento. Toda
 * função que devolve destinatários de um documento a uma tela ou à API passa por aqui antes de responder: os outros saem com
 * o token vazio. É a mesma régua de quem altera (`assertCanChangeDocument`): quem enviou, o Gerente ou Administrador do time
 * DO documento, o admin do sistema no contrato para colaboradores e o Gerente do time dono do e-mail que enviou.
 *
 * O link de quem foi chamado pelo e-mail do time fica para os membros dele, que assinam por ele. Modelos não mudam (os
 * tokens de um modelo não assinam nada). `teamId` é o time da sessão.
 */
export const hideOthersSigningLinks = async <T extends EnvelopeWithLinks>({
  userId,
  teamId,
  envelopes,
}: {
  userId: number;
  teamId: number | undefined;
  envelopes: T[];
}): Promise<T[]> => {
  const others = envelopes.filter((envelope) => envelope.type === EnvelopeType.DOCUMENT && envelope.userId !== userId);

  if (others.length === 0) {
    return envelopes;
  }

  const documentTeamIds = [...new Set(others.map((envelope) => envelope.teamId))];

  const [user, teamEmail, roles] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, roles: true } }),
    teamId === undefined ? null : prisma.teamEmail.findUnique({ where: { teamId }, select: { email: true } }),
    Promise.all(documentTeamIds.map(async (id) => [id, await teamRoleOf(userId, id)] as const)),
  ]);

  const roleByTeam = new Map(roles);
  const sessionRole = teamEmail && teamId !== undefined ? await teamRoleOf(userId, teamId) : null;
  const isSystemAdmin = user !== null && isAdmin(user);

  const sentByTeamEmail =
    teamEmail && canManageDocument({ isOwner: false, teamRole: sessionRole })
      ? new Set(
          (
            await prisma.envelope.findMany({
              where: { id: { in: others.map(({ id }) => id) }, user: { email: teamEmail.email } },
              select: { id: true },
            })
          ).map(({ id }) => id),
        )
      : new Set<string>();

  const ownEmails = [user?.email, sessionRole ? teamEmail?.email : null];

  return await Promise.all(
    envelopes.map(async (envelope) => {
      if (
        envelope.type !== EnvelopeType.DOCUMENT ||
        canManageDocument({ isOwner: envelope.userId === userId, teamRole: roleByTeam.get(envelope.teamId) }) ||
        sentByTeamEmail.has(envelope.id) ||
        (isSystemAdmin && (await isCollaboratorContractEnvelope(envelope.id)))
      ) {
        return envelope;
      }

      return { ...envelope, recipients: keepOwnSigningLinks(envelope.recipients, ownEmails) };
    }),
  );
};

/** O mesmo para a resposta com um destinatário só (`recipient.get` da tela, da API e das rotas antigas). */
export const hideOtherSigningLink = async <T extends { envelopeId: string; email: string; token: string }>({
  userId,
  teamId,
  recipient,
}: {
  userId: number;
  teamId: number;
  recipient: T;
}): Promise<T> => {
  const envelope = await prisma.envelope.findUniqueOrThrow({
    where: { id: recipient.envelopeId },
    select: { id: true, type: true, userId: true, teamId: true },
  });

  const [{ recipients }] = await hideOthersSigningLinks({
    userId,
    teamId,
    envelopes: [{ ...envelope, recipients: [recipient] }],
  });

  return { ...recipient, token: recipients[0].token };
};
