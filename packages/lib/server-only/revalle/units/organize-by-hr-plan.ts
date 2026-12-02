import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { findStandardTeamName, matchStandardTeams } from '../../../revalle/standard-teams';
import { foldTeamName } from '../../../revalle/unit-choice';
import { foldName, hrSetorKey, matchesHrUnit, teamNameFromHrSetor } from './names';

/**
 * REVALLE (v.27, Task 4): o plano de "Organizar pelo RH", sem banco. Generaliza o plano da v.26 ("Levar as notas
 * antigas"): agora vale para TODO documento e modelo do espaço pessoal, não só nota fiscal.
 *
 * - Passo 1 (pôr na unidade): a unidade do RH vira a unidade (pelo casamento de nomes da v.26). v.32: o time só entra se o
 *   setor do RH tiver o nome de um time padrão; sem time, os documentos do pessoal esperam a pessoa escolher. Quem não dá
 *   para pôr fica, com o motivo.
 * - Unidade principal de quem já está em unidades e ainda não tem escolha: a do RH, se estiver entre elas; senão, a
 *   primeira (a do time de menor id).
 * - Passo 2 (levar): uma nota e as versões dela (nova versão do Financeiro ou da Contabilidade) andam sempre juntas:
 *   viram uma cadeia e vão para o mesmo time. Todas as versões têm o mesmo dono; se um dia não tiverem, vale o dono da
 *   primeira versão da cadeia. Se uma versão ligada já está num time de unidade (fora da lista), a cadeia vai para esse
 *   time, não para o do dono. Documento comum e modelo são cadeias de um só.
 */

export type PersonalEnvelopeRow = {
  id: string;
  userId: number;
  createdAt: Date;
  previousEnvelopeId: string | null;
  supersededByEnvelopeId: string | null;
};

export type EnvelopeChain = {
  envelopeIds: string[];
  ownerUserId: number;
};

export type PersonalMovePlan = {
  /** Cadeias com destino: o time da unidade principal do dono. */
  moves: (EnvelopeChain & { toTeamId: number })[];
  /** Cadeias que ficam no espaço pessoal: o dono não tem unidade principal (ou não tem time nela). */
  stays: EnvelopeChain[];
  /** Cadeias que ficam porque versões ligadas já estão em times de unidade diferentes (o TI resolve à mão). */
  conflicts: EnvelopeChain[];
};

/**
 * Junta os envelopes ligados por `previousEnvelopeId`/`supersededByEnvelopeId`. Ligação para um envelope que não está
 * na lista (já levado, apagado de vez) é ignorada. Cada cadeia sai em ordem de criação (a primeira versão na frente).
 */
export const groupEnvelopeChains = <T extends PersonalEnvelopeRow>(rows: T[]): T[][] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parent = new Map(rows.map((row) => [row.id, row.id]));

  const find = (id: string): string => {
    let root = id;

    while (parent.get(root) !== root) {
      root = parent.get(root) ?? root;
    }

    let current = id;

    while (current !== root) {
      const next = parent.get(current) ?? root;

      parent.set(current, root);
      current = next;
    }

    return root;
  };

  const union = (a: string, b: string | null) => {
    if (!b || !byId.has(b)) {
      return;
    }

    const rootA = find(a);
    const rootB = find(b);

    if (rootA !== rootB) {
      parent.set(rootB, rootA);
    }
  };

  for (const row of rows) {
    union(row.id, row.previousEnvelopeId);
    union(row.id, row.supersededByEnvelopeId);
  }

  const chains = new Map<string, T[]>();

  for (const row of rows) {
    const root = find(row.id);
    const chain = chains.get(root) ?? [];

    chain.push(row);
    chains.set(root, chain);
  }

  const byCreation = (a: T, b: T) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);

  return [...chains.values()].map((chain) => [...chain].sort(byCreation)).sort((a, b) => byCreation(a[0], b[0]));
};

/** Dono da cadeia: o da primeira versão (sem anterior na lista); na falta, o da mais antiga. */
const chainOwner = (chain: PersonalEnvelopeRow[]): number => {
  const ids = new Set(chain.map((row) => row.id));
  const first = chain.find((row) => !row.previousEnvelopeId || !ids.has(row.previousEnvelopeId)) ?? chain[0];

  return first.userId;
};

/** Os ids ligados à cadeia (anterior ou seguinte) que não estão nela. */
export const linkedOutsideIds = (chain: PersonalEnvelopeRow[]): string[] => {
  const ids = new Set(chain.map((row) => row.id));
  const links = chain.flatMap((row) => [row.previousEnvelopeId, row.supersededByEnvelopeId]);

  return [...new Set(links.filter((id): id is string => id !== null && !ids.has(id)))];
};

/**
 * `targetTeamByUser`: o time de destino de cada dono (um time dele na unidade principal), ou null sem nenhum.
 * `linkedUnitTeamById`: para cada versão ligada fora da lista, o time dela quando é de unidade (null quando não é).
 * `organisationOfTeam`: a organização de cada time (dos destinos e das versões ligadas).
 *
 * v.30: o destino é sempre um time da unidade principal do dono. A versão ligada que já está num time de unidade só puxa
 * a cadeia quando esse time é da mesma unidade do destino; de outra unidade (ou sem destino), a cadeia não sai do lugar
 * (conflito ou fica): o TI resolve com "Mudar de unidade".
 */
export const planPersonalMoves = (
  rows: PersonalEnvelopeRow[],
  targetTeamByUser: ReadonlyMap<number, number | null>,
  linkedUnitTeamById: ReadonlyMap<string, number | null> = new Map(),
  organisationOfTeam: ReadonlyMap<number, string> = new Map(),
): PersonalMovePlan => {
  const plan: PersonalMovePlan = { moves: [], stays: [], conflicts: [] };

  for (const chain of groupEnvelopeChains(rows)) {
    const ownerUserId = chainOwner(chain);
    const envelopeIds = chain.map((row) => row.id);
    const linkedTeams = new Set(
      linkedOutsideIds(chain)
        .map((id) => linkedUnitTeamById.get(id) ?? null)
        .filter((teamId): teamId is number => teamId !== null),
    );
    const targetTeamId = targetTeamByUser.get(ownerUserId) ?? null;

    if (linkedTeams.size > 1) {
      plan.conflicts.push({ envelopeIds, ownerUserId });
      continue;
    }

    if (targetTeamId === null) {
      plan.stays.push({ envelopeIds, ownerUserId });
      continue;
    }

    if (linkedTeams.size === 0) {
      plan.moves.push({ envelopeIds, ownerUserId, toTeamId: targetTeamId });
      continue;
    }

    const linkedTeamId = [...linkedTeams][0];
    const targetOrganisation = organisationOfTeam.get(targetTeamId);
    const isSameUnit = !!targetOrganisation && organisationOfTeam.get(linkedTeamId) === targetOrganisation;

    if (isSameUnit) {
      plan.moves.push({ envelopeIds, ownerUserId, toTeamId: linkedTeamId });
    } else {
      plan.conflicts.push({ envelopeIds, ownerUserId });
    }
  }

  return plan;
};

/** Os donos distintos de uma lista de cadeias, com quantos envelopes cada um tem nela (mais envelopes primeiro). */
export const countByOwner = (chains: EnvelopeChain[]): { userId: number; count: number }[] => {
  const counts = new Map<number, number>();

  for (const chain of chains) {
    counts.set(chain.ownerUserId, (counts.get(chain.ownerUserId) ?? 0) + chain.envelopeIds.length);
  }

  return [...counts.entries()]
    .map(([userId, count]) => ({ userId, count }))
    .sort((a, b) => b.count - a.count || a.userId - b.userId);
};

/**
 * Por que a pessoa ficou de fora (ou por que documentos dela ficam no espaço pessoal). Toda pessoa com documento que
 * fica tem um motivo. Só o código vai para log.
 * - Passo 1: `NO_CPF_LINK`, `HR_UNIT_NOT_FOUND`, `HR_UNAVAILABLE`.
 * - `NO_TEAM_IN_PRIMARY`: tem unidade principal, mas não está em time de unidade nenhum.
 * - `NO_PRIMARY_UNIT`: sem unidade principal e fora do passo 1 (e-mail de fora da empresa, escolha já gravada sem
 *   unidade, o admin do sistema).
 * - `VERSIONS_IN_DIFFERENT_TEAMS`: as versões de uma nota já estão em times de unidade diferentes (o TI resolve à mão).
 */
export const ORGANIZE_LEFT_REASONS = [
  'NO_CPF_LINK',
  'HR_UNIT_NOT_FOUND',
  'HR_UNAVAILABLE',
  'NO_TEAM_IN_PRIMARY',
  'NO_PRIMARY_UNIT',
  'VERSIONS_IN_DIFFERENT_TEAMS',
] as const;

export type OrganizeLeftReason = (typeof ORGANIZE_LEFT_REASONS)[number];

/** O que interessa de uma linha do RH (sem CPF, nome nem e-mail). */
export type HrUnitRecord = { unidade: string | null; setor: string | null; situacao: string | null };

export type UnitTeamForMatch = { id: number; name: string; url: string };

export type UnitForMatch = { organisationId: string; hrUnitName: string; teams: UnitTeamForMatch[] };

const hasText = (value: string | null | undefined): value is string => !!value && value.trim() !== '';

/**
 * A linha do RH que vale para a pessoa: a primeira ativa com unidade; sem ativa, a primeira com unidade (conta de quem
 * saiu também é organizada). Sem unidade em nenhuma: null.
 */
export const pickHrRecord = (records: HrUnitRecord[]): HrUnitRecord | null => {
  const withUnit = records.filter((record) => hasText(record.unidade));

  return withUnit.find((record) => !isInactiveSituacao(record.situacao)) ?? withUnit[0] ?? null;
};

/**
 * A unidade do RevSign da unidade do RH (casamento da v.26, `matchesHrUnit`). O nome igual vence; entre os que só
 * terminam com o nome, o mais longo ("Senhor do Bonfim" antes de "Bonfim").
 */
export const matchUnitForHr = <T extends Pick<UnitForMatch, 'hrUnitName'>>(unidade: string, units: T[]): T | null => {
  const exact = units.find((unit) => foldName(unit.hrUnitName) === foldName(unidade));

  if (exact) {
    return exact;
  }

  const suffix = units
    .filter((unit) => matchesHrUnit(unidade, unit.hrUnitName))
    .sort((a, b) => foldName(b.hrUnitName).length - foldName(a.hrUnitName).length);

  return suffix[0] ?? null;
};

/**
 * O time com o nome do setor (sem acento nem maiúsculas). O time "Contratos para colaboradores" nunca conta. v.28: com
 * a unidade do RH (`hrUnitName`), o sufixo do código sai dos dois lados ("ESTAGIO - JZ" é o time "Estágio").
 */
export const findSetorTeam = <T extends UnitTeamForMatch>(
  setor: string,
  teams: T[],
  hrUnitName?: string | null,
): T | null => {
  const key = hrSetorKey(setor, hrUnitName);

  if (!key) {
    return null;
  }

  return (
    [...teams]
      .sort((a, b) => a.id - b.id)
      .find((team) => !isCollaboratorContractTeamUrl(team.url) && hrSetorKey(team.name, hrUnitName) === key) ?? null
  );
};

export type PlacementDecision =
  | { status: 'PLACE'; organisationId: string; teamId: number | null; setor: string | null }
  | { status: 'LEFT'; reason: OrganizeLeftReason };

/**
 * Passo 1 para uma pessoa sem unidade. Sem vínculo de CPF: `NO_CPF_LINK` (sabido sem o RH). Com vínculo e o RH fora
 * do ar: `HR_UNAVAILABLE`. Sem linha no RH, ou unidade do RH que não existe no RevSign: `HR_UNIT_NOT_FOUND`. v.32: o RH só
 * sugere a unidade; o time (e o setor gravado) só vêm junto quando o setor do RH tem o nome de um time padrão que existe na
 * unidade (`standardNames`).
 */
export const decidePlacement = ({
  hasCpfLink,
  hrAvailable,
  records,
  units,
  standardNames,
}: {
  hasCpfLink: boolean;
  hrAvailable: boolean;
  records: HrUnitRecord[];
  units: UnitForMatch[];
  standardNames: readonly string[];
}): PlacementDecision => {
  if (!hasCpfLink) {
    return { status: 'LEFT', reason: 'NO_CPF_LINK' };
  }

  if (!hrAvailable) {
    return { status: 'LEFT', reason: 'HR_UNAVAILABLE' };
  }

  const record = pickHrRecord(records);
  const unit = record?.unidade ? matchUnitForHr(record.unidade, units) : null;

  if (!record || !unit) {
    return { status: 'LEFT', reason: 'HR_UNIT_NOT_FOUND' };
  }

  // v.28: o setor do RH sem o código da unidade ("FROTA - JZ" → "Frota"); é o nome do time padrão que fica na escolha.
  const setor = record.setor?.trim() ? teamNameFromHrSetor(record.setor, unit.hrUnitName) : '';
  const standardName = findStandardTeamName(setor, standardNames);
  const team = standardName
    ? matchStandardTeams(
        unit.teams.filter((item) => !isCollaboratorContractTeamUrl(item.url)),
        [standardName],
      )[0].team
    : null;

  return {
    status: 'PLACE',
    organisationId: unit.organisationId,
    teamId: team?.id ?? null,
    setor: team ? standardName : null,
  };
};

export type PrimaryDecision =
  | { status: 'PRIMARY'; organisationId: string }
  | { status: 'LEFT'; reason: 'HR_UNAVAILABLE' };

/**
 * Unidade principal de quem já está em unidades e ainda não tem escolha (regra 4 da passagem): a do RH, se estiver
 * entre elas; senão, a primeira. `organisationIds` vem na ordem do time de menor id (as unidades sem time no fim).
 * Numa unidade só, é ela. Em várias, com vínculo de CPF e o RH fora do ar: fica para a próxima vez (`HR_UNAVAILABLE`),
 * para o RH não perder a vez por uma queda.
 */
export const decidePrimaryUnit = ({
  organisationIds,
  hasCpfLink,
  hrAvailable,
  hrOrganisationId,
}: {
  organisationIds: string[];
  hasCpfLink: boolean;
  hrAvailable: boolean;
  hrOrganisationId: string | null;
}): PrimaryDecision | null => {
  if (organisationIds.length === 0) {
    return null;
  }

  if (organisationIds.length === 1) {
    return { status: 'PRIMARY', organisationId: organisationIds[0] };
  }

  if (hasCpfLink && !hrAvailable) {
    return { status: 'LEFT', reason: 'HR_UNAVAILABLE' };
  }

  if (hrOrganisationId && organisationIds.includes(hrOrganisationId)) {
    return { status: 'PRIMARY', organisationId: hrOrganisationId };
  }

  return { status: 'PRIMARY', organisationId: organisationIds[0] };
};

/** O mesmo nome de time de `getPrimaryUnitTeam` (`visibility/unit-team.ts`) e da tela "Suas unidades". */
const normalizeTeamName = foldTeamName;

export type PersonUnitTeam = { teamId: number; organisationId: string; name: string };

/**
 * O destino dos documentos da pessoa (v.30: estrito, a mesma regra de `getPrimaryUnitTeamForMove`), sem banco, para a
 * prévia e o botão caírem no mesmo time: na unidade principal, o time do setor escolhido (se a pessoa está nele), senão o
 * de menor id dela lá. Sem time na unidade principal, ou sem unidade principal: null (o documento fica e a prévia mostra
 * `NO_TEAM_IN_PRIMARY`). Nunca um time de outra unidade: o primeiro time de unidade da pessoa só vale para navegar
 * (`getPrimaryUnitTeam`), nunca para mover. `teams`: os times de unidade da pessoa (sem o "Contratos para
 * colaboradores").
 */
export const pickPrimaryUnitTeamForMove = ({
  primaryOrganisationId,
  setor,
  teams,
  hrUnitName,
}: {
  primaryOrganisationId: string | null;
  setor: string | null;
  teams: PersonUnitTeam[];
  /** v.28: a "Unidade no RH" da unidade principal (o setor gravado pode ter o sufixo do código). */
  hrUnitName?: string | null;
}): number | null => {
  if (!primaryOrganisationId) {
    return null;
  }

  const inPrimary = teams
    .filter((team) => team.organisationId === primaryOrganisationId)
    .sort((a, b) => a.teamId - b.teamId);
  const key = setor ? normalizeTeamName(setor) : null;
  const hrKey = setor ? hrSetorKey(setor, hrUnitName) : null;
  const team =
    (key && inPrimary.find((item) => normalizeTeamName(item.name) === key)) ||
    (hrKey && inPrimary.find((item) => hrSetorKey(item.name, hrUnitName) === hrKey)) ||
    inPrimary[0];

  return team?.teamId ?? null;
};

export type LeftPerson = { userId: number; reason: OrganizeLeftReason; count: number };

/**
 * Quem fica de fora e por quê, com quantos envelopes dele ficam no pessoal. Junta os motivos do passo 1 (`left`) com
 * todo dono de envelope que fica: com unidade principal mas sem time (`targets` tem a pessoa, com null),
 * `NO_TEAM_IN_PRIMARY`; sem unidade principal, `NO_PRIMARY_UNIT`; só com versões em times diferentes,
 * `VERSIONS_IN_DIFFERENT_TEAMS`. Assim nenhum documento fica sem dono e motivo na prévia. Mais envelopes primeiro; no
 * empate, a conta mais nova primeiro.
 */
export const explainLeftPeople = (
  left: { userId: number; reason: OrganizeLeftReason }[],
  plan: Pick<PersonalMovePlan, 'stays' | 'conflicts'>,
  targets: ReadonlyMap<number, number | null>,
): LeftPerson[] => {
  const stays = new Map(countByOwner(plan.stays).map((owner) => [owner.userId, owner.count]));
  const conflicts = new Map(countByOwner(plan.conflicts).map((owner) => [owner.userId, owner.count]));
  const reasons = new Map(left.map((person) => [person.userId, person.reason]));

  for (const userId of stays.keys()) {
    if (!reasons.has(userId)) {
      reasons.set(userId, targets.has(userId) ? 'NO_TEAM_IN_PRIMARY' : 'NO_PRIMARY_UNIT');
    }
  }

  for (const userId of conflicts.keys()) {
    if (!reasons.has(userId)) {
      reasons.set(userId, 'VERSIONS_IN_DIFFERENT_TEAMS');
    }
  }

  return [...reasons.entries()]
    .map(([userId, reason]) => ({ userId, reason, count: (stays.get(userId) ?? 0) + (conflicts.get(userId) ?? 0) }))
    .sort((a, b) => b.count - a.count || b.userId - a.userId);
};
