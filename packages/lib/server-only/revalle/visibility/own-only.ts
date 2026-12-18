import { prisma, sql } from '@documenso/prisma';
import type { DB } from '@documenso/prisma/generated/types';
import { DocumentStatus, EnvelopeType, type Prisma, RevalleInvoiceStatus, TeamMemberRole } from '@prisma/client';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';
import { canViewAllContent } from '../../../revalle/content-access/rules';
import { NEW_VERSION_DRAFT_STATUSES } from '../../../revalle/finance/finance-status';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { isAdmin } from '../../../utils/is-admin';
import { contentAccountSelect, contentStandingOf, isContentControlled } from '../content/permission';
import { invoiceEnvelopeScopeWhere } from '../invoice/unit-scope';

/**
 * REVALLE (v.27): "ver só o que enviou ou recebeu para assinar", agora pelo papel no time.
 *
 * Quem é só Membro (MEMBER) de um time enxerga, nesse time, só os documentos de que é dono ou em que o e-mail da conta
 * é destinatário. Gerente (MANAGER) e Administrador (ADMIN) do time veem o time todo.
 *
 * v.33: o admin do sistema vê o time todo só com a permissão "Ver o conteúdo de todos os documentos" (ou com a variável
 * NEXT_PRIVATE_REVALLE_CONTENT_OWNERS vazia, como na v.27). Sem ela, segue o papel dele no time, e continua vendo o que
 * enviou ou recebeu, as notas fiscais e os documentos dos Contratos para colaboradores (`isRestrictedAdmin`).
 * Modelos (TEMPLATE) não são documentos e continuam seguindo só a regra do time.
 *
 * A marca `RevalleUserVisibility.ownOnly` da v.26 não decide mais nada (a tabela fica, só para consulta).
 *
 * `hasInvoiceProfile`: a pessoa é do Financeiro ou da Contabilidade. Nas rotas de acesso (abrir, arquivo, download,
 * marcas da lista) ela continua abrindo pelo time as notas fiscais das unidades que cobre (`revalleOwnOnlyAccessWhere`).
 */
export type RevalleOwnOnlyScope = {
  userId: number;
  email: string;
  hasInvoiceProfile: boolean;
  /** v.33: admin do sistema sem a permissão de ver o conteúdo: também as notas fiscais e os contratos (como antes). */
  isRestrictedAdmin: boolean;
};

/**
 * Como a pessoa alcança um documento: `REGULAR` (papel no time, o que enviou ou recebeu, notas, contratos, ou a variável
 * vazia), `PERMISSION` (só pela permissão de ver o conteúdo: a abertura precisa ficar registrada) ou `DENIED`.
 */
export type RevalleEnvelopeAccess = 'REGULAR' | 'PERMISSION' | 'DENIED';

/** Papéis do time que não são limitados. */
const REVALLE_UNRESTRICTED_TEAM_ROLES: TeamMemberRole[] = [TeamMemberRole.ADMIN, TeamMemberRole.MANAGER];

/** Grupos do time em que a pessoa entra pelos grupos da organização (mesma regra do `getTeam`). */
const userTeamGroupWhere = (userId: number): Prisma.TeamGroupWhereInput => ({
  organisationGroup: { organisationGroupMembers: { some: { organisationMember: { userId } } } },
});

const findScopeUser = async (userId: number) =>
  prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...contentAccountSelect,
      id: true,
      revalleFinanceMember: { select: { userId: true } },
      revalleAccountingMember: { select: { userId: true } },
    },
  });

type ScopeUser = NonNullable<Awaited<ReturnType<typeof findScopeUser>>>;

/** O escopo de quem é limitado, sem olhar a permissão de ver o conteúdo. */
const toLimitedScope = (user: ScopeUser): RevalleOwnOnlyScope => ({
  userId: user.id,
  email: user.email,
  hasInvoiceProfile: Boolean(user.revalleFinanceMember || user.revalleAccountingMember),
  isRestrictedAdmin: isAdmin(user),
});

/**
 * Sem limite (`null`) para conta inexistente e para o admin do sistema com a permissão de ver o conteúdo (v.33; com a
 * variável vazia, todo admin, como na v.27); senão o escopo de quem é limitado. `ignorePermission`: a permissão só vale para
 * ver; nas gravações (e em toda rota que não pediu leitura), quem a tem segue o papel no time.
 */
const toScope = (
  user: ScopeUser | null,
  { ignorePermission = false }: { ignorePermission?: boolean } = {},
): RevalleOwnOnlyScope | null => {
  if (!user) {
    return null;
  }

  if (isAdmin(user) && (!isContentControlled() || (!ignorePermission && canViewAllContent(contentStandingOf(user))))) {
    return null;
  }

  return toLimitedScope(user);
};

/**
 * Limite da pessoa num time. Devolve `null` quando não há limite (admin com a permissão, Gerente ou Administrador do
 * time, conta inexistente) e, para quem é só Membro (ou nem é do time), o escopo para montar o filtro.
 */
export const getRevalleOwnOnlyScope = async (userId: number, teamId: number): Promise<RevalleOwnOnlyScope | null> => {
  const [user, unrestrictedGroup] = await Promise.all([
    findScopeUser(userId),
    prisma.teamGroup.findFirst({
      where: { teamId, teamRole: { in: REVALLE_UNRESTRICTED_TEAM_ROLES }, ...userTeamGroupWhere(userId) },
      select: { id: true },
    }),
  ]);

  return unrestrictedGroup ? null : toScope(user);
};

/**
 * O mesmo, para quem já carregou o time (`getTeamById` → `currentTeamRole`, o papel mais alto, mesma regra do
 * upstream): poupa a consulta dos grupos.
 */
export const getRevalleOwnOnlyScopeForRole = async ({
  userId,
  teamRole,
  ignorePermission,
}: {
  userId: number;
  teamRole: TeamMemberRole;
  ignorePermission?: boolean;
}): Promise<RevalleOwnOnlyScope | null> => {
  if (REVALLE_UNRESTRICTED_TEAM_ROLES.includes(teamRole)) {
    return null;
  }

  return toScope(await findScopeUser(userId), { ignorePermission });
};

/**
 * v.33: a pessoa só vê o time inteiro pela permissão de ver o conteúdo (pelo papel, veria só o dela)? Então as listas não
 * levam o token de assinatura dos outros.
 */
export const isPermissionOnlyTeamView = async ({
  userId,
  teamRole,
}: {
  userId: number;
  teamRole: TeamMemberRole;
}): Promise<boolean> => {
  if (!isContentControlled() || REVALLE_UNRESTRICTED_TEAM_ROLES.includes(teamRole)) {
    return false;
  }

  const user = await findScopeUser(userId);

  return user !== null && canViewAllContent(contentStandingOf(user));
};

/**
 * Para os finders que olham vários times de uma vez (busca do menu): o filtro vale time a time. Documentos dos times
 * em que a pessoa é Gerente ou Administrador passam; nos outros, só dono ou destinatário. `null` = sem limite (admin
 * com a permissão ou conta inexistente).
 */
export const getRevalleOwnOnlyCrossTeamPrismaWhere = async (
  userId: number,
): Promise<Prisma.EnvelopeWhereInput | null> => {
  const [user, unrestrictedGroups] = await Promise.all([
    findScopeUser(userId),
    prisma.teamGroup.findMany({
      where: { teamRole: { in: REVALLE_UNRESTRICTED_TEAM_ROLES }, ...userTeamGroupWhere(userId) },
      select: { teamId: true },
    }),
  ]);

  const scope = toScope(user);

  if (!scope) {
    return null;
  }

  const unrestrictedTeamIds = [...new Set(unrestrictedGroups.map((group) => group.teamId))];

  return {
    OR: [
      ...(unrestrictedTeamIds.length > 0 ? [{ teamId: { in: unrestrictedTeamIds } }] : []),
      revalleOwnOnlyPrismaWhere(scope),
    ],
  };
};

/** v.33: o que o admin sem a permissão continua vendo: as notas fiscais e os documentos dos Contratos para colaboradores. */
const restrictedAdminPrismaWhere = (scope: RevalleOwnOnlyScope): Prisma.EnvelopeWhereInput[] =>
  scope.isRestrictedAdmin
    ? [{ revalleInvoice: { isInvoice: RevalleInvoiceStatus.YES } }, { revalleBulkSendQueue: { isNot: null } }]
    : [];

/**
 * Filtro Prisma: dono OU destinatário (e-mail da conta, sem diferença de maiúsculas). Modelos passam (`type = TEMPLATE`), para que um `where` sem
 * tipo fixo (type null) não esconda os modelos do time.
 */
export const revalleOwnOnlyPrismaWhere = (scope: RevalleOwnOnlyScope): Prisma.EnvelopeWhereInput => ({
  OR: [
    { type: EnvelopeType.TEMPLATE },
    { userId: scope.userId },
    { recipients: { some: { email: insensitiveEquals(scope.email) } } },
    ...restrictedAdminPrismaWhere(scope),
  ],
});

/**
 * Filtro das rotas de acesso (abrir pelo time, arquivo, download, marcas de NF da lista). Igual ao de cima e, para quem
 * é do Financeiro ou da Contabilidade, também as notas fiscais das unidades que cobre, com a mesma regra da página da
 * nota: rascunho comum não (é trabalho do dono); rascunho de nova versão sim. Documentos comuns seguem "só o seu".
 */
export const revalleOwnOnlyAccessWhere = (scope: RevalleOwnOnlyScope): Prisma.EnvelopeWhereInput => {
  if (!scope.hasInvoiceProfile) {
    return revalleOwnOnlyPrismaWhere(scope);
  }

  return {
    OR: [
      revalleOwnOnlyPrismaWhere(scope),
      {
        AND: [
          { revalleInvoice: { isInvoice: RevalleInvoiceStatus.YES } },
          // v.50: alguma nota do envio é das unidades da pessoa.
          invoiceEnvelopeScopeWhere(scope.userId),
          {
            OR: [
              { status: { not: DocumentStatus.DRAFT } },
              {
                revalleInvoice: {
                  previousEnvelopeId: { not: null },
                  financeStatus: { in: [...NEW_VERSION_DRAFT_STATUSES] },
                },
              },
            ],
          },
        ],
      },
    ],
  };
};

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
    // v.33: o mesmo de `restrictedAdminPrismaWhere`.
    ...(scope.isRestrictedAdmin
      ? [
          eb.exists(
            eb
              .selectFrom('RevalleInvoiceClassification')
              .whereRef('RevalleInvoiceClassification.envelopeId', '=', 'Envelope.id')
              .where('RevalleInvoiceClassification.isInvoice', '=', sql.lit(RevalleInvoiceStatus.YES))
              .select(sql.lit(1).as('one')),
          ),
          eb.exists(
            eb
              .selectFrom('RevalleBulkSendQueue')
              .whereRef('RevalleBulkSendQueue.envelopeId', '=', 'Envelope.id')
              .select(sql.lit(1).as('one')),
          ),
        ]
      : []),
  ]);

/**
 * Para as rotas que checam só o time (arquivos e download por id): para quem é só Membro do time do documento, o
 * documento precisa ser da pessoa ou tê-la como destinatária (ou, para o Financeiro e a Contabilidade, ser nota das
 * unidades que cobre). Gerente, Administrador do time e modelos são `REGULAR` e a regra de cima decide. `teamId` é o time
 * do próprio documento. v.33: o admin que só passa pela permissão de ver o conteúdo é `PERMISSION`.
 */
export const getRevalleEnvelopeAccess = async ({
  userId,
  envelopeId,
  teamId,
}: {
  userId: number;
  envelopeId: string;
  teamId: number;
}): Promise<RevalleEnvelopeAccess> => {
  const [user, unrestrictedGroup] = await Promise.all([
    findScopeUser(userId),
    prisma.teamGroup.findFirst({
      where: { teamId, teamRole: { in: REVALLE_UNRESTRICTED_TEAM_ROLES }, ...userTeamGroupWhere(userId) },
      select: { id: true },
    }),
  ]);

  if (unrestrictedGroup || !user || (isAdmin(user) && !isContentControlled())) {
    return 'REGULAR';
  }

  const allowed = await prisma.envelope.count({
    where: { id: envelopeId, teamId, AND: [revalleOwnOnlyAccessWhere(toLimitedScope(user))] },
  });

  if (allowed > 0) {
    return 'REGULAR';
  }

  return canViewAllContent(contentStandingOf(user)) ? 'PERMISSION' : 'DENIED';
};

export const isEnvelopeAllowedByRevalleOwnOnly = async (options: {
  userId: number;
  envelopeId: string;
  teamId: number;
}): Promise<boolean> => (await getRevalleEnvelopeAccess(options)) !== 'DENIED';
