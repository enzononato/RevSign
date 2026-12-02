import { prisma } from '@documenso/prisma';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams, standardTeamKey } from '../../../revalle/standard-teams';
import { isAdmin } from '../../../utils/is-admin';
import { revalleErrorCode } from '../error-code';
import { getUnitOrThrow } from './get-unit';
import { defaultUnitOrder } from './names';
import { withOrganizeLock } from './organize-lock';
import { loadStandardTeamList } from './standard-team-names';
import {
  assertTeamsEmptyInTx,
  createTeamInUnit,
  deleteEmptyTeamsInTx,
  getUnitTeamOrThrow,
  loadUnitTeamStats,
  normalizeTeamName,
} from './teams';

/**
 * REVALLE (v.32): os times padrão. A lista central (`RevalleStandardTeam`) vale para todas as unidades: criar, adicionar,
 * renomear e remover acontecem em todas de uma vez. O time de cada unidade é achado pelo nome (sem acento nem maiúsculas;
 * havendo dois, o de menor id).
 *
 * - "Criar os times padrão" cria o que falta em cada unidade e aproveita o time que já tem o nome (só acerta a grafia). A
 *   lista central é gravada por último: até lá nada muda para ninguém. Rodar de novo só faz o que falta.
 * - Tudo com a trava de "Organizar pelo RH" (`withOrganizeLock`): nenhum time some ou muda de nome enquanto documentos
 *   andam.
 * No log, só contagens e códigos.
 */

export const STANDARD_TEAMS_BUSY_CODE = 'REVALLE_STANDARD_TEAMS_BUSY';
export const STANDARD_TEAMS_NOT_CREATED_CODE = 'REVALLE_STANDARD_TEAMS_NOT_CREATED';
export const STANDARD_TEAM_EXISTS_CODE = 'REVALLE_STANDARD_TEAM_EXISTS';

type Unit = { id: string; name: string; ownerUserId: number };

const loadUnits = async (): Promise<Unit[]> => {
  const rows = await prisma.revalleUnit.findMany({
    select: { hrUnitName: true, organisation: { select: { id: true, name: true, ownerUserId: true } } },
  });

  return rows
    .map((row) => ({ ...row.organisation, hrUnitName: row.hrUnitName }))
    .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ id, name, ownerUserId }) => ({ id, name, ownerUserId }));
};

const busyError = () =>
  new AppError(STANDARD_TEAMS_BUSY_CODE, {
    message: 'Outra mudança de times ou de documentos está em andamento. Espere terminar e tente de novo.',
    statusCode: 409,
  });

/** Uma mudança de times por vez; ocupado: 409. */
export const withTeamsLock = async <T>(work: () => Promise<T>, logLabel: string): Promise<T> => {
  const result = await withOrganizeLock<{ value: T } | null>(async () => ({ value: await work() }), null, logLabel);

  if (!result) {
    throw busyError();
  }

  return result.value;
};

export type StandardTeamsOverview = {
  /** O admin já criou os times padrão. */
  active: boolean;
  /** Ativo e sem faltar nenhum time em unidade nenhuma. */
  complete: boolean;
  teams: {
    /** Null antes do clique. */
    id: string | null;
    name: string;
    /** Somados em todas as unidades. */
    memberCount: number;
    envelopeCount: number;
    apiTokenCount: number;
    webhookCount: number;
    folderCount: number;
    /** Unidades em que o time ainda não existe. */
    missingUnits: string[];
  }[];
  /** A prévia de "Criar os times padrão", por unidade. */
  units: { organisationId: string; name: string; createCount: number; reuseCount: number }[];
};

/** O bloco "Times padrão" e a prévia do botão. Só leitura. */
export const getStandardTeamsOverview = async (): Promise<StandardTeamsOverview> => {
  const [list, rows, units, stats] = await Promise.all([
    loadStandardTeamList(),
    prisma.revalleStandardTeam.findMany({ select: { id: true, nameKey: true } }),
    loadUnits(),
    loadUnitTeamStats(),
  ]);
  const idByKey = new Map(rows.map((row) => [row.nameKey, row.id]));
  const byUnit = units.map((unit) => ({
    unit,
    matches: matchStandardTeams(
      stats.filter((team) => team.organisationId === unit.id),
      list.names,
    ),
  }));

  const teams = list.names.map((name, index) => {
    const found = byUnit.flatMap(({ matches }) => matches[index].team ?? []);
    const total = (key: 'memberCount' | 'envelopeCount' | 'apiTokenCount' | 'webhookCount' | 'folderCount') =>
      found.reduce((sum, team) => sum + team[key], 0);

    return {
      id: idByKey.get(standardTeamKey(name)) ?? null,
      name,
      memberCount: total('memberCount'),
      envelopeCount: total('envelopeCount'),
      apiTokenCount: total('apiTokenCount'),
      webhookCount: total('webhookCount'),
      folderCount: total('folderCount'),
      missingUnits: byUnit.flatMap(({ unit, matches }) => (matches[index].team ? [] : [unit.name])),
    };
  });

  return {
    active: list.active,
    complete: list.active && units.length > 0 && teams.every((team) => team.missingUnits.length === 0),
    teams,
    units: byUnit.map(({ unit, matches }) => ({
      organisationId: unit.id,
      name: unit.name,
      createCount: matches.filter((match) => match.team === null).length,
      reuseCount: matches.filter((match) => match.team !== null).length,
    })),
  };
};

/** Cria na unidade os times da lista que faltam e acerta a grafia dos que já existem. */
const ensureTeamsInUnit = async (unit: Unit, names: readonly string[]) => {
  const teams = await prisma.team.findMany({
    where: { organisationId: unit.id },
    select: { id: true, name: true },
  });
  let created = 0;
  let reused = 0;

  for (const { name, team } of matchStandardTeams(teams, names)) {
    if (!team) {
      await createTeamInUnit(unit, name);
      created += 1;
      continue;
    }

    if (team.name !== name) {
      // Só o nome: o endereço (/t/...) continua o mesmo, para não quebrar links salvos.
      await prisma.team.update({ where: { id: team.id }, data: { name } });
    }

    reused += 1;
  }

  return { created, reused };
};

export type CreateStandardTeamsResult = {
  /** Outra mudança está em andamento: esta não fez nada. */
  busy: boolean;
  created: number;
  reused: number;
  /** Unidades em que algum time não pôde ser criado (clicar de novo tenta outra vez). */
  failedUnits: string[];
};

/**
 * "Criar os times padrão": cria o que falta em todas as unidades. Idempotente. Na primeira vez, a lista central é gravada
 * no fim; uma unidade que falhou fica em `failedUnits` e a tela "Suas unidades" só volta quando não faltar nenhuma.
 */
export const createStandardTeams = async ({ actorId }: { actorId: number }): Promise<CreateStandardTeamsResult> =>
  await withOrganizeLock<CreateStandardTeamsResult>(
    async () => {
      const [list, units] = await Promise.all([loadStandardTeamList(), loadUnits()]);

      if (units.length === 0) {
        throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'Crie as unidades primeiro.', statusCode: 400 });
      }

      const result: CreateStandardTeamsResult = { busy: false, created: 0, reused: 0, failedUnits: [] };

      for (const unit of units) {
        try {
          const { created, reused } = await ensureTeamsInUnit(unit, list.names);

          result.created += created;
          result.reused += reused;
        } catch (error) {
          console.error(`[revalle] Times padrão: uma unidade falhou (${revalleErrorCode(error)}).`);
          result.failedUnits.push(unit.name);
        }
      }

      if (!list.active && result.failedUnits.length < units.length) {
        await prisma.revalleStandardTeam.createMany({
          data: list.names.map((name, position) => ({
            name,
            nameKey: standardTeamKey(name),
            position,
            createdById: actorId,
          })),
          skipDuplicates: true,
        });
      }

      console.info(
        `[revalle] Times padrão: ${result.created} criados, ${result.reused} aproveitados, ${result.failedUnits.length} unidades com falha.`,
      );

      return result;
    },
    { busy: true, created: 0, reused: 0, failedUnits: [] },
    'Criar os times padrão',
  );

/** Uma unidade nova nasce com todos os times padrão (depois que o admin os criou). Devolve quantos criou. */
export const createStandardTeamsInUnit = async ({ organisationId }: { organisationId: string }): Promise<number> => {
  const list = await loadStandardTeamList();

  if (!list.active) {
    return 0;
  }

  return (await ensureTeamsInUnit(await getUnitOrThrow(organisationId), list.names)).created;
};

/** A lista central, ou 409 quando o admin ainda não criou os times padrão. */
export const requireActiveStandardTeams = async () => {
  const list = await loadStandardTeamList();

  if (!list.active) {
    throw new AppError(STANDARD_TEAMS_NOT_CREATED_CODE, {
      message: 'Crie os times padrão primeiro.',
      statusCode: 409,
    });
  }

  return list;
};

const teamExists = (name: string) =>
  new AppError(STANDARD_TEAM_EXISTS_CODE, { message: `Já existe o time padrão ${name}.`, statusCode: 409 });

const cleanNameOrThrow = (name: string) => {
  const clean = normalizeTeamName(name);

  if (!clean || !standardTeamKey(clean)) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Nome do time vazio.' });
  }

  return clean;
};

/** Adiciona um time à lista central e o cria (ou aproveita) em todas as unidades. A lista muda por último. */
export const addStandardTeam = async ({
  name,
  actorId,
}: {
  name: string;
  actorId: number;
}): Promise<{ created: number; reused: number }> => {
  const teamName = cleanNameOrThrow(name);

  return await withTeamsLock(async () => {
    const list = await requireActiveStandardTeams();

    if (list.names.some((item) => standardTeamKey(item) === standardTeamKey(teamName))) {
      throw teamExists(teamName);
    }

    const result = { created: 0, reused: 0 };

    for (const unit of await loadUnits()) {
      const { created, reused } = await ensureTeamsInUnit(unit, [teamName]);

      result.created += created;
      result.reused += reused;
    }

    const last = await prisma.revalleStandardTeam.aggregate({ _max: { position: true } });

    await prisma.revalleStandardTeam.create({
      data: {
        name: teamName,
        nameKey: standardTeamKey(teamName),
        position: (last._max.position ?? -1) + 1,
        createdById: actorId,
      },
    });

    return result;
  }, 'Adicionar time padrão');
};

const getStandardTeamOrThrow = async (id: string) => {
  const row = await prisma.revalleStandardTeam.findUnique({ where: { id } });

  if (!row) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Time padrão não encontrado.' });
  }

  return row;
};

/** Os times de todas as unidades com o nome do time padrão (um por unidade). */
const findTeamsOfStandard = async (name: string) => {
  const teams = await prisma.team.findMany({
    where: { organisation: { revalleUnit: { isNot: null } } },
    select: { id: true, name: true, organisationId: true, organisation: { select: { name: true } } },
  });
  const organisationIds = [...new Set(teams.map((team) => team.organisationId))];
  const matched = organisationIds.flatMap(
    (organisationId) =>
      matchStandardTeams(
        teams.filter((team) => team.organisationId === organisationId),
        [name],
      )[0].team ?? [],
  );

  return { teams, matched };
};

/**
 * Renomeia o time padrão em todas as unidades, na lista central e no setor gravado das pessoas, numa transação. Recusa
 * quando outro time (padrão ou antigo) de alguma unidade já tem o nome novo. Os endereços dos times não mudam.
 */
export const renameStandardTeam = async ({ id, name }: { id: string; name: string }): Promise<void> => {
  const teamName = cleanNameOrThrow(name);
  const key = standardTeamKey(teamName);

  await withTeamsLock(async () => {
    const row = await getStandardTeamOrThrow(id);
    const { teams, matched } = await findTeamsOfStandard(row.name);
    const ownIds = new Set(matched.map((team) => team.id));

    const other = await prisma.revalleStandardTeam.findFirst({ where: { nameKey: key, id: { not: id } } });

    if (other) {
      throw teamExists(other.name);
    }

    const taken =
      key === row.nameKey
        ? undefined
        : teams.find((team) => !ownIds.has(team.id) && standardTeamKey(team.name) === key);

    if (taken) {
      const message = `A unidade ${taken.organisation.name} já tem um time antigo com esse nome. Junte-o num time padrão antes.`;

      throw new AppError('REVALLE_TEAM_EXISTS', { message, userMessage: message, statusCode: 409 });
    }

    const choices = await prisma.revalleUnitChoice.findMany({
      where: { setor: { not: null } },
      distinct: ['setor'],
      select: { setor: true },
    });
    const oldSetores = choices.flatMap((choice) =>
      choice.setor && standardTeamKey(choice.setor) === row.nameKey ? [choice.setor] : [],
    );

    await prisma.$transaction([
      prisma.revalleStandardTeam.update({ where: { id }, data: { name: teamName, nameKey: key } }),
      prisma.team.updateMany({ where: { id: { in: [...ownIds] } }, data: { name: teamName } }),
      prisma.revalleUnitChoice.updateMany({ where: { setor: { in: oldSetores } }, data: { setor: teamName } }),
    ]);
  }, 'Renomear time padrão');
};

/** Remove o time padrão de todas as unidades e da lista. Só sem pessoas, documentos e tokens em todas (senão 409). */
export const removeStandardTeam = async ({ id }: { id: string }): Promise<void> => {
  await withTeamsLock(async () => {
    const row = await getStandardTeamOrThrow(id);
    const { matched } = await findTeamsOfStandard(row.name);

    if ((await prisma.revalleStandardTeam.count()) === 1) {
      throw new AppError('REVALLE_STANDARD_TEAM_LAST', {
        message: 'A lista precisa de pelo menos um time padrão.',
        statusCode: 409,
      });
    }

    await prisma.$transaction(
      async (tx) => {
        await deleteEmptyTeamsInTx(
          tx,
          matched.map((team) => team.id),
        );
        await tx.revalleStandardTeam.delete({ where: { id } });
      },
      { timeout: 30_000 },
    );
  }, 'Remover time padrão');
};

/** Remove um time antigo vazio (sem pessoas, documentos, modelos nem token de API). O time padrão sai pela lista central. */
export const deleteOldTeam = async ({ teamId }: { teamId: number }): Promise<void> => {
  const team = await getUnitTeamOrThrow(teamId);

  await withTeamsLock(async () => {
    if (await isStandardTeam(team.id)) {
      throw new AppError('REVALLE_STANDARD_TEAM', {
        message: 'Time padrão sai pela lista "Times padrão", em todas as unidades.',
        statusCode: 409,
      });
    }

    await prisma.$transaction(async (tx) => await deleteEmptyTeamsInTx(tx, [team.id]), { timeout: 30_000 });
  }, 'Remover time antigo');
};

/** O time da unidade é um dos padrão? (Só depois que o admin os criou.) */
export const isStandardTeam = async (teamId: number): Promise<boolean> => {
  const list = await loadStandardTeamList();

  if (!list.active) {
    return false;
  }

  const team = await prisma.team.findFirst({
    where: { id: teamId, organisation: { revalleUnit: { isNot: null } } },
    select: { organisation: { select: { teams: { select: { id: true, name: true } } } } },
  });

  return (
    team !== null && matchStandardTeams(team.organisation.teams, list.names).some((match) => match.team?.id === teamId)
  );
};

const loadUnitTeam = async (teamId: number) =>
  await prisma.team.findFirst({
    where: { id: teamId, organisation: { revalleUnit: { isNot: null } } },
    select: { id: true, name: true, url: true, organisationId: true },
  });

const forbidden = (message: string) =>
  new AppError(AppErrorCode.FORBIDDEN, { message, userMessage: message, statusCode: 403 });

const assertSystemAdmin = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (!user || !isAdmin(user)) {
    throw forbidden('Nas unidades, só o administrador do sistema cria, renomeia ou exclui times. Fale com o TI.');
  }
};

/**
 * REVALLE (v.32): numa unidade, criar, renomear (nome ou endereço) e excluir time pelas rotas do upstream é só do admin do
 * sistema. O nome de um time padrão só muda na lista central; e nenhum outro time pode ganhar um nome da lista (o time padrão é
 * achado pelo nome: um time antigo renomeado tomaria o lugar dele). Fora das unidades, segue o upstream.
 */
export const assertUnitTeamNameChange = async ({
  userId,
  teamId,
  name,
  url,
}: {
  userId: number;
  teamId: number;
  name?: string;
  url?: string;
}): Promise<void> => {
  const team = await loadUnitTeam(teamId);
  const isNameChange = name !== undefined && name !== team?.name;

  if (!team || (!isNameChange && (url === undefined || url === team.url))) {
    return;
  }

  await assertSystemAdmin(userId);

  if (!isNameChange) {
    return;
  }

  if (await isStandardTeam(teamId)) {
    throw forbidden('Time padrão: renomeie em Unidades e times (vale em todas as unidades).');
  }

  await assertNameOutsideList(name);
};

const assertNameOutsideList = async (name: string | undefined) => {
  const list = await loadStandardTeamList();

  // Também antes do clique: os 14 nomes de partida são aproveitados pelo botão.
  if (findStandardTeamName(name, list.names)) {
    throw forbidden('Esse nome é de um time padrão. Use "Times padrão" em Unidades e times.');
  }
};

export const assertUnitTeamCreate = async ({
  userId,
  organisationId,
  name,
}: {
  userId: number;
  organisationId: string;
  name: string;
}): Promise<void> => {
  if ((await prisma.revalleUnit.count({ where: { organisationId } })) === 0) {
    return;
  }

  await assertSystemAdmin(userId);
  await assertNameOutsideList(name);
};

/**
 * "Excluir time" do upstream numa unidade: só o admin do sistema, e pela mesma regra de Unidades e times (time antigo e
 * vazio), nunca a exclusão com os documentos nem a transferência em massa. Devolve false fora das unidades (segue o upstream).
 */
export const deleteUnitTeamFromUpstream = async ({
  userId,
  teamId,
}: {
  userId: number;
  teamId: number;
}): Promise<boolean> => {
  if (!(await loadUnitTeam(teamId))) {
    return false;
  }

  await assertSystemAdmin(userId);
  await deleteOldTeam({ teamId });

  return true;
};

/**
 * Excluir a organização de uma unidade (configurações da organização, painel do admin, exclusão da conta do dono) só com
 * todos os times dela sem documentos, modelos, pastas, tokens e webhooks (409). Devolve os ids dos times de unidade (vazio:
 * organização comum, segue o upstream); quem apaga confere de novo na transação (`assertTeamsEmptyInTx`).
 */
export const assertUnitOrganisationsRemovable = async (organisationIds: string[]): Promise<number[]> => {
  const teams = await prisma.team.findMany({
    where: { organisationId: { in: organisationIds }, organisation: { revalleUnit: { isNot: null } } },
    select: { id: true },
  });

  await prisma.$transaction(
    async (tx) =>
      await assertTeamsEmptyInTx(
        tx,
        teams.map((team) => team.id),
      ),
  );

  return teams.map((team) => team.id);
};
