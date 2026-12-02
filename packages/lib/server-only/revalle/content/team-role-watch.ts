import { prisma } from '@documenso/prisma';
import { OrganisationType, RevalleContentAccessKind, Role } from '@prisma/client';

import { gainedTeamRoles, gainedTeamsText, withoutOwnPersonalTeams } from '../../../revalle/content-access/rules';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { isAdmin } from '../../../utils/is-admin';
import { recordContentEvent } from './log';
import { isContentControlled } from './permission';

/**
 * REVALLE (v.33): um admin sem a permissão pode se colocar como Gerente de um time e ver os documentos dele. Isso fica
 * registrado em "Acessos ao conteúdo". Em vez de marcar cada rota que muda papel (Pessoas, Unidades, o painel de
 * organizações, as configurações do time, grupos, convites), compara o que os admins alcançam antes e depois de cada
 * gravação pedida por um admin.
 */
type TeamRoleRow = { userId: number; teamId: number; team: string; organisationId: string };

/** Em que times estas contas são Gerente ou Administrador. Time criado pela própria gravação fica fora (nasce vazio). */
const loadTeamRoles = async ({ userIds, lastTeamId }: { userIds: number[]; lastTeamId: number }) =>
  await prisma.$queryRaw<TeamRoleRow[]>`
    SELECT DISTINCT m."userId", t.id AS "teamId", o.name || ' · ' || t.name AS team, o.id AS "organisationId"
    FROM "OrganisationMember" m
    JOIN "OrganisationGroupMember" gm ON gm."organisationMemberId" = m.id
    JOIN "TeamGroup" tg ON tg."organisationGroupId" = gm."groupId" AND tg."teamRole" IN ('ADMIN', 'MANAGER')
    JOIN "Team" t ON t.id = tg."teamId" AND t.id <= ${lastTeamId}
    JOIN "Organisation" o ON o.id = t."organisationId"
    WHERE m."userId" = ANY(${userIds}::int[])
  `;

/** De quem é cada organização pessoal. */
const findPersonalOwners = async (): Promise<Map<string, number>> =>
  new Map(
    (
      await prisma.organisation.findMany({
        where: { type: OrganisationType.PERSONAL },
        select: { id: true, ownerUserId: true },
      })
    ).map((organisation) => [organisation.id, organisation.ownerUserId]),
  );

const findAdminIds = async () =>
  (await prisma.user.findMany({ where: { roles: { has: Role.ADMIN } }, select: { id: true } })).map((user) => user.id);

/** Roda a gravação e registra os admins que, com ela, passaram a ver um time inteiro. */
export const withAdminTeamRoleWatch = async <T>(
  { actorId, requestMetadata }: { actorId: number | undefined; requestMetadata: RequestMetadata | undefined },
  run: () => Promise<T>,
): Promise<T> => {
  if (actorId === undefined || !isContentControlled()) {
    return await run();
  }

  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { roles: true } });

  if (!actor || !isAdmin(actor)) {
    return await run();
  }

  const admins = await findAdminIds();
  const lastTeamId = (await prisma.team.aggregate({ _max: { id: true } }))._max.id ?? 0;
  // Os donos de ANTES: virar dono do espaço pessoal de um colega é alcançar os documentos dele, e fica registrado.
  const personalOwners = await findPersonalOwners();
  const before = await loadTeamRoles({ userIds: admins, lastTeamId });
  const result = await run();

  // Quem virou admin agora entra inteiro: já ser Gerente e ganhar o papel dá no mesmo que ganhar o time sendo admin.
  const gained = new Map<number, string[]>();

  try {
    const userIds = [...new Set([...admins, ...(await findAdminIds())])];

    const after = await loadTeamRoles({ userIds, lastTeamId });

    for (const row of withoutOwnPersonalTeams(gainedTeamRoles(before, after), personalOwners)) {
      gained.set(row.userId, [...(gained.get(row.userId) ?? []), row.team]);
    }
  } catch (error) {
    // A gravação já valeu: não dá para desfazer aqui. Só o nome do erro (nada de nome nem e-mail de pessoa).
    console.error('REVALLE_CONTENT_TEAM_ROLE_LOG_FAILED', error instanceof Error ? error.name : 'unknown');
  }

  for (const [targetUserId, teams] of gained) {
    // Uma linha por conta, cada uma por si: a falha de uma não perde as outras (o erro já vai para o log).
    await recordContentEvent({
      kind: RevalleContentAccessKind.TEAM_ROLE_GAINED,
      actorId,
      targetUserId,
      detail: gainedTeamsText(teams),
      requestMetadata,
    }).catch(() => undefined);
  }

  return result;
};
