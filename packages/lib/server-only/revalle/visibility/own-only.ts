import { prisma, sql } from '@documenso/prisma';
import type { DB } from '@documenso/prisma/generated/types';
import { EnvelopeType, type Prisma, TeamMemberRole } from '@prisma/client';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';

import { isAdmin } from '../../../utils/is-admin';

/**
 * REVALLE (v.27): "ver só o que enviou ou recebeu para assinar", agora pelo papel no time.
 *
 * Quem é só Membro (MEMBER) de um time enxerga, nesse time, só os documentos de que é dono ou em que o e-mail da conta
 * é destinatário. Gerente (MANAGER) e Administrador (ADMIN) do time veem o time todo; o admin do sistema vê tudo.
 * Modelos (TEMPLATE) não são documentos e continuam seguindo só a regra do time.
 *
 * A marca `RevalleUserVisibility.ownOnly` da v.26 não decide mais nada (a tabela fica, só para consulta).
 */
export type RevalleOwnOnlyScope = { userId: number; email: string };

/** Papéis do time que não são limitados. */
const REVALLE_UNRESTRICTED_TEAM_ROLES: TeamMemberRole[] = [TeamMemberRole.ADMIN, TeamMemberRole.MANAGER];

/** Grupos do time em que a pessoa entra pelos grupos da organização (mesma regra do `getTeam`). */
const userTeamGroupWhere = (userId: number): Prisma.TeamGroupWhereInput => ({
  organisationGroup: { organisationGroupMembers: { some: { organisationMember: { userId } } } },
});

/**
 * Limite da pessoa num time. Devolve `null` quando não há limite (admin do sistema, Gerente ou Administrador do time,
 * conta inexistente) e, para quem é só Membro (ou nem é do time), o id e o e-mail da conta para montar o filtro.
 */
export const getRevalleOwnOnlyScope = async (userId: number, teamId: number): Promise<RevalleOwnOnlyScope | null> => {
  const [user, unrestrictedGroup] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, roles: true } }),
    prisma.teamGroup.findFirst({
      where: { teamId, teamRole: { in: REVALLE_UNRESTRICTED_TEAM_ROLES }, ...userTeamGroupWhere(userId) },
      select: { id: true },
    }),
  ]);

  if (!user || isAdmin(user) || unrestrictedGroup) {
    return null;
  }

  return { userId: user.id, email: user.email };
};

/**
 * Para os finders que olham vários times de uma vez (busca do menu): o filtro vale time a time. Documentos dos times
 * em que a pessoa é Gerente ou Administrador passam; nos outros, só dono ou destinatário. `null` = sem limite (admin
 * do sistema ou conta inexistente).
 */
export const getRevalleOwnOnlyCrossTeamPrismaWhere = async (
  userId: number,
): Promise<Prisma.EnvelopeWhereInput | null> => {
  const [user, unrestrictedGroups] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, roles: true } }),
    prisma.teamGroup.findMany({
      where: { teamRole: { in: REVALLE_UNRESTRICTED_TEAM_ROLES }, ...userTeamGroupWhere(userId) },
      select: { teamId: true },
    }),
  ]);

  if (!user || isAdmin(user)) {
    return null;
  }

  const unrestrictedTeamIds = [...new Set(unrestrictedGroups.map((group) => group.teamId))];

  return {
    OR: [
      ...(unrestrictedTeamIds.length > 0 ? [{ teamId: { in: unrestrictedTeamIds } }] : []),
      revalleOwnOnlyPrismaWhere({ userId: user.id, email: user.email }),
    ],
  };
};

/**
 * Filtro Prisma: dono OU destinatário (e-mail da conta, sem diferença de maiúsculas). Modelos passam (`type = TEMPLATE`), para que um `where` sem
 * tipo fixo (type null) não esconda os modelos do time.
 */
export const revalleOwnOnlyPrismaWhere = (scope: RevalleOwnOnlyScope): Prisma.EnvelopeWhereInput => ({
  OR: [
    { type: EnvelopeType.TEMPLATE },
    { userId: scope.userId },
    { recipients: { some: { email: { equals: scope.email, mode: 'insensitive' } } } },
  ],
});

/** Mesmo filtro em Kysely, para os finders que montam a consulta na mão (lista, contadores). */
export const revalleOwnOnlyKyselyWhere = (
  eb: ExpressionBuilder<DB, 'Envelope'>,
  scope: RevalleOwnOnlyScope,
): Expression<SqlBool> =>
  eb.or([
    eb('Envelope.type', '=', sql.lit(EnvelopeType.TEMPLATE)),
    eb('Envelope.userId', '=', scope.userId),
    eb.exists(
      eb
        .selectFrom('Recipient')
        .whereRef('Recipient.envelopeId', '=', 'Envelope.id')
        // Sem diferença de maiúsculas: há caminhos que gravam o e-mail do destinatário como veio.
        .where((reb) => reb(reb.fn('lower', ['Recipient.email']), '=', scope.email.toLowerCase()))
        .select(sql.lit(1).as('one')),
    ),
  ]);

/**
 * Para as rotas que checam só o time (arquivos e download por id): para quem é só Membro do time do documento, o
 * documento precisa ser da pessoa ou tê-la como destinatária. Gerente, Administrador do time, admin do sistema e
 * modelos devolvem true e a regra de cima decide. `teamId` é o time do próprio documento.
 */
export const isEnvelopeAllowedByRevalleOwnOnly = async ({
  userId,
  envelopeId,
  teamId,
}: {
  userId: number;
  envelopeId: string;
  teamId: number;
}): Promise<boolean> => {
  const scope = await getRevalleOwnOnlyScope(userId, teamId);

  if (!scope) {
    return true;
  }

  const allowed = await prisma.envelope.count({
    where: { id: envelopeId, teamId, ...revalleOwnOnlyPrismaWhere(scope) },
  });

  return allowed > 0;
};
