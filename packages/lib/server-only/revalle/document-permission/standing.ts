import { prisma } from '@documenso/prisma';
import { DocumentStatus, type Envelope, EnvelopeType, type Recipient } from '@prisma/client';

import { canManageDocument } from '../../../revalle/document-permission';
import type { EnvelopeIdOptions } from '../../../utils/envelope';
import { getEnvelopeWhereInput } from '../../envelope/get-envelope-by-id';
import { getMemberRoles } from '../../team/get-member-roles';

/** O papel da pessoa num time; `null` para quem não é dele. */
export const teamRoleOf = async (userId: number, teamId: number) =>
  await getMemberRoles({ teamId, reference: { type: 'User', id: userId } })
    .then((roles) => roles.teamRole)
    .catch(() => null);

/**
 * REVALLE (v.69, separado na v.70): o que a pessoa é para o documento. Vê (a regra de leitura do sistema, com o time da
 * sessão), recebeu (o e-mail dela é de um destinatário) e manda (quem enviou, ou Gerente/Administrador do time DO documento).
 */
export const resolveDocumentStanding = async ({
  id,
  envelope,
  user,
  teamId,
}: {
  id: EnvelopeIdOptions;
  envelope: Pick<Envelope, 'userId' | 'teamId' | 'status'> & { recipients: Pick<Recipient, 'email'>[] };
  user: { id: number; email: string };
  teamId: number;
}) => {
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

  return {
    isVisible,
    isRecipient,
    canManage: canManageDocument({
      isOwner: envelope.userId === user.id,
      teamRole: await teamRoleOf(user.id, envelope.teamId),
    }),
  };
};
