/**
 * REVALLE (v.39, v.60): para onde vai quem troca de unidade (revenda). Uma escolha por unidade, sem o time: a pessoa
 * está num time só, o mesmo em todas as unidades (v.32). Em cada unidade, o time dela lá: o atual, na unidade atual;
 * nas outras, o de mesmo nome (o time padrão tem o mesmo nome em todas) ou, sem ele, o primeiro em que ela está.
 *
 * Usado no "Trocar a unidade" do envio de nota fiscal (v.38/v.39) e no seletor "Revenda" da página Documentos (v.60).
 * Só com os times de unidade da pessoa (`unitTeamIds`, do servidor): nunca o espaço pessoal nem o time dos contratos.
 * Não muda quem vê o quê: a página do time escolhido segue as regras de sempre.
 */

export type UnitSwitchOrganisation = {
  id: string;
  name: string;
  teams: { id: number; name: string; url: string }[];
};

export type UnitSwitchChoice = {
  organisationId: string;
  /** O nome da unidade (sem o time). */
  label: string;
  teamId: number;
  teamUrl: string;
};

export const findUnitSwitchChoices = ({
  organisations,
  unitTeamIds,
  currentTeam,
}: {
  organisations: readonly UnitSwitchOrganisation[];
  unitTeamIds: readonly number[];
  currentTeam: { id: number; name: string } | null | undefined;
}): UnitSwitchChoice[] => {
  const allowed = new Set(unitTeamIds);

  return organisations
    .flatMap((organisation) => {
      const teams = organisation.teams.filter((team) => allowed.has(team.id));
      const team =
        teams.find((candidate) => candidate.id === currentTeam?.id) ??
        teams.find((candidate) => candidate.name === currentTeam?.name) ??
        teams[0];

      return team
        ? [{ organisationId: organisation.id, label: organisation.name, teamId: team.id, teamUrl: team.url }]
        : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
};

/** A escolha da unidade atual (a do time aberto); nula fora de um time de unidade. */
export const findCurrentUnitChoice = (choices: readonly UnitSwitchChoice[], currentTeamId: number | null | undefined) =>
  choices.find((choice) => choice.teamId === currentTeamId) ?? null;

/**
 * v.60: o endereço da lista de documentos no time escolhido. Ficam a busca, a situação e o período; saem a página, a
 * pasta (é do outro time) e "Enviado por" (são pessoas do outro time).
 */
export const DOCUMENTS_PARAMS_KEPT_ON_UNIT_SWITCH = ['status', 'period', 'query'] as const;

export const unitSwitchDocumentsPath = (teamUrl: string, search: string | URLSearchParams = '') => {
  const current = new URLSearchParams(search);
  const next = new URLSearchParams();

  for (const key of DOCUMENTS_PARAMS_KEPT_ON_UNIT_SWITCH) {
    const value = current.get(key);

    if (value) {
      next.set(key, value);
    }
  }

  const query = next.toString();

  return `/t/${teamUrl}/documents${query ? `?${query}` : ''}`;
};
