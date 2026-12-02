import { prisma } from '@documenso/prisma';

import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { areStandardTeamsComplete, DEFAULT_STANDARD_TEAMS } from '../../../revalle/standard-teams';

export type StandardTeamList = {
  /** O admin já clicou em "Criar os times padrão" (a lista central existe). */
  active: boolean;
  /** Na ordem da lista. Antes do clique, os 14 de partida. */
  names: string[];
};

/** A lista central dos times padrão (v.32). */
export const loadStandardTeamList = async (): Promise<StandardTeamList> => {
  const rows = await prisma.revalleStandardTeam.findMany({
    orderBy: [{ position: 'asc' }, { name: 'asc' }],
    select: { name: true },
  });

  return rows.length > 0
    ? { active: true, names: rows.map((row) => row.name) }
    : { active: false, names: [...DEFAULT_STANDARD_TEAMS] };
};

/**
 * Os times padrão existem em todas as unidades? Só então quem já tinha confirmado as unidades vê a tela de novo. Antes do
 * clique do admin (lista vazia), nunca, mesmo que times com esses nomes existam.
 */
export const areStandardTeamsReady = async (): Promise<boolean> => {
  const list = await loadStandardTeamList();

  if (!list.active) {
    return false;
  }

  const units = await prisma.revalleUnit.findMany({
    select: { organisation: { select: { teams: { select: { id: true, name: true, url: true } } } } },
  });

  return areStandardTeamsComplete(
    units.map((unit) => ({
      teams: unit.organisation.teams.filter((team) => !isCollaboratorContractTeamUrl(team.url)),
    })),
    list.names,
  );
};
