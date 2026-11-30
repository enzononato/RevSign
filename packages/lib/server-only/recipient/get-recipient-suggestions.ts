import { buildTeamWhereQuery } from '@documenso/lib/utils/teams';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, Prisma } from '@prisma/client';
import { mergeRevalleRecipientSuggestions } from '../revalle/merge-recipient-suggestions'; // REVALLE:
import { getRevalleOwnOnlyScope, revalleOwnOnlyPrismaWhere } from '../revalle/visibility/own-only'; // REVALLE:

export type GetRecipientSuggestionsOptions = {
  userId: number;
  teamId: number;
  query: string;
};

// REVALLE: era `getRecipientSuggestions` (exportada); agora é a parte do upstream, chamada abaixo.
const getUpstreamRecipientSuggestions = async ({ userId, teamId, query }: GetRecipientSuggestionsOptions) => {
  const trimmedQuery = query.trim();

  const nameEmailFilter = trimmedQuery
    ? {
        OR: [
          {
            name: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
          {
            email: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
        ],
      }
    : {};

  const revalleOwnOnly = await getRevalleOwnOnlyScope(userId, teamId); // REVALLE: ver só o que enviou ou recebeu, pelo papel (v.27)

  const recipients = await prisma.recipient.findMany({
    where: {
      envelope: {
        type: EnvelopeType.DOCUMENT,
        team: buildTeamWhereQuery({ teamId, userId }),
        ...(revalleOwnOnly ? { AND: [revalleOwnOnlyPrismaWhere(revalleOwnOnly)] } : {}), // REVALLE:
      },
      ...nameEmailFilter,
    },
    select: {
      name: true,
      email: true,
      envelope: {
        select: {
          createdAt: true,
        },
      },
    },
    distinct: ['email'],
    orderBy: {
      envelope: {
        createdAt: 'desc',
      },
    },
    take: 5,
  });

  if (teamId) {
    const teamMembers = await prisma.organisationMember.findMany({
      where: {
        user: {
          ...nameEmailFilter,
          NOT: { id: userId },
        },
        organisationGroupMembers: {
          some: {
            group: {
              teamGroups: {
                some: { teamId },
              },
            },
          },
        },
      },
      include: {
        user: {
          select: {
            email: true,
            name: true,
          },
        },
      },
      take: 5,
    });

    const uniqueTeamMember = teamMembers.find((member) => !recipients.some((r) => r.email === member.user.email));

    if (uniqueTeamMember) {
      const teamMemberSuggestion = {
        email: uniqueTeamMember.user.email,
        name: uniqueTeamMember.user.name,
      };

      const allSuggestions = [...recipients.slice(0, 4), teamMemberSuggestion];

      return allSuggestions;
    }
  }

  return recipients;
};

// REVALLE: junta as sugestões pelos vínculos (e-mail ↔ CPF) às do upstream, sem repetir e-mail, máx. 8.
export const getRecipientSuggestions = async (options: GetRecipientSuggestionsOptions) =>
  mergeRevalleRecipientSuggestions(await getUpstreamRecipientSuggestions(options), options.query);
