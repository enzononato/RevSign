import { prisma } from '@documenso/prisma';
import { OrganisationType } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { foldName } from '../units/names';
import { loadPeopleSnapshot, type PersonView } from './load';
import { matchesPeopleFilter, matchesPeopleQuery, PEOPLE_FILTERS, type PeopleFilter } from './status';

/** REVALLE (v.27, Task 5): a lista da página Pessoas e uma pessoa (para o diálogo "Editar"). */

export const PEOPLE_PER_PAGE = 25;

const sortKey = (person: PersonView) => foldName(person.name?.trim() || person.email);

export const listPeople = async ({
  query = '',
  filter = 'ALL',
  organisationId,
  page = 1,
  perPage = PEOPLE_PER_PAGE,
}: {
  query?: string;
  filter?: PeopleFilter;
  organisationId?: string;
  page?: number;
  perPage?: number;
}) => {
  const snapshot = await loadPeopleSnapshot();

  // A busca e a unidade valem para a lista e para as contagens dos filtros.
  const scoped = snapshot.people.filter(
    (person) =>
      matchesPeopleQuery(person, query) &&
      (!organisationId || person.units.some((unit) => unit.organisationId === organisationId)),
  );

  const counts = Object.fromEntries(
    PEOPLE_FILTERS.map((name) => [name, scoped.filter((person) => matchesPeopleFilter(person.flags, name)).length]),
  ) as Record<PeopleFilter, number>;

  // Contas ativas primeiro; depois pelo nome (sem acento), e o e-mail desempata.
  const rows = scoped
    .filter((person) => matchesPeopleFilter(person.flags, filter))
    .sort(
      (a, b) =>
        Number(a.disabled) - Number(b.disabled) ||
        sortKey(a).localeCompare(sortKey(b), 'pt-BR') ||
        a.email.localeCompare(b.email),
    );

  const pageCount = Math.max(1, Math.ceil(rows.length / perPage));
  const currentPage = Math.min(Math.max(1, page), pageCount);

  return {
    units: snapshot.units.map((unit) => ({ organisationId: unit.organisationId, name: unit.name })),
    rows: rows.slice((currentPage - 1) * perPage, currentPage * perPage),
    total: rows.length,
    page: currentPage,
    perPage,
    pageCount,
    counts,
    hrAvailable: snapshot.hrAvailable,
    standardTeams: snapshot.standard,
  };
};

/** Uma pessoa, com todas as unidades e os times (para marcar no diálogo) e quantos documentos ainda estão no pessoal. */
export const getPerson = async ({ userId }: { userId: number }) => {
  const [snapshot, personalDocumentCount] = await Promise.all([
    loadPeopleSnapshot({ userId }),
    prisma.envelope.count({
      where: {
        userId,
        team: {
          organisation: { type: OrganisationType.PERSONAL, revalleUnit: { is: null } },
          // O time "Contratos para colaboradores" fica na organização pessoal do admin e nunca sai de lá.
          NOT: { url: { startsWith: 'contratos-colab-' } },
        },
      },
    }),
  ]);

  const person = snapshot.people[0];

  if (!person) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  return {
    person,
    units: snapshot.units.map((unit) => ({
      organisationId: unit.organisationId,
      name: unit.name,
      hrUnitName: unit.hrUnitName,
      teams: unit.teams.map((team) => ({ id: team.id, name: team.name })),
    })),
    hrAvailable: snapshot.hrAvailable,
    standardTeams: snapshot.standard,
    personalDocumentCount,
  };
};
