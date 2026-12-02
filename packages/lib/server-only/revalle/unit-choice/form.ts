import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, RevalleUnitChoiceSource } from '@prisma/client';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { normalizeCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { findStandardTeamName } from '../../../revalle/standard-teams';
import { distinctSetores, matchSetor, type UnitChoiceUnit, unitHasSetorTeam } from '../../../revalle/unit-choice';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { defaultUnitOrder, resolveHrSetorTeamName, teamNameFromHrSetor } from '../units/names';
import { matchUnitForHr, pickHrRecord } from '../units/organize-by-hr-plan';
import { loadStandardTeamList, type StandardTeamList } from '../units/standard-team-names';

/**
 * REVALLE (v.27, Task 3): o que a tela "Suas unidades" precisa. Nada de nome, e-mail ou CPF em log: só códigos.
 *
 * Preenchimento, nesta ordem (regra 2 da passagem: o RH não desfaz o que o TI fez):
 * 1. o que a pessoa já tem: unidades em que já está, mais a escolha do TI (ADMIN) ou do "Organizar pelo RH" (HR_SYNC);
 * 2. senão, o RH (vínculo de CPF → unidade e setor), com o casamento de nomes da v.26;
 * 3. senão, vazio (a pessoa escolhe).
 */

export type UnitChoiceFormUnit = UnitChoiceUnit & {
  /** A pessoa já é da organização (com ou sem time). */
  isMember: boolean;
  /** Times da pessoa nesta unidade (para a leitura no perfil e o aviso "já está"). */
  currentTeamNames: string[];
  /** Tem o time do setor preenchido. */
  hasSetorTeam: boolean;
};

export type UnitChoiceForm = {
  /** Conta de e-mail da empresa. As de fora não passam pela tela (o resto vem vazio). */
  isCompanyAccount: boolean;
  /** v.32: o admin já criou os times padrão. O "setor" é um deles, obrigatório, e vale em todas as unidades. */
  standardTeams: boolean;
  confirmedAt: Date | null;
  source: RevalleUnitChoiceSource | null;
  /** De onde veio o preenchimento. */
  prefillFrom: 'CURRENT' | 'HR' | 'NONE';
  /** false: a base do RH não respondeu (a pessoa escolhe; nada é mostrado como vindo do RH). */
  hrAvailable: boolean;
  primaryOrganisationId: string | null;
  setor: string | null;
  noTeam: boolean;
  /** Unidades marcadas (inclui a principal). */
  organisationIds: string[];
  units: UnitChoiceFormUnit[];
  setores: string[];
  isFinance: boolean;
  isAccounting: boolean;
  /** Unidades cujas notas a pessoa já acompanha (Financeiro/Contabilidade). */
  coverageOrganisationIds: string[];
};

export type UnitChoiceContextUnit = UnitChoiceUnit & {
  /** Nome da unidade na base do RH (casamento da v.26). */
  hrUnitName: string;
  isMember: boolean;
  teams: { id: number; name: string }[];
  /** Times da pessoa nesta unidade, em ordem de id. */
  currentTeams: { id: number; name: string }[];
};

export type UnitChoiceContext = {
  user: { id: number; email: string; disabled: boolean };
  isCompanyAccount: boolean;
  standard: StandardTeamList;
  choice: {
    primaryOrganisationId: string | null;
    setor: string | null;
    noTeam: boolean;
    source: RevalleUnitChoiceSource;
    confirmedAt: Date | null;
    standardTeamChosenAt: Date | null;
  } | null;
  units: UnitChoiceContextUnit[];
  setores: string[];
  isFinance: boolean;
  isAccounting: boolean;
  coverageOrganisationIds: string[];
};

/** Unidades (com times), a escolha atual, os times e as unidades da pessoa, os perfis e o que ela já acompanha. */
export const loadUnitChoiceContext = async (userId: number): Promise<UnitChoiceContext> => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      disabled: true,
      revalleUnitChoice: {
        select: {
          primaryOrganisationId: true,
          setor: true,
          noTeam: true,
          source: true,
          confirmedAt: true,
          standardTeamChosenAt: true,
        },
      },
      revalleFinanceMember: { select: { userId: true } },
      revalleAccountingMember: { select: { userId: true } },
      revalleUnitScopes: { select: { organisationId: true } },
    },
  });

  const [units, myTeams, myOrgs, standard] = await Promise.all([
    prisma.revalleUnit.findMany({
      select: {
        organisationId: true,
        hrUnitName: true,
        organisation: { select: { name: true, teams: { select: { id: true, name: true, url: true } } } },
      },
    }),
    // v.32: só os times em que a pessoa foi posta (quem administra a unidade alcança todos, mas não está em nenhum deles).
    prisma.team.findMany({
      where: {
        organisation: { revalleUnit: { isNot: null } },
        teamGroups: {
          some: {
            organisationGroup: {
              type: OrganisationGroupType.INTERNAL_TEAM,
              organisationGroupMembers: { some: { organisationMember: { userId } } },
            },
          },
        },
      },
      select: { id: true },
    }),
    prisma.organisationMember.findMany({
      where: { userId, organisation: { revalleUnit: { isNot: null } } },
      select: { organisationId: true },
    }),
    loadStandardTeamList(),
  ]);

  const myTeamIds = new Set(myTeams.map((team) => team.id));
  const myOrgIds = new Set(myOrgs.map((row) => row.organisationId));

  const contextUnits = units
    .map((unit) => {
      const teams = unit.organisation.teams
        .filter((team) => !isCollaboratorContractTeamUrl(team.url))
        .sort((a, b) => a.id - b.id)
        .map((team) => ({ id: team.id, name: team.name }));
      const currentTeams = teams.filter((team) => myTeamIds.has(team.id));

      return {
        organisationId: unit.organisationId,
        name: unit.organisation.name,
        hrUnitName: unit.hrUnitName,
        teams,
        teamNames: teams.map((team) => team.name),
        currentTeams,
        inTeam: currentTeams.length > 0,
        isMember: myOrgIds.has(unit.organisationId),
      };
    })
    .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'));

  const unitIds = new Set(contextUnits.map((unit) => unit.organisationId));

  return {
    user: { id: user.id, email: user.email, disabled: user.disabled },
    isCompanyAccount: isRevalleCompanyEmail(user.email, getAllowedSignupDomains()),
    standard,
    choice: user.revalleUnitChoice,
    units: contextUnits,
    setores: standard.active ? standard.names : distinctSetores(contextUnits.flatMap((unit) => unit.teamNames)),
    isFinance: user.revalleFinanceMember !== null,
    isAccounting: user.revalleAccountingMember !== null,
    coverageOrganisationIds: user.revalleUnitScopes
      .map((scope) => scope.organisationId)
      .filter((organisationId) => unitIds.has(organisationId)),
  };
};

type HrLookup =
  | { status: 'FOUND'; unidade: string | null; setor: string | null }
  | { status: 'NO_LINK' | 'NOT_FOUND' }
  | { status: 'UNAVAILABLE' };

/** Unidade e setor do RH da pessoa, pelo vínculo de CPF do e-mail (só leitura). Base fora do ar: `UNAVAILABLE`. */
const lookupHr = async (email: string): Promise<HrLookup> => {
  const link = await prisma.revalleEmailLink.findUnique({ where: { email: normalizeEmail(email) } });

  if (!link) {
    return { status: 'NO_LINK' };
  }

  try {
    const repository = getColaboradoresRepository();

    if (!repository) {
      return { status: 'UNAVAILABLE' };
    }

    const rows = await repository.findManyByCpf([normalizeCpf(link.cpf)]);
    const record = pickHrRecord(
      rows.map((row) => ({ unidade: row.unidade, setor: row.setor, situacao: row.situacao })),
    );

    return record ? { status: 'FOUND', unidade: record.unidade, setor: record.setor } : { status: 'NOT_FOUND' };
  } catch (error) {
    console.error(`[revalle] Suas unidades: base do RH indisponível (${revalleErrorCode(error)}).`);

    return { status: 'UNAVAILABLE' };
  }
};

/** A unidade do RevSign da unidade do RH, ou null. */
const hrUnitOf = (hr: HrLookup, units: UnitChoiceContextUnit[]) =>
  hr.status === 'FOUND' && hr.unidade ? matchUnitForHr(hr.unidade, units) : null;

/** v.32: o time padrão com o nome do setor do RH (sem o código da unidade no fim), ou null. */
const hrStandardTeamName = (hr: HrLookup, units: UnitChoiceContextUnit[], standardNames: string[]): string | null =>
  hr.status === 'FOUND' && hr.setor
    ? findStandardTeamName(teamNameFromHrSetor(hr.setor, hrUnitOf(hr, units)?.hrUnitName ?? hr.unidade), standardNames)
    : null;

/** Tela "Suas unidades": o que mostrar e o preenchimento (ver o topo do arquivo). */
export const getUnitChoiceForm = async (userId: number): Promise<UnitChoiceForm> => {
  const context = await loadUnitChoiceContext(userId);
  const { choice, units, setores } = context;
  // Uma consulta ao RH por carga da tela (fora do ar, cada uma esperaria o tempo-limite).
  let hrLookup: Promise<HrLookup> | null = null;
  const getHr = async () => {
    hrLookup ??= lookupHr(context.user.email);

    return await hrLookup;
  };

  const toForm = ({
    prefillFrom,
    hrAvailable,
    primaryOrganisationId,
    setor,
    noTeam,
    organisationIds,
  }: Pick<
    UnitChoiceForm,
    'prefillFrom' | 'hrAvailable' | 'primaryOrganisationId' | 'setor' | 'noTeam' | 'organisationIds'
  >): UnitChoiceForm => ({
    isCompanyAccount: context.isCompanyAccount,
    standardTeams: context.standard.active,
    confirmedAt: choice?.confirmedAt ?? null,
    source: choice?.source ?? null,
    prefillFrom,
    hrAvailable,
    primaryOrganisationId,
    setor,
    noTeam,
    organisationIds,
    units: units.map((unit) => ({
      organisationId: unit.organisationId,
      name: unit.name,
      teamNames: unit.teamNames,
      inTeam: unit.inTeam,
      isMember: unit.isMember,
      currentTeamNames: unit.currentTeams.map((team) => team.name),
      hasSetorTeam: unitHasSetorTeam(unit, setor),
    })),
    setores,
    isFinance: context.isFinance,
    isAccounting: context.isAccounting,
    coverageOrganisationIds: context.coverageOrganisationIds,
  });

  if (!context.isCompanyAccount) {
    return toForm({
      prefillFrom: 'NONE',
      hrAvailable: false,
      primaryOrganisationId: null,
      setor: null,
      noTeam: false,
      organisationIds: [],
    });
  }

  const unitIds = new Set(units.map((unit) => unit.organisationId));
  const choicePrimary =
    choice?.primaryOrganisationId && unitIds.has(choice.primaryOrganisationId) ? choice.primaryOrganisationId : null;
  const placedBySomeoneElse =
    choicePrimary !== null &&
    (choice?.source === RevalleUnitChoiceSource.ADMIN || choice?.source === RevalleUnitChoiceSource.HR_SYNC);

  // Unidades da pessoa: as com time na ordem do time de menor id, depois as sem time.
  const memberUnits = units
    .filter((unit) => unit.isMember || unit.inTeam)
    .sort((a, b) => (a.currentTeams[0]?.id ?? Infinity) - (b.currentTeams[0]?.id ?? Infinity));

  // 1. O que a pessoa já tem (e a escolha do TI ou do RH).
  if (memberUnits.length > 0 || placedBySomeoneElse || (choice?.confirmedAt && choicePrimary)) {
    let primary = choicePrimary;
    let hrAvailable = false;

    if (!primary && memberUnits.length === 1) {
      primary = memberUnits[0].organisationId;
    }

    if (!primary) {
      // Regra 4 da passagem: a do RH, se estiver entre elas; senão, a primeira.
      const hr = await getHr();
      const hrUnit = hrUnitOf(hr, units);

      hrAvailable = hr.status !== 'UNAVAILABLE';
      primary =
        hrUnit && memberUnits.some((unit) => unit.organisationId === hrUnit.organisationId)
          ? hrUnit.organisationId
          : (memberUnits[0]?.organisationId ?? null);
    }

    const primaryUnit = units.find((unit) => unit.organisationId === primary);

    // v.32: o time padrão em que o TI a colocou; senão, o setor do RH quando tem o nome de um time padrão; senão, vazio.
    if (context.standard.active) {
      const placed =
        (primaryUnit?.currentTeams ?? [])
          .map((team) => findStandardTeamName(team.name, setores))
          .find((name) => name !== null) ?? null;

      return toForm({
        prefillFrom: 'CURRENT',
        hrAvailable,
        primaryOrganisationId: primary,
        setor: placed ?? hrStandardTeamName(await getHr(), units, setores),
        noTeam: false,
        organisationIds: [...new Set([primary, ...memberUnits.map((unit) => unit.organisationId)])].filter(
          (id): id is string => id !== null,
        ),
      });
    }

    // REVALLE (v.28): o setor gravado pode ter vindo do RH com o sufixo do código ("ESTAGIO - JZ"): vale o time da
    // unidade principal pela mesma regra do servidor (`resolveHrSetorTeamName`).
    const setor =
      matchSetor(choice?.setor, setores) ??
      (primaryUnit
        ? matchSetor(resolveHrSetorTeamName(choice?.setor, primaryUnit.teamNames, primaryUnit.hrUnitName), setores)
        : null) ??
      (primaryUnit?.currentTeams[0] ? matchSetor(primaryUnit.currentTeams[0].name, setores) : null);

    return toForm({
      prefillFrom: 'CURRENT',
      hrAvailable,
      primaryOrganisationId: primary,
      setor,
      noTeam: choice?.noTeam ?? false,
      organisationIds: [...new Set([primary, ...memberUnits.map((unit) => unit.organisationId)])].filter(
        (id): id is string => id !== null,
      ),
    });
  }

  // 2. O RH.
  const hr = await getHr();
  const hrUnit = hrUnitOf(hr, units);

  if (hr.status === 'FOUND' && hrUnit) {
    return toForm({
      prefillFrom: 'HR',
      hrAvailable: true,
      primaryOrganisationId: hrUnit.organisationId,
      // REVALLE (v.28): o time da unidade do RH para o setor do RH (sem o sufixo do código dos dois lados; a mesma regra
      // de "Organizar pelo RH" e Pessoas).
      setor: context.standard.active
        ? hrStandardTeamName(hr, units, setores)
        : matchSetor(resolveHrSetorTeamName(hr.setor, hrUnit.teamNames, hrUnit.hrUnitName), setores),
      noTeam: false,
      organisationIds: [hrUnit.organisationId],
    });
  }

  // 3. Vazio.
  return toForm({
    prefillFrom: 'NONE',
    hrAvailable: hr.status !== 'UNAVAILABLE',
    primaryOrganisationId: null,
    setor: null,
    noTeam: false,
    organisationIds: [],
  });
};
