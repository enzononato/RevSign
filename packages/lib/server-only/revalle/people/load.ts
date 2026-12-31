import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, Prisma, Role, type TeamMemberRole } from '@prisma/client';
import { getAllowedSignupDomains } from '../../../constants/auth';
import { USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '../../../constants/email';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { type SignupEmailState, signupEmailState } from '../../../revalle/signup-confirmation';
import { env } from '../../../utils/env';
import { getHighestOrganisationRoleInGroup } from '../../../utils/organisations';
import { ownerFlagBlock } from '../owner-check/eligibility';
import { latestConfirmationJobStatuses, sendFailureOfToken } from '../signup/unconfirmed-accounts';
import { defaultUnitOrder } from '../units/names';
import { loadStandardTeamList, type StandardTeamList } from '../units/standard-team-names';
import { loadPeopleHr, type PersonHr } from './hr';
import { type IdentityAlert, loadIdentityAlerts } from './identity-alerts';
import {
  differsFromHr,
  effectivePrimaryUnit,
  isAttemptPending,
  type PersonFacts,
  type PersonFlags,
  type PersonTeamRole,
  personFlags,
  singleStandardTeam,
  sortUnitsByFirstTeam,
} from './status';

/**
 * REVALLE (v.27, Task 5): leitura da página Pessoas. Uma pessoa por conta, com as unidades e os times (e o papel em
 * cada um), a unidade principal, os perfis Financeiro e Contabilidade, as unidades que cobre, a origem da escolha, o RH
 * e as tentativas de setor sem time. Nada disso vai para log.
 */

export type PeopleUnit = {
  organisationId: string;
  name: string;
  hrUnitName: string;
  ownerUserId: number;
  /** Times da unidade (sem o "Contratos para colaboradores"), por nome. */
  teams: { id: number; name: string; url: string }[];
};

const V27_MIGRATION = '20261130100000_revalle_unidade_colaborador';

// Quando a v.27 entrou neste banco. Lido uma vez; sem a linha (banco sem o histórico do Prisma), nulo e lido de novo.
let v27MigrationAt: Date | null = null;

const findV27At = async (): Promise<Date | null> => {
  if (v27MigrationAt) {
    return v27MigrationAt;
  }

  const rows = await prisma.$queryRaw<Array<{ finishedAt: Date | null }>>`
    SELECT "finished_at" AS "finishedAt" FROM "_prisma_migrations"
    WHERE "migration_name" = ${V27_MIGRATION} AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
    ORDER BY "finished_at" ASC LIMIT 1`;

  v27MigrationAt = rows[0]?.finishedAt ?? null;

  return v27MigrationAt;
};

/** As unidades, na ordem das 7 e depois por nome, com os times. */
export const loadPeopleUnits = async (): Promise<PeopleUnit[]> => {
  const rows = await prisma.revalleUnit.findMany({
    select: {
      organisationId: true,
      hrUnitName: true,
      organisation: {
        select: { name: true, ownerUserId: true, teams: { select: { id: true, name: true, url: true } } },
      },
    },
  });

  return rows
    .map((row) => ({
      organisationId: row.organisationId,
      name: row.organisation.name,
      hrUnitName: row.hrUnitName,
      ownerUserId: row.organisation.ownerUserId,
      teams: row.organisation.teams
        .filter((team) => !isCollaboratorContractTeamUrl(team.url))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    }))
    .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'));
};

const personSelect = {
  id: true,
  name: true,
  email: true,
  disabled: true,
  roles: true,
  organisationMember: {
    where: { organisation: { revalleUnit: { isNot: null } } },
    select: {
      organisationId: true,
      createdAt: true,
      organisationGroupMembers: {
        select: {
          group: {
            select: {
              type: true,
              organisationRole: true,
              teamGroups: { select: { teamId: true, teamRole: true } },
            },
          },
        },
      },
    },
  },
  revalleUnitChoice: {
    select: {
      primaryOrganisationId: true,
      setor: true,
      noTeam: true,
      source: true,
      confirmedAt: true,
      adminSavedAt: true,
      standardTeamChosenAt: true,
      managerRoleLostAt: true,
      updatedAt: true,
    },
  },
  revalleFinanceMember: { select: { userId: true } },
  revalleAccountingMember: { select: { userId: true } },
  revalleFormCreator: { select: { userId: true } }, // v.57
  revalleHelpAiUser: { select: { userId: true } }, // v.67
  revalleUnitScopes: { select: { organisationId: true } },
  revalleVisibility: { select: { ownOnly: true } },
  revalleOwnerCheck: { select: { createdAt: true, expectedName: true } }, // v.52
  // v.56: etapas do cadastro (e-mail confirmado, os e-mails de confirmação e a fila).
  createdAt: true,
  emailVerified: true,
  revalleResendQueue: { select: { retry: true, notBefore: true } },
  verificationTokens: {
    where: { identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true, metadata: true },
  },
} satisfies Prisma.UserSelect;

type PersonRecord = Prisma.UserGetPayload<{ select: typeof personSelect }>;

const TEAM_ROLE_RANK: Record<TeamMemberRole, number> = { MEMBER: 1, MANAGER: 2, ADMIN: 3 };

export type PersonUnitView = {
  organisationId: string;
  name: string;
  isPrimary: boolean;
  /** Administra a unidade inteira (papel ADMIN ou MANAGER na organização). */
  administersUnit: boolean;
  /** Criou a unidade (não sai dela). */
  isOwner: boolean;
  teams: { teamId: number; name: string; role: PersonTeamRole }[];
};

export type PersonView = {
  userId: number;
  name: string | null;
  email: string;
  disabled: boolean;
  isCompany: boolean;
  isSystemAdmin: boolean;
  primaryOrganisationId: string | null;
  units: PersonUnitView[];
  isFinanceMember: boolean;
  isAccountingMember: boolean;
  /** v.57: perfil "Criador de formulários". */
  isFormCreator: boolean;
  /** v.67: perfil "Usar a IA de ajuda". */
  isHelpAiUser: boolean;
  scopeOrganisationIds: string[];
  origin: {
    source: 'SELF' | 'ADMIN' | 'HR_SYNC' | null;
    confirmedAt: Date | null;
    adminSavedAt: Date | null;
  };
  /** v.32: o time padrão da pessoa (um só, o mesmo em todas as unidades), ou null. */
  standardTeamName: string | null;
  /** v.32: a pessoa já confirmou as unidades ou escolheu o time: o RH não sugere mais nada. */
  hasChosen: boolean;
  /** O setor gravado (o time da unidade principal por onde a pessoa envia) e o "meu setor não aparece". */
  setor: string | null;
  noTeam: boolean;
  hr: (PersonHr & { canApply: boolean }) | null;
  hasCpfLink: boolean;
  /** Todas as tentativas de setor sem time; `resolved`: anterior ao último "Editar" do TI (fica como histórico). */
  attempts: { organisationId: string; setor: string; createdAt: Date; resolved: boolean }[];
  /** v.30: notas que enviou paradas em outra unidade que não a principal gravada (0 para o admin do sistema). */
  sentInvoicesOutsidePrimary: number;
  /** v.52: "E-mail mudou de dono", aguardando a pessoa confirmar os dados. */
  ownerCheck: { pending: boolean; flaggedAt: Date | null; canFlag: boolean; expectedName: string | null };
  /** v.73: a conta parece ser de outra pessoa, ou há outra conta com o mesmo nome. */
  identityAlert: IdentityAlert | null;
  /** v.56: a etapa do cadastro. `email` só existe enquanto a conta não confirmou. */
  signup: PersonSignupView;
  flags: PersonFlags;
};

export type PersonSignupView = {
  createdAt: Date;
  confirmedAt: Date | null;
  email: SignupEmailState | null;
  /** O último e-mail de confirmação que o servidor de e-mail aceitou. */
  lastSentAt: Date | null;
  /** A última falha (o servidor de e-mail não aceitou) e o código (ETIMEDOUT...). */
  failedAt: Date | null;
  failureCode: string | null;
  /** A próxima tentativa automática depois da falha. */
  retryAt: Date | null;
};

const buildSignupView = (record: PersonRecord, jobStatus: string | undefined): PersonSignupView => {
  if (record.emailVerified) {
    return {
      createdAt: record.createdAt,
      confirmedAt: record.emailVerified,
      email: null,
      lastSentAt: null,
      failedAt: null,
      failureCode: null,
      retryAt: null,
    };
  }

  const sent = record.verificationTokens.find((token) => !sendFailureOfToken(token.metadata));
  const failedToken = record.verificationTokens.find((token) => sendFailureOfToken(token.metadata));
  const queue = record.revalleResendQueue;

  return {
    createdAt: record.createdAt,
    confirmedAt: null,
    email: signupEmailState({
      lastSentAt: sent?.createdAt ?? null,
      lastFailedAt: failedToken?.createdAt ?? null,
      jobRunning: jobStatus === 'PENDING' || jobStatus === 'PROCESSING',
      queuedForResend: queue !== null && !queue.retry,
    }),
    lastSentAt: sent?.createdAt ?? null,
    failedAt: failedToken?.createdAt ?? null,
    failureCode: failedToken ? (sendFailureOfToken(failedToken.metadata)?.code ?? null) : null,
    retryAt: queue?.retry ? queue.notBefore : null,
  };
};

export type PeopleSnapshot = {
  units: PeopleUnit[];
  people: PersonView[];
  hrAvailable: boolean;
  standard: StandardTeamList;
};

const buildPerson = ({
  record,
  units,
  domains,
  hr,
  hasCpfLink,
  attempts,
  v27At,
  sentInvoicesByUnit,
  standardNames,
  confirmationJobStatus,
  identityAlert,
}: {
  identityAlert: IdentityAlert | null;
  /** v.56: o estado do último job de confirmação (só de quem não confirmou). */
  confirmationJobStatus?: string;
  record: PersonRecord;
  units: PeopleUnit[];
  domains: string[];
  hr: PersonHr | null;
  hasCpfLink: boolean;
  attempts: { organisationId: string; setor: string; createdAt: Date }[];
  v27At: Date | null;
  /** v.30: notas enviadas pela pessoa (não excluídas) em cada unidade. */
  sentInvoicesByUnit: ReadonlyMap<string, number>;
  /** v.32: null antes de o admin criar os times padrão. */
  standardNames: string[] | null;
}): PersonView => {
  const unitById = new Map(units.map((unit) => [unit.organisationId, unit]));
  const teamName = new Map(units.flatMap((unit) => unit.teams.map((team) => [team.id, team.name] as const)));

  const memberships = record.organisationMember.flatMap((member) => {
    const unit = unitById.get(member.organisationId);

    if (!unit) {
      return [];
    }

    const groups = member.organisationGroupMembers.map((row) => row.group);
    const organisationRole = getHighestOrganisationRoleInGroup(
      groups.filter((group) => group.type === OrganisationGroupType.INTERNAL_ORGANISATION),
    );
    const roles = new Map<number, TeamMemberRole>();

    for (const group of groups) {
      if (group.type !== OrganisationGroupType.INTERNAL_TEAM) {
        continue;
      }

      for (const teamGroup of group.teamGroups) {
        const current = roles.get(teamGroup.teamId);

        if (!current || TEAM_ROLE_RANK[teamGroup.teamRole] > TEAM_ROLE_RANK[current]) {
          roles.set(teamGroup.teamId, teamGroup.teamRole);
        }
      }
    }

    const teams = [...roles]
      .filter(([teamId]) => teamName.has(teamId))
      .map(([teamId, role]) => ({ teamId, name: teamName.get(teamId) ?? '', role }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    return [
      {
        organisationId: member.organisationId,
        organisationRole,
        joinedAt: member.createdAt,
        teams,
      },
    ];
  });

  const ordered = sortUnitsByFirstTeam(memberships);
  const choice = record.revalleUnitChoice;
  const isCompany = isRevalleCompanyEmail(record.email, domains);

  const adminSavedAt = choice?.adminSavedAt ?? null;
  const attemptsView = attempts.map((attempt) => ({
    ...attempt,
    // v.32: com os times padrão, todo time existe em todas as unidades: as tentativas antigas são só histórico.
    resolved: standardNames !== null || !isAttemptPending(attempt.createdAt, adminSavedAt),
  }));
  const isSystemAdmin = record.roles.includes(Role.ADMIN);
  const chosenPrimary = choice?.primaryOrganisationId ?? null;
  const sentInvoicesOutsidePrimary =
    isSystemAdmin || !chosenPrimary
      ? 0
      : [...sentInvoicesByUnit].reduce(
          (total, [organisationId, count]) => total + (organisationId === chosenPrimary ? 0 : count),
          0,
        );
  const isFinanceMember = record.revalleFinanceMember !== null;
  const isAccountingMember = record.revalleAccountingMember !== null;

  const facts: PersonFacts = {
    isCompany,
    disabled: record.disabled,
    hasProfile: isFinanceMember || isAccountingMember,
    units: ordered,
    choice: choice
      ? {
          primaryOrganisationId: choice.primaryOrganisationId,
          noTeam: choice.noTeam,
          source: choice.source,
          confirmedAt: choice.confirmedAt,
          adminSavedAt,
          standardTeamChosenAt: choice.standardTeamChosenAt,
          managerRoleLostAt: choice.managerRoleLostAt,
        }
      : null,
    hr: hr ? { organisationId: hr.organisationId } : null,
    standardTeamNames: standardNames,
    attemptCount: attemptsView.filter((attempt) => !attempt.resolved).length,
    ownOnly: record.revalleVisibility?.ownOnly ?? false,
    v27At,
    sentInvoicesOutsidePrimary,
    ownerCheckPending: record.revalleOwnerCheck !== null,
    identityAlert: identityAlert !== null,
    emailConfirmed: record.emailVerified !== null,
  };

  const signup = buildSignupView(record, confirmationJobStatus);

  facts.confirmationEmailFailed = signup.email === 'FAILED';

  const primary = effectivePrimaryUnit(facts);
  const flags = personFlags(facts);

  const unitsView = ordered.map((unit) => ({
    organisationId: unit.organisationId,
    name: unitById.get(unit.organisationId)?.name ?? '',
    isPrimary: unit.organisationId === primary,
    administersUnit: unit.organisationRole !== 'MEMBER',
    isOwner: unitById.get(unit.organisationId)?.ownerUserId === record.id,
    teams: unit.teams,
  }));

  return {
    userId: record.id,
    name: record.name,
    email: record.email,
    disabled: record.disabled,
    isCompany,
    isSystemAdmin,
    primaryOrganisationId: primary,
    units: unitsView,
    isFinanceMember,
    isAccountingMember,
    isFormCreator: record.revalleFormCreator !== null,
    isHelpAiUser: record.revalleHelpAiUser !== null,
    scopeOrganisationIds: record.revalleUnitScopes
      .map((scope) => scope.organisationId)
      .filter((organisationId) => unitById.has(organisationId)),
    origin: {
      source: choice?.source ?? null,
      // v.32: a escolha do time padrão é a mais nova.
      confirmedAt: choice?.standardTeamChosenAt ?? choice?.confirmedAt ?? null,
      adminSavedAt,
    },
    standardTeamName: standardNames ? singleStandardTeam(ordered, standardNames) : null,
    hasChosen: !!choice?.confirmedAt || !!choice?.standardTeamChosenAt,
    setor: choice?.setor ?? null,
    noTeam: choice?.noTeam ?? false,
    // "Usar o do RH" (v.32: só a unidade) quando a unidade existe e ainda há diferença.
    hr: hr ? { ...hr, canApply: differsFromHr(facts) } : null,
    hasCpfLink,
    attempts: attemptsView,
    sentInvoicesOutsidePrimary,
    // v.52: "E-mail mudou de dono", aguardando a pessoa confirmar os dados.
    // v.53: canFlag segue a mesma regra do servidor (o botão some na conta do Patrimônio, de admin etc.).
    ownerCheck: {
      pending: record.revalleOwnerCheck !== null,
      flaggedAt: record.revalleOwnerCheck?.createdAt ?? null,
      canFlag: ownerFlagBlock({ email: record.email, roles: record.roles }) === null,
      expectedName: record.revalleOwnerCheck?.expectedName ?? null,
    },
    identityAlert,
    signup,
    flags,
  };
};

/**
 * A conta de serviço do Patrimônio (a mesma de "Organizar pelo RH") não é uma pessoa: fica fora da lista. Aberta pelo
 * id, aparece.
 */
const excludeServiceAccounts = (userId: number | undefined): Prisma.UserWhereInput => {
  const email = env('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL')?.trim();

  return userId === undefined && email ? { NOT: { email: insensitiveEquals(email) } } : {};
};

/**
 * Todas as contas (ou só uma, com `userId`), com as marcas. A lista filtra, busca e pagina em memória: são algumas
 * centenas de contas, e as marcas dependem do RH, que não está no banco do RevSign.
 */
/**
 * v.30: quantas notas cada pessoa enviou (não excluídas) em cada unidade, pelo time em que a nota está. Uma consulta só
 * para a lista inteira (ou para uma pessoa).
 */
const loadSentInvoicesByUnit = async (userId: number | undefined): Promise<Map<number, Map<string, number>>> => {
  const rows = await prisma.$queryRaw<{ userId: number; organisationId: string; count: number }[]>`
    SELECT e."userId" AS "userId", t."organisationId" AS "organisationId", count(*)::int AS count
    FROM "Envelope" e
    JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = e.id AND c."isInvoice" = 'YES'
    JOIN "Team" t ON t.id = e."teamId"
    JOIN "Organisation" o ON o.id = t."organisationId" AND o.type = 'ORGANISATION'
    JOIN "RevalleUnit" u ON u."organisationId" = o.id
    WHERE e."deletedAt" IS NULL AND e.type = 'DOCUMENT'
      ${userId === undefined ? Prisma.empty : Prisma.sql`AND e."userId" = ${userId}`}
    GROUP BY e."userId", t."organisationId"
  `;
  const byUser = new Map<number, Map<string, number>>();

  for (const row of rows) {
    const units = byUser.get(row.userId) ?? new Map<string, number>();

    units.set(row.organisationId, row.count);
    byUser.set(row.userId, units);
  }

  return byUser;
};

export const loadPeopleSnapshot = async ({ userId }: { userId?: number } = {}): Promise<PeopleSnapshot> => {
  const [units, records, attemptRows, v27At, sentInvoices, standard, identityAlerts] = await Promise.all([
    loadPeopleUnits(),
    prisma.user.findMany({ where: { id: userId, ...excludeServiceAccounts(userId) }, select: personSelect }),
    prisma.revalleUnitTeamAttempt.findMany({
      where: { userId },
      select: { userId: true, organisationId: true, setor: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    findV27At(),
    loadSentInvoicesByUnit(userId),
    loadStandardTeamList(),
    loadIdentityAlerts(),
  ]);
  const standardNames = standard.active ? standard.names : null;

  const hr = await loadPeopleHr(
    records.map((record) => ({ id: record.id, email: record.email })),
    units,
    standardNames,
  );
  const domains = getAllowedSignupDomains();

  const attemptsByUser = new Map<number, { organisationId: string; setor: string; createdAt: Date }[]>();

  for (const attempt of attemptRows) {
    const list = attemptsByUser.get(attempt.userId) ?? [];

    list.push({ organisationId: attempt.organisationId, setor: attempt.setor, createdAt: attempt.createdAt });
    attemptsByUser.set(attempt.userId, list);
  }

  // v.56: o estado do último job de confirmação de quem ainda não confirmou (uma consulta só).
  const confirmationJobs = await latestConfirmationJobStatuses(
    records.filter((record) => !record.emailVerified).map((record) => record.email),
  );

  const people = records.map((record) =>
    buildPerson({
      confirmationJobStatus: confirmationJobs.get(record.email.toLowerCase()),
      record,
      units,
      domains,
      hr: hr.byUser.get(record.id) ?? null,
      hasCpfLink: hr.linkedUserIds.has(record.id),
      attempts: attemptsByUser.get(record.id) ?? [],
      v27At,
      sentInvoicesByUnit: sentInvoices.get(record.id) ?? new Map(),
      standardNames,
      identityAlert: identityAlerts.get(record.id) ?? null,
    }),
  );

  return { units, people, hrAvailable: hr.hrAvailable, standard };
};
