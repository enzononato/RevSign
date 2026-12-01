import { prisma } from '@documenso/prisma';
import { OrganisationType, Prisma } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { INTERNAL_CLAIM_ID } from '../../../types/subscription';
import { createOrganisation } from '../../organisation/create-organisation';
import { getSubscriptionClaim } from '../../subscription/get-subscription-claim';
import { getColaboradoresRepository, type UnidadeSituacaoCount } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { getUnitOrThrow } from './get-unit';
import { defaultUnitOrder, foldName, missingDefaultUnitNames, REVALLE_DEFAULT_UNITS, summarizeHrUnits } from './names';
import { createTeamsFromHrForUnits, loadHrUnidadeSetores } from './teams';

export const UNIT_NAME_MAX = 80;

export type UnitListRow = {
  organisationId: string;
  name: string;
  hrUnitName: string;
  teamCount: number;
  memberCount: number;
  createdAt: Date;
};

/** Lista das unidades (nome, times e pessoas), na ordem das 7 e depois por nome. */
export const listUnits = async (): Promise<UnitListRow[]> => {
  const units = await prisma.revalleUnit.findMany({
    select: {
      hrUnitName: true,
      createdAt: true,
      organisation: {
        select: { id: true, name: true, _count: { select: { teams: true, members: true } } },
      },
    },
  });

  return units
    .map((unit) => ({
      organisationId: unit.organisation.id,
      name: unit.organisation.name,
      hrUnitName: unit.hrUnitName,
      teamCount: unit.organisation._count.teams,
      memberCount: unit.organisation._count.members,
      createdAt: unit.createdAt,
    }))
    .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'));
};

/**
 * Uma das 7 unidades já existe? Pela chave do RH ou (v.28) pelo nome da unidade: depois que o TI liga a unidade ao
 * código do RH ("Juazeiro" → "RV-JZ"), "Criar as que faltam" não pode criar outra "Juazeiro".
 */
const findDefaultUnit = async (name: string) => {
  const units = await prisma.revalleUnit.findMany({
    select: { organisationId: true, hrUnitName: true, organisation: { select: { name: true } } },
  });
  const key = foldName(name);

  return (
    units.find((unit) => foldName(unit.hrUnitName) === key) ??
    units.find((unit) => foldName(unit.organisation.name) === key) ??
    null
  );
};

/** Quais das 7 unidades ainda não existem (pela chave do RH ou pelo nome, sem acento nem maiúsculas). */
export const findMissingDefaultUnits = async (): Promise<string[]> => {
  const existing = await prisma.revalleUnit.findMany({
    select: { hrUnitName: true, organisation: { select: { name: true } } },
  });
  return missingDefaultUnitNames(
    existing.map((unit) => ({ name: unit.organisation.name, hrUnitName: unit.hrUnitName })),
  );
};

type Tx = Prisma.TransactionClient;

// REVALLE (v.28): a chave do RH é única sem acento nem maiúsculas (o índice do banco só pega a grafia exata). Toda
// gravação da chave pega esta trava antes de conferir, para dois pedidos ao mesmo tempo não gravarem "RV-JZ" e "rv-jz".
const lockHrUnitNames = async (tx: Tx) => {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('revalle-unit-hr-name'))`;
};

/** A unidade que já usa a chave do RH (sem acento nem maiúsculas), fora `exceptOrganisationId`. */
const findUnitByHrName = async (
  hrUnitName: string,
  { tx = prisma, exceptOrganisationId }: { tx?: Tx; exceptOrganisationId?: string } = {},
) => {
  const units = await tx.revalleUnit.findMany({
    where: exceptOrganisationId ? { organisationId: { not: exceptOrganisationId } } : undefined,
    select: { organisationId: true, hrUnitName: true, organisation: { select: { name: true } } },
  });

  return units.find((unit) => foldName(unit.hrUnitName) === foldName(hrUnitName)) ?? null;
};

/**
 * Cria a organização pelo helper do upstream (grupos de papéis, configurações e claim iguais aos de qualquer
 * organização; o admin que cria vira o dono) e marca como unidade. A chave do RH é única: duas unidades com o mesmo
 * nome do RH, ou dois cliques ao mesmo tempo, não criam duas.
 */
export const createUnit = async ({
  name,
  hrUnitName,
  actorId,
}: {
  name: string;
  hrUnitName?: string;
  actorId: number;
}): Promise<{ organisationId: string }> => {
  const displayName = name.replace(/\s+/g, ' ').trim();
  const hrKey = (hrUnitName ?? displayName).replace(/\s+/g, ' ').trim();

  if (!displayName || !hrKey) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Nome da unidade vazio.' });
  }

  if (await findUnitByHrName(hrKey)) {
    throw new AppError('REVALLE_UNIT_EXISTS', { message: 'Unidade já existe.', statusCode: 409 });
  }

  const claim = await getSubscriptionClaim(INTERNAL_CLAIM_ID.FREE);

  const organisation = await createOrganisation({
    userId: actorId,
    name: displayName,
    type: OrganisationType.ORGANISATION,
    claim,
  });

  try {
    await prisma.$transaction(async (tx) => {
      await lockHrUnitNames(tx);

      if (await findUnitByHrName(hrKey, { tx })) {
        throw new AppError('REVALLE_UNIT_EXISTS', { message: 'Unidade já existe.', statusCode: 409 });
      }

      await tx.revalleUnit.create({ data: { organisationId: organisation.id, hrUnitName: hrKey } });
    });
  } catch (error) {
    // Outro pedido marcou a mesma chave do RH no meio: desfaz a organização recém-criada (ainda vazia), com as linhas de
    // configuração, claim e portal que `createOrganisation` criou junto.
    await prisma
      .$transaction([
        prisma.organisation.delete({ where: { id: organisation.id } }),
        prisma.organisationGlobalSettings.deleteMany({ where: { id: organisation.organisationGlobalSettingsId } }),
        prisma.organisationClaim.deleteMany({ where: { id: organisation.organisationClaimId } }),
        prisma.organisationAuthenticationPortal.deleteMany({
          where: { id: organisation.organisationAuthenticationPortalId },
        }),
      ])
      .catch(() => undefined);

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError('REVALLE_UNIT_EXISTS', { message: 'Unidade já existe.', statusCode: 409 });
    }

    throw error;
  }

  return { organisationId: organisation.id };
};

/**
 * "Criar as 7 unidades": cria as que faltam (idempotente pela chave do RH) e, em todas as 7, os times dos setores do RH
 * que ainda não existem. Base do RH fora do ar: as unidades nascem sem times e o botão pode ser usado de novo depois.
 */
export const createDefaultUnits = async ({ actorId }: { actorId: number }) => {
  const created: string[] = [];
  const existing: string[] = [];
  const organisationIds: string[] = [];

  for (const name of REVALLE_DEFAULT_UNITS) {
    const found = await findDefaultUnit(name);

    if (found) {
      existing.push(name);
      organisationIds.push(found.organisationId);
      continue;
    }

    try {
      const { organisationId } = await createUnit({ name, hrUnitName: name, actorId });

      created.push(name);
      organisationIds.push(organisationId);
    } catch (error) {
      if (error instanceof AppError && error.code === 'REVALLE_UNIT_EXISTS') {
        const raced = await findDefaultUnit(name);

        existing.push(name);

        if (raced) {
          organisationIds.push(raced.organisationId);
        }

        continue;
      }

      throw error;
    }
  }

  const pairs = await loadHrUnidadeSetores();
  const teams = pairs ? await createTeamsFromHrForUnits({ organisationIds, pairs }) : { created: 0 };

  return { created, existing, teamsCreated: teams.created, hrAvailable: pairs !== null };
};

/** Renomeia a unidade (só o nome da organização; a chave do RH e o escopo do Financeiro seguem o id). */
export const renameUnit = async ({ organisationId, name }: { organisationId: string; name: string }) => {
  await getUnitOrThrow(organisationId);

  const displayName = name.replace(/\s+/g, ' ').trim();

  if (!displayName) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Nome da unidade vazio.' });
  }

  await prisma.organisation.update({ where: { id: organisationId }, data: { name: displayName } });
};

export const HR_UNIT_IN_USE_CODE = 'REVALLE_HR_UNIT_IN_USE';

export type HrUnitOption = {
  /** Como está na base do RH (ex.: "RV-JZ"). */
  unidade: string;
  /** Pessoas ativas (afastado conta). */
  activePeople: number;
  /** A unidade do RevSign que já usa este valor (null: livre). */
  usedBy: { organisationId: string; name: string } | null;
};

/**
 * REVALLE (v.28): a lista "Unidade no RH": as unidades distintas da base do RH (só leitura) com a contagem de pessoas
 * ativas, e qual unidade do RevSign já usa cada uma. Base não configurada ou fora do ar: `hrAvailable: false` (a tela
 * mostra um campo de texto livre). Sem dado pessoal; no log, só o código do erro.
 */
export const listHrUnitOptions = async (): Promise<{ hrAvailable: boolean; options: HrUnitOption[] }> => {
  let rows: UnidadeSituacaoCount[];

  try {
    const repository = getColaboradoresRepository();

    if (!repository) {
      return { hrAvailable: false, options: [] };
    }

    rows = await repository.countByUnidadeSituacao();
  } catch (error) {
    console.error(`[revalle] Unidades: base do RH indisponível (${revalleErrorCode(error)}).`);

    return { hrAvailable: false, options: [] };
  }

  const units = await prisma.revalleUnit.findMany({
    select: { organisationId: true, hrUnitName: true, organisation: { select: { name: true } } },
  });

  const options = summarizeHrUnits(rows).map((summary) => {
    const used = units.find((unit) => foldName(unit.hrUnitName) === foldName(summary.unidade));

    return {
      ...summary,
      usedBy: used ? { organisationId: used.organisationId, name: used.organisation.name } : null,
    };
  });

  return { hrAvailable: true, options };
};

const hrUnitInUse = (unitName: string) =>
  new AppError(HR_UNIT_IN_USE_CODE, {
    message: `A unidade ${unitName} já usa essa Unidade no RH.`,
    userMessage: `A unidade ${unitName} já usa essa Unidade no RH.`,
    statusCode: 409,
  });

/**
 * REVALLE (v.28): troca a "Unidade no RH" (`RevalleUnit.hrUnitName`) da unidade. Única (sem acento nem maiúsculas):
 * se outra unidade já usa, recusa (409 `REVALLE_HR_UNIT_IN_USE`). Os times que já existem ficam como estão; os do RH
 * vêm pelo "Criar times a partir dos setores do RH".
 */
export const setUnitHrName = async ({ organisationId, hrUnitName }: { organisationId: string; hrUnitName: string }) => {
  const unit = await getUnitOrThrow(organisationId);
  const hrKey = hrUnitName.replace(/\s+/g, ' ').trim();

  if (!hrKey) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Unidade no RH vazia.' });
  }

  if (hrKey === unit.hrUnitName) {
    // Mesmo valor: nada a gravar (mas recusa se outra unidade usar a mesma chave com outra grafia).
    const taken = await findUnitByHrName(hrKey, { exceptOrganisationId: organisationId });

    if (taken) {
      throw hrUnitInUse(taken.organisation.name);
    }

    return;
  }

  try {
    // Conferir e gravar dentro da mesma trava (ver `lockHrUnitNames`).
    await prisma.$transaction(async (tx) => {
      await lockHrUnitNames(tx);

      const taken = await findUnitByHrName(hrKey, { tx, exceptOrganisationId: organisationId });

      if (taken) {
        throw hrUnitInUse(taken.organisation.name);
      }

      await tx.revalleUnit.update({ where: { organisationId }, data: { hrUnitName: hrKey } });
    });
  } catch (error) {
    // O índice do banco (grafia exata) pegou outro pedido no meio.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await findUnitByHrName(hrKey, { exceptOrganisationId: organisationId });

      throw hrUnitInUse(raced?.organisation.name ?? '');
    }

    throw error;
  }
};
