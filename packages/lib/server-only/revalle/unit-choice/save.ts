import { prisma } from '@documenso/prisma';
import { RevalleUnitChoiceSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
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
import { getPrimaryUnitTeamUrl } from '../visibility/unit-team';
import { recordUnitTeamAttempts } from './attempts';
import { loadUnitChoiceContext, type UnitChoiceContextUnit } from './form';

/**
 * REVALLE (v.27, Task 3): salvar a tela "Suas unidades". Só soma (regra 1 da passagem): entra como Membro no time do
 * setor de cada unidade marcada, acrescenta as unidades cujas notas acompanha (Financeiro/Contabilidade) e grava a
 * escolha (origem SELF, confirmada agora). Nunca tira time, papel nem unidade acompanhada. Depois de confirmada, só o TI
 * muda (403 `UNIT_CHOICE_LOCKED`). Os documentos e modelos do espaço pessoal vão para a unidade principal em seguida.
 *
 * Duas abas salvando ao mesmo tempo: a linha da escolha fica travada (`FOR UPDATE`) durante a gravação; a segunda espera
 * a primeira terminar e recebe o 403. Os documentos andam uma vez só.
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

  if (!context.isCompanyAccount) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: 'Só contas de e-mail da empresa escolhem unidade.',
      statusCode: 403,
    });
  }

  if (context.choice?.confirmedAt) {
    throw lockedError();
  }

  const unitsById = new Map(context.units.map((unit) => [unit.organisationId, unit]));
  const organisationIds = [...new Set([input.primaryOrganisationId, ...input.organisationIds])];

  if (organisationIds.some((organisationId) => !unitsById.has(organisationId))) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Unidade não encontrada.', statusCode: 400 });
  }

  const setor = input.noTeam ? null : cleanSetor(input.setor);

  if (!input.noTeam && !setor) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Escolha o setor.',
      userMessage: 'Escolha o setor.',
      statusCode: 400,
    });
  }

  const missing = findUnitsMissingSetor({
    units: context.units,
    organisationIds,
    primaryOrganisationId: input.primaryOrganisationId,
    setor,
    noTeam: input.noTeam,
  });

  if (setor && missing.length > 0) {
    // Registro para o TI ("Diferenças com o RH"), com o mesmo dedupe e teto da tela.
    await recordUnitTeamAttempts({ userId, setor, organisationIds: missing.map((unit) => unit.organisationId) });

    const message = unitTeamNotFoundMessage(setor, missing[0].name);

    throw new AppError(UNIT_TEAM_NOT_FOUND_CODE, { message, userMessage: message, statusCode: 400 });
  }

  const financeOrganisationIds = [...new Set(input.financeOrganisationIds ?? [])];

  if (financeOrganisationIds.length > 0) {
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
    const teamId = unit && setor ? setorTeamIn(unit, setor) : null;

    return { organisationId, teamIds: teamId === null ? [] : [teamId] };
  });

  await prisma.$transaction(
    async (tx) => {
      // Trava a escolha da pessoa até o fim (a linha nasce aqui se ainda não existe). A segunda aba espera e vê a
      // escolha já confirmada.
      await tx.$executeRaw`
        INSERT INTO "RevalleUnitChoice" ("userId", "source", "updatedAt")
        VALUES (${userId}, 'SELF'::"RevalleUnitChoiceSource", now())
        ON CONFLICT ("userId") DO NOTHING`;

      const [row] = await tx.$queryRaw<{ confirmedAt: Date | null }[]>`
        SELECT "confirmedAt" FROM "RevalleUnitChoice" WHERE "userId" = ${userId} FOR UPDATE`;

      if (row?.confirmedAt) {
        throw lockedError();
      }

      // O ajudante de unidades só soma e já aguenta duas chamadas ao mesmo tempo. Ele grava fora desta transação: se
      // algo falhar depois, a pessoa fica nos times (nada é tirado) e a escolha continua sem confirmar, para tentar de
      // novo.
      for (const join of joins) {
        await joinUnitTeams({ organisationId: join.organisationId, userId, teamIds: join.teamIds });
      }

      if (financeOrganisationIds.length > 0) {
        await tx.revalleUnitScope.createMany({
          data: financeOrganisationIds.map((organisationId) => ({ userId, organisationId, createdById: userId })),
          skipDuplicates: true,
        });
      }

      await tx.revalleUnitChoice.update({
        where: { userId },
        data: {
          primaryOrganisationId: input.primaryOrganisationId,
          setor,
          noTeam: input.noTeam,
          source: RevalleUnitChoiceSource.SELF,
          confirmedAt: new Date(),
          // updatedById fica com o TI: é o que tira a pessoa de "Revisar papel" na página Pessoas.
        },
      });
    },
    { maxWait: 10_000, timeout: 30_000 },
  );

  // Os documentos e modelos do espaço pessoal vão para a unidade principal. Falhou: a escolha já está salva e o
  // "Organizar pelo RH" leva depois.
  const result = await moveUserPersonalDocuments({ userId, actorId: userId, requestMetadata }).catch(
    (error: unknown) => {
      console.error(`[revalle] Suas unidades: documentos do espaço pessoal não levados (${revalleErrorCode(error)}).`);

      return { moved: 0, failed: 0 };
    },
  );

  const teamUrl = await getPrimaryUnitTeamUrl(userId).catch(() => null);

  return { redirectTo: teamUrl ? `/t/${teamUrl}/documents` : UNIT_CHOICE_EXTERNAL_PATH, moved: result.moved };
};
