import { prisma } from '@documenso/prisma';
import { normalizeCpf } from '../../../revalle/cpf';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { splitStandardTeams } from '../../../revalle/standard-teams';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { teamNameFromHrSetor } from '../units/names';
import {
  findSetorTeam,
  type HrUnitRecord,
  matchUnitForHr,
  pickHrRecord,
  type UnitForMatch,
} from '../units/organize-by-hr-plan';

/**
 * REVALLE (v.27, Task 5): a unidade e o setor do RH de cada pessoa da página Pessoas (só leitura na base do RH). O CPF
 * vem do vínculo `RevalleEmailLink` e nunca sai daqui: nem para a tela, nem para log.
 */

export type PersonHr = {
  /** Como está no RH. */
  unidade: string | null;
  /** v.28: o setor do RH já como nome de time (`teamNameFromHrSetor`: sem o sufixo do código, caixa e acentos). */
  setor: string | null;
  /** v.28: a "Unidade no RH" da unidade do RevSign que casou (null: nenhuma). */
  hrUnitName: string | null;
  /** A unidade do RevSign que casa com a do RH (null: não existe). */
  organisationId: string | null;
  /** O time com o nome do setor nessa unidade (v.32: só um dos padrão, depois que eles existem); null: não existe. */
  teamId: number | null;
};

export type PeopleHrResult = {
  /** false: base do RH não configurada ou fora do ar (só o código do erro vai para o log). */
  hrAvailable: boolean;
  /** Só quem tem CPF vinculado e linha com unidade no RH. */
  byUser: Map<number, PersonHr>;
  /** Quem tem CPF vinculado (com ou sem linha no RH). */
  linkedUserIds: Set<number>;
};

const HR_CHUNK = 500;
const CACHE_MS = 60_000;

// A lista pede o RH de todo mundo a cada busca: guarda as linhas por um minuto (só unidade, setor e situação).
let cache: { at: number; byCpf: Map<string, HrUnitRecord[]> } | null = null;

// RH fora do ar: cada consulta esperaria o tempo-limite da conexão. A falha vale por 30 s.
const FAILURE_MS = 30_000;
let failedAt: number | null = null;

const loadRecords = async (cpfs: string[]): Promise<Map<string, HrUnitRecord[]> | null> => {
  const now = Date.now();

  if (!cache || now - cache.at > CACHE_MS) {
    cache = { at: now, byCpf: new Map() };
  }

  const current = cache;
  const missing = [...new Set(cpfs)].filter((cpf) => !current.byCpf.has(cpf));

  if (missing.length > 0) {
    if (failedAt !== null && now - failedAt < FAILURE_MS) {
      return null;
    }

    try {
      const repository = getColaboradoresRepository();

      if (!repository) {
        return null;
      }

      for (let index = 0; index < missing.length; index += HR_CHUNK) {
        const chunk = missing.slice(index, index + HR_CHUNK);
        const rows = await repository.findManyByCpf(chunk);
        const found = new Map<string, HrUnitRecord[]>(chunk.map((cpf) => [cpf, []]));

        for (const row of rows) {
          const key = normalizeCpf(row.cpf);

          found.get(key)?.push({ unidade: row.unidade, setor: row.setor, situacao: row.situacao });
        }

        for (const [cpf, records] of found) {
          current.byCpf.set(cpf, records);
        }
      }

      failedAt = null;
    } catch (error) {
      console.error(`[revalle] Pessoas: base do RH indisponível (${revalleErrorCode(error)}).`);
      failedAt = now;

      return null;
    }
  }

  return current.byCpf;
};

/** A unidade e o setor do RH de cada pessoa, casados com as unidades e os times do RevSign. */
export const loadPeopleHr = async (
  users: { id: number; email: string }[],
  units: UnitForMatch[],
  /** v.32: os times padrão, ou null antes de o admin os criar (qualquer time com o nome do setor). */
  standardNames: string[] | null = null,
): Promise<PeopleHrResult> => {
  // A tabela de vínculos é pequena (uma linha por colaborador com conta): uma pessoa só busca pelo e-mail, a lista lê
  // tudo de uma vez.
  const links =
    users.length === 1
      ? await prisma.revalleEmailLink.findMany({
          where: { email: insensitiveEquals(users[0].email.trim()) },
          select: { email: true, cpf: true },
        })
      : await prisma.revalleEmailLink.findMany({ select: { email: true, cpf: true } });
  const cpfByEmail = new Map(links.map((link) => [link.email.trim().toLowerCase(), normalizeCpf(link.cpf)]));

  const linked = users.flatMap((user) => {
    const cpf = cpfByEmail.get(user.email.trim().toLowerCase());

    return cpf ? [{ userId: user.id, cpf }] : [];
  });

  const result: PeopleHrResult = {
    hrAvailable: true,
    byUser: new Map(),
    linkedUserIds: new Set(linked.map((row) => row.userId)),
  };

  if (linked.length === 0) {
    return result;
  }

  const records = await loadRecords(linked.map((row) => row.cpf));

  if (!records) {
    return { ...result, hrAvailable: false };
  }

  for (const { userId, cpf } of linked) {
    const record = pickHrRecord(records.get(cpf) ?? []);

    if (!record?.unidade) {
      continue;
    }

    const unit = matchUnitForHr(record.unidade, units);
    // REVALLE (v.28): o nome do time do setor, com o código da unidade casada (ou, sem ela, o da linha do RH).
    const setor = record.setor?.trim() ? teamNameFromHrSetor(record.setor, unit?.hrUnitName ?? record.unidade) : null;
    const candidates =
      unit && standardNames ? splitStandardTeams(unit.teams, standardNames).standard : (unit?.teams ?? []);
    const team = unit && setor ? findSetorTeam(setor, candidates, unit.hrUnitName) : null;

    result.byUser.set(userId, {
      unidade: record.unidade.trim(),
      setor,
      hrUnitName: unit?.hrUnitName ?? null,
      organisationId: unit?.organisationId ?? null,
      teamId: team?.id ?? null,
    });
  }

  return result;
};
