import { prisma } from '@documenso/prisma';
import { RevalleUnitChoiceSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams } from '../../../revalle/standard-teams';
import {
  cleanSetor,
  findUnitsMissingSetor,
  foldTeamName,
  UNIT_CHOICE_EXTERNAL_PATH,
  UNIT_CHOICE_LOCKED_CODE,
  UNIT_CHOICE_LOCKED_MESSAGE,
  UNIT_TEAM_NOT_FOUND_CODE,
  unitTeamNotFoundMessage,
} from '../../../revalle/unit-choice';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import { joinUnitTeams } from '../units/members';
import { moveUserPersonalDocuments } from '../units/organize-by-hr';
import { applyPersonTeams } from '../units/person-team';
import { getPrimaryUnitTeamUrl } from '../visibility/unit-team';
import { recordUnitTeamAttempts } from './attempts';
import { loadUnitChoiceContext, type UnitChoiceContextUnit } from './form';
import { isPatrimonioServiceEmail } from './gate';

/**
 * REVALLE (v.27, Task 3): salvar a tela "Suas unidades". Só soma (regra 1 da passagem): entra como Membro no time do
 * setor de cada unidade marcada, acrescenta as unidades cujas notas acompanha (Financeiro/Contabilidade) e grava a
 * escolha (origem SELF, confirmada agora). Nunca tira time, papel nem unidade acompanhada. Depois de confirmada, só o TI
 * muda (403 `UNIT_CHOICE_LOCKED`). Os documentos e modelos do espaço pessoal vão para a unidade principal em seguida.
 *
 * v.32, com os times padrão criados (`context.standard.active`): a pessoa escolhe UM time padrão, que vale na unidade
 * principal, nas outras marcadas e em todas em que ela já estava (só o TI tira de unidade). Ela sai dos outros times e os
 * documentos dela vão junto (`applyPersonTeams`). Entra como Membro, mesmo que fosse Gerente do time antigo (fica em
 * "Revisar papel"); mantém o papel só se continua no mesmo time. Nada aqui dá perfil, Gerente ou admin. Quem já tinha
 * confirmado as unidades escolhe uma vez (`standardTeamChosenAt`); o `confirmedAt` gravado não muda.
 *
 * Duas abas salvando ao mesmo tempo: a linha da escolha fica travada (`FOR UPDATE`) enquanto a confirmação é gravada; a
 * segunda espera a primeira confirmar e recebe o 403. Os documentos andam uma vez só.
 */

export type SaveUnitChoiceInput = {
  primaryOrganisationId: string;
  setor: string | null;
  noTeam: boolean;
  /** Unidades marcadas (a principal entra mesmo se faltar). */
  organisationIds: string[];
  /** Só Financeiro/Contabilidade: unidades cujas notas fiscais passa a acompanhar (soma às que já tinha). */
  financeOrganisationIds?: string[];
};

export type SaveUnitChoiceResult = {
  /** Para onde a tela leva depois de salvar (o time da unidade principal, ou a Caixa de entrada sem time). */
  redirectTo: string;
  moved: number;
};

const lockedError = () =>
  new AppError(UNIT_CHOICE_LOCKED_CODE, {
    message: UNIT_CHOICE_LOCKED_MESSAGE,
    userMessage: UNIT_CHOICE_LOCKED_MESSAGE,
    statusCode: 403,
  });

/** O time do setor na unidade (sem acento nem maiúsculas; o de menor id se houver dois), ou null. */
const setorTeamIn = (unit: UnitChoiceContextUnit, setor: string): number | null => {
  const key = foldTeamName(setor);

  return unit.teams.find((team) => foldTeamName(team.name) === key)?.id ?? null;
};

export const saveUnitChoice = async ({
  userId,
  input,
  requestMetadata,
}: {
  userId: number;
  input: SaveUnitChoiceInput;
  requestMetadata?: ApiRequestMetadata;
}): Promise<SaveUnitChoiceResult> => {
  const context = await loadUnitChoiceContext(userId);

  if (!context.isCompanyAccount || isPatrimonioServiceEmail(context.user.email)) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: 'Só contas de e-mail da empresa escolhem unidade.',
      statusCode: 403,
    });
  }

  const isStandard = context.standard.active;

  if (isStandard ? context.choice?.standardTeamChosenAt : context.choice?.confirmedAt) {
    throw lockedError();
  }

  const unitsById = new Map(context.units.map((unit) => [unit.organisationId, unit]));
  const organisationIds = [
    ...new Set([
      input.primaryOrganisationId,
      ...input.organisationIds,
      // v.32: quem já tinha unidades continua nelas, com o time novo.
      ...(isStandard ? context.units.filter((unit) => unit.isMember).map((unit) => unit.organisationId) : []),
    ]),
  ];

  if (organisationIds.some((organisationId) => !unitsById.has(organisationId))) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Unidade não encontrada.', statusCode: 400 });
  }

  const noTeam = input.noTeam && !isStandard;
  const setor = noTeam
    ? null
    : isStandard
      ? findStandardTeamName(input.setor, context.standard.names)
      : cleanSetor(input.setor);

  if (!noTeam && !setor) {
    const message = isStandard ? 'Escolha o time.' : 'Escolha o setor.';

    throw new AppError(AppErrorCode.INVALID_BODY, { message, userMessage: message, statusCode: 400 });
  }

  const missing = findUnitsMissingSetor({
    units: context.units,
    organisationIds,
    primaryOrganisationId: input.primaryOrganisationId,
    setor,
    noTeam,
    everyUnit: isStandard,
  });

  if (setor && missing.length > 0) {
    if (!isStandard) {
      // Registro para o TI ("Diferenças com o RH"), com o mesmo dedupe e teto da tela.
      await recordUnitTeamAttempts({ userId, setor, organisationIds: missing.map((unit) => unit.organisationId) });
    }

    const message = unitTeamNotFoundMessage(setor, missing[0].name);

    throw new AppError(UNIT_TEAM_NOT_FOUND_CODE, { message, userMessage: message, statusCode: 400 });
  }

  const financeOrganisationIds = [...new Set(input.financeOrganisationIds ?? [])];

  if (financeOrganisationIds.length > 0) {
    // v.32: quem já confirmou uma vez não acrescenta notas que acompanha ao escolher o time: depois de salvo, só o TI muda
    // (conferido de novo com a linha travada).
    if (context.choice?.confirmedAt) {
      throw lockedError();
    }

    if (!context.isFinance && !context.isAccounting) {
      throw new AppError(AppErrorCode.FORBIDDEN, {
        message: 'Só o Financeiro e a Contabilidade escolhem as notas que acompanham.',
        statusCode: 403,
      });
    }

    if (financeOrganisationIds.some((organisationId) => !unitsById.has(organisationId))) {
      throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Unidade não encontrada.', statusCode: 400 });
    }
  }

  // Em cada unidade: o time do setor (quem já está num time de lá e não tem o do setor fica como está). Sem time
  // ("Meu setor não aparece"): só a unidade, sem time.
  const joins = organisationIds.map((organisationId) => {
    const unit = unitsById.get(organisationId);
    const teamId =
      unit && setor
        ? isStandard
          ? (matchStandardTeams(unit.teams, [setor])[0].team?.id ?? null)
          : setorTeamIn(unit, setor)
        : null;

    return { organisationId, teamId };
  });

  // 1) Confirma numa transação curta, com a linha da escolha travada (`FOR UPDATE`; ela nasce aqui se ainda não
  // existe). A segunda aba espera e vê a escolha já confirmada (403). A transação não segura a conexão enquanto a
  // pessoa entra nos times: o ajudante de unidades usa outras conexões do pool, e várias gravações ao mesmo tempo
  // (primeira manhã depois do deploy) esgotariam o pool esperando umas pelas outras.
  const savedAt = new Date();

  const claim = await prisma.$transaction(
    async (tx) => {
      const inserted = await tx.$executeRaw`
        INSERT INTO "RevalleUnitChoice" ("userId", "source", "updatedAt")
        VALUES (${userId}, 'SELF'::"RevalleUnitChoiceSource", now())
        ON CONFLICT ("userId") DO NOTHING`;

      const [row] = await tx.$queryRaw<
        {
          confirmedAt: Date | null;
          standardTeamChosenAt: Date | null;
          primaryOrganisationId: string | null;
          setor: string | null;
          noTeam: boolean;
          source: RevalleUnitChoiceSource;
        }[]
      >`
        SELECT "confirmedAt", "standardTeamChosenAt", "primaryOrganisationId", "setor", "noTeam", "source"::text AS "source"
        FROM "RevalleUnitChoice" WHERE "userId" = ${userId} FOR UPDATE`;

      if (
        (isStandard ? row?.standardTeamChosenAt : row?.confirmedAt) ||
        (financeOrganisationIds.length > 0 && row?.confirmedAt)
      ) {
        throw lockedError();
      }

      await tx.revalleUnitChoice.update({
        where: { userId },
        data: {
          primaryOrganisationId: input.primaryOrganisationId,
          setor,
          noTeam,
          source: RevalleUnitChoiceSource.SELF,
          // v.32: quem já tinha confirmado mantém a data da confirmação.
          confirmedAt: row?.confirmedAt ?? savedAt,
          ...(isStandard ? { standardTeamChosenAt: savedAt } : {}),
          // updatedById fica com o TI: é o que tira a pessoa de "Revisar papel" na página Pessoas.
        },
      });

      return { created: inserted > 0, previous: row ?? null };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );

  // 2) Os times e as notas acompanhadas. O ajudante de unidades só soma e já aguenta duas chamadas ao mesmo tempo. Se
  // algo falhar, a pessoa fica nos times em que já entrou (nada é tirado) e a confirmação desta gravação é desfeita,
  // para tentar de novo (só se ninguém mexeu na linha desde então).
  try {
    for (const join of joins) {
      await joinUnitTeams({
        organisationId: join.organisationId,
        userId,
        teamIds: isStandard || join.teamId === null ? [] : [join.teamId],
      });
    }

    if (isStandard) {
      await applyPersonTeams({
        userId,
        units: joins,
        onApplied: async (tx, { lostManagerRole }) => {
          if (lostManagerRole) {
            await tx.revalleUnitChoice.updateMany({ where: { userId }, data: { managerRoleLostAt: new Date() } });
          }
        },
        actorId: userId,
        requestMetadata,
      });
    }

    if (financeOrganisationIds.length > 0) {
      await prisma.revalleUnitScope.createMany({
        data: financeOrganisationIds.map((organisationId) => ({ userId, organisationId, createdById: userId })),
        skipDuplicates: true,
      });
    }
  } catch (error) {
    // Só a gravação desta chamada (a data dela) é desfeita.
    const mine = isStandard ? { userId, standardTeamChosenAt: savedAt } : { userId, confirmedAt: savedAt };
    const undo =
      claim.created || !claim.previous
        ? prisma.revalleUnitChoice.deleteMany({ where: mine })
        : prisma.revalleUnitChoice.updateMany({
            where: mine,
            data: {
              primaryOrganisationId: claim.previous.primaryOrganisationId,
              setor: claim.previous.setor,
              noTeam: claim.previous.noTeam,
              source: claim.previous.source,
              confirmedAt: claim.previous.confirmedAt,
              standardTeamChosenAt: claim.previous.standardTeamChosenAt,
            },
          });

    await undo.catch((undoError: unknown) => {
      console.error(`[revalle] Suas unidades: confirmação não desfeita (${revalleErrorCode(undoError)}).`);
    });

    throw error;
  }

  // Os documentos e modelos do espaço pessoal vão para a unidade principal (o do admin do sistema fica onde está, ver
  // `moveUserPersonalDocuments`). Falhou: a escolha já está salva e o "Organizar pelo RH" leva depois.
  const result = await moveUserPersonalDocuments({ userId, actorId: userId, requestMetadata }).catch(
    (error: unknown) => {
      console.error(`[revalle] Suas unidades: documentos do espaço pessoal não levados (${revalleErrorCode(error)}).`);

      return { moved: 0, failed: 0 };
    },
  );

  const teamUrl = await getPrimaryUnitTeamUrl(userId).catch(() => null);

  return { redirectTo: teamUrl ? `/t/${teamUrl}/documents` : UNIT_CHOICE_EXTERNAL_PATH, moved: result.moved };
};
