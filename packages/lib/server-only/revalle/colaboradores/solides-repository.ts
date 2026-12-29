import { prisma } from '@documenso/prisma';
import type { RevalleHrPerson } from '@documenso/prisma/client';

import { pickActiveByEmail } from '../../../revalle/collaborator-rows';
import { normalizeCpf } from '../../../revalle/cpf';
import { hrNameKey } from '../../../revalle/solides-person';
import { hasSolidesCopy, requestSolidesRefresh } from '../solides/sync';
import type { Colaborador } from './map-row';
import type { ColaboradoresRepository, UnidadeSituacaoCount } from './repository';

/**
 * REVALLE (v.55): a base do RH lida da cópia local do Sólides (`RevalleHrPerson`), com a mesma interface da base antiga.
 * Enquanto a primeira sincronização não termina, toda consulta falha como "base fora do ar" (e pede a sincronização).
 * CPF não achado pede uma atualização em segundo plano (contratado hoje), no máximo uma a cada 10 minutos.
 */

const DEFAULT_SEARCH_LIMIT = 8;

class SolidesCopyMissingError extends Error {
  constructor() {
    super('SOLIDES_NOT_SYNCED');
    this.name = 'SolidesCopyMissingError';
  }
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export const hrPersonToColaborador = (row: RevalleHrPerson): Colaborador => ({
  cpf: row.cpf,
  nome: row.name,
  dataNascimento: '',
  birthDateKey: row.birthDateKey,
  cargo: row.position,
  setor: row.sector,
  departamento: row.department,
  unidade: row.unit,
  matricula: row.registration,
  email: row.email,
  telefone: null,
  situacao: row.status,
});

const ensureCopy = async () => {
  if (!(await hasSolidesCopy())) {
    requestSolidesRefresh();

    throw new SolidesCopyMissingError();
  }
};

export const createSolidesRepository = (): ColaboradoresRepository => ({
  findByCpf: async (cpf) => {
    await ensureCopy();

    const row = await prisma.revalleHrPerson.findUnique({ where: { cpf: normalizeCpf(cpf) } });

    if (!row) {
      requestSolidesRefresh();

      return null;
    }

    return hrPersonToColaborador(row);
  },

  findManyByCpf: async (cpfs) => {
    if (cpfs.length === 0) {
      return [];
    }

    await ensureCopy();

    const rows = await prisma.revalleHrPerson.findMany({ where: { cpf: { in: cpfs.map(normalizeCpf) } } });

    return rows.map(hrPersonToColaborador);
  },

  findByEmail: async (email) => {
    await ensureCopy();

    const rows = await prisma.revalleHrPerson.findMany({
      where: { email: email.trim().toLowerCase() },
      take: 20,
    });

    return pickActiveByEmail(rows.map(hrPersonToColaborador));
  },

  searchByName: async (query, limit = DEFAULT_SEARCH_LIMIT) => {
    const term = hrNameKey(query);

    if (!term) {
      return [];
    }

    await ensureCopy();

    const take = Math.max(1, Math.floor(limit));
    const rows = await prisma.$queryRaw<RevalleHrPerson[]>`
      SELECT * FROM "RevalleHrPerson"
      WHERE "nameKey" LIKE ${`%${escapeLike(term)}%`} ESCAPE '\\'
      ORDER BY "name"
      LIMIT ${take}`;

    return rows.map(hrPersonToColaborador);
  },

  countByUnidadeSituacao: async (): Promise<UnidadeSituacaoCount[]> => {
    await ensureCopy();

    const groups = await prisma.revalleHrPerson.groupBy({
      by: ['unit', 'status'],
      where: { unit: { not: null } },
      _count: { _all: true },
      orderBy: [{ unit: 'asc' }, { status: 'asc' }],
    });

    return groups
      .filter((group) => group.unit?.trim())
      .map((group) => ({ unidade: (group.unit ?? '').trim(), situacao: group.status, pessoas: group._count._all }));
  },

  listAll: async () => {
    await ensureCopy();

    const rows = await prisma.revalleHrPerson.findMany({ orderBy: { name: 'asc' } });

    return rows.map(hrPersonToColaborador);
  },
});
