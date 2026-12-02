import { prisma } from '@documenso/prisma';

import { cleanSetor, findUnitsMissingSetor, foldTeamName, matchSetor } from '../../../revalle/unit-choice';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { assertRateLimit } from '../../rate-limit/rate-limit-middleware';
import { loadUnitChoiceContext } from './form';

/**
 * REVALLE (v.27, Task 3): tentativas de "setor sem time" para o TI ("Diferenças com o RH"): a unidade e o setor que a
 * pessoa tentou, sem CPF, nome nem e-mail. Uma por unidade e setor a cada 24 h, no máximo `ATTEMPTS_PER_DAY` por pessoa
 * por dia (a tela registra o aviso que mostrou; o servidor registra o que recusou).
 */
export const ATTEMPTS_PER_DAY = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

// A tela chama uma vez por unidade e setor (com espera de ~800 ms ao trocar o setor). Folga para trocar bastante de
// setor, não para gravar em massa (o teto por dia segura o resto).
const attemptRateLimit = createRateLimit({ action: 'revalle.unit-choice-attempt', max: 60, window: '15m' });

/** Grava as tentativas novas (dedupe e teto por dia). Devolve quantas gravou. */
export const recordUnitTeamAttempts = async ({
  userId,
  setor,
  organisationIds,
}: {
  userId: number;
  setor: string;
  organisationIds: string[];
}): Promise<number> => {
  const key = foldTeamName(setor);

  if (!key || organisationIds.length === 0) {
    return 0;
  }

  const recorded = await prisma.$transaction(async (tx) => {
    // Uma gravação por pessoa de cada vez: o dedupe e o teto valem também com duas abas.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('revalle.unit-choice-attempt'), ${userId}::int)`;

    const recent = await tx.revalleUnitTeamAttempt.findMany({
      where: { userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
      select: { organisationId: true, setor: true },
    });
    const seen = new Set(recent.map((row) => `${row.organisationId}|${foldTeamName(row.setor)}`));
    const room = Math.max(0, ATTEMPTS_PER_DAY - recent.length);
    const fresh = [...new Set(organisationIds)].filter((id) => !seen.has(`${id}|${key}`)).slice(0, room);

    if (fresh.length > 0) {
      await tx.revalleUnitTeamAttempt.createMany({
        data: fresh.map((organisationId) => ({ userId, organisationId, setor })),
      });
    }

    return fresh.length;
  });

  if (recorded > 0) {
    console.info(`[revalle] Suas unidades: ${recorded} tentativa(s) de setor sem time registrada(s).`);
  }

  return recorded;
};

/**
 * A tela mostrou o aviso de setor sem time: registra. Só conta da empresa que ainda não confirmou (senão não faz nada).
 * As unidades são refeitas aqui (nunca a lista de quem chama), com a mesma regra da tela e do salvar.
 */
export const recordUnitChoiceAttempt = async ({
  userId,
  setor: rawSetor,
  primaryOrganisationId,
  organisationIds,
  requestMetadata,
}: {
  userId: number;
  setor: string;
  primaryOrganisationId: string | null;
  organisationIds: string[];
  requestMetadata: RequestMetadata;
}): Promise<{ recorded: number }> => {
  assertRateLimit(
    await attemptRateLimit.check({ ip: requestMetadata.ipAddress ?? 'unknown', identifier: `user:${userId}` }),
  );

  const context = await loadUnitChoiceContext(userId);
  const clean = cleanSetor(rawSetor);

  // v.32: com os times padrão, todo time existe em todas as unidades: não há tentativa para registrar.
  if (context.standard.active || !context.isCompanyAccount || context.choice?.confirmedAt || !clean) {
    return { recorded: 0 };
  }

  const setor = matchSetor(clean, context.setores) ?? clean;
  const missing = findUnitsMissingSetor({
    units: context.units,
    organisationIds,
    primaryOrganisationId,
    setor,
    noTeam: false,
  });

  const recorded = await recordUnitTeamAttempts({
    userId,
    setor,
    organisationIds: missing.map((unit) => unit.organisationId),
  });

  return { recorded };
};
