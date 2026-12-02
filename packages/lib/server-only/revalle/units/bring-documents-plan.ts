import { chainHead, type InvoiceChainRow } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';
import type { ChainMove } from './person-documents-plan';

/**
 * REVALLE (v.32): o plano de "Levar os documentos para o time de cada pessoa", sem banco. A decisão é por cadeia (o envio e
 * as versões dele) e pelo dono dela, nunca por time ou por espaço:
 * - documento numa unidade em que o dono está: o time padrão dele naquela unidade;
 * - numa unidade em que ele não está, ou no espaço pessoal: o time padrão dele na unidade principal;
 * - fica: o que o admin mudou à mão para uma unidade em que o dono não está (ou pode ter mudado: a nota que saiu do espaço
 *   pessoal antes da v.32 tem o mesmo evento em "Mudar de unidade" e em "Organizar"), modelo de time padrão, documento do sistema,
 *   o espaço pessoal do admin, o que está fora das unidades e o dono sem time padrão para onde ir.
 * Rodar de novo com o resultado aplicado não leva nada.
 */

export type BringRow = InvoiceChainRow & { isTemplate: boolean; isInvoice: boolean };

export type BringTeam = {
  organisationId: string;
  /** Time de unidade, do espaço pessoal, ou outro (fora das unidades e "Contratos para colaboradores"). */
  kind: 'UNIT' | 'PERSONAL' | 'OTHER';
  isStandard: boolean;
};

export type BringPerson = {
  isSystemAdmin: boolean;
  /** Unidades de que a pessoa é membro. */
  unitIds: ReadonlySet<string>;
  /** O time padrão da pessoa em cada unidade (só onde é um só). */
  standardTeamByUnit: ReadonlyMap<string, number>;
  primaryUnitId: string | null;
};

export const BRING_STAY_REASONS = [
  'NO_STANDARD_TEAM',
  'NO_TEAM_IN_UNIT',
  'NO_TEAM_IN_PRIMARY',
  'HUMAN_MOVED',
  'MAYBE_HUMAN_MOVED',
  'STANDARD_TEMPLATE',
  'SYSTEM',
  'ADMIN_PERSONAL',
  'OUTSIDE_UNITS',
  'OTHER_OWNER',
] as const;

export type BringStayReason = (typeof BRING_STAY_REASONS)[number];

export type BringPlan = {
  chains: ChainMove[];
  /** As notas fiscais (cadeias) que mudam de unidade: muda qual Financeiro as vê. Origem null: espaço pessoal. */
  invoiceUnitChanges: {
    envelopeId: string;
    ownerUserId: number;
    fromOrganisationId: string | null;
    toOrganisationId: string;
  }[];
  stays: { ownerUserId: number; reason: BringStayReason; count: number; envelopeId: string }[];
};

type Decision =
  | { stay: BringStayReason }
  | { toTeamId: number; toOrganisationId: string; fromOrganisationId: string | null };

const decide = (
  chain: BringRow[],
  {
    teams,
    people,
    systemIds,
    humanMovedIds,
    maybeHumanMovedIds,
  }: {
    teams: ReadonlyMap<number, BringTeam>;
    people: ReadonlyMap<number, BringPerson>;
    systemIds: ReadonlySet<string>;
    humanMovedIds: ReadonlySet<string>;
    maybeHumanMovedIds: ReadonlySet<string>;
  },
): Decision => {
  const ownerUserId = chain[0].userId;

  if (chain.some((row) => row.userId !== ownerUserId)) {
    return { stay: 'OTHER_OWNER' };
  }

  if (chain.some((row) => systemIds.has(row.id))) {
    return { stay: 'SYSTEM' };
  }

  const places = chain.map((row) => ({ row, team: teams.get(row.teamId) }));

  if (places.some(({ team }) => !team || team.kind === 'OTHER')) {
    return { stay: 'OUTSIDE_UNITS' };
  }

  const person = people.get(ownerUserId);

  if (person?.isSystemAdmin && places.some(({ team }) => team?.kind === 'PERSONAL')) {
    return { stay: 'ADMIN_PERSONAL' };
  }

  if (places.some(({ row, team }) => row.isTemplate && team?.isStandard)) {
    return { stay: 'STANDARD_TEMPLATE' };
  }

  if (!person || person.standardTeamByUnit.size === 0) {
    return { stay: 'NO_STANDARD_TEAM' };
  }

  const isOutsideHerUnits = (team: BringTeam | undefined) =>
    team?.kind === 'UNIT' && !person.unitIds.has(team.organisationId);

  if (places.some(({ row, team }) => humanMovedIds.has(row.id) && isOutsideHerUnits(team))) {
    return { stay: 'HUMAN_MOVED' };
  }

  if (
    chain.some((row) => row.isInvoice) &&
    places.some(({ row, team }) => maybeHumanMovedIds.has(row.id) && isOutsideHerUnits(team))
  ) {
    return { stay: 'MAYBE_HUMAN_MOVED' };
  }

  // Onde a cadeia está: a versão mais nova que está numa unidade; sem nenhuma, o espaço pessoal.
  const inUnit = chain.filter((row) => teams.get(row.teamId)?.kind === 'UNIT');
  const fromOrganisationId = inUnit.length > 0 ? (teams.get(chainHead(inUnit).teamId)?.organisationId ?? null) : null;
  const isHerUnit = fromOrganisationId !== null && person.unitIds.has(fromOrganisationId);
  const toOrganisationId = isHerUnit ? fromOrganisationId : person.primaryUnitId;
  const toTeamId = toOrganisationId ? person.standardTeamByUnit.get(toOrganisationId) : undefined;

  if (!toOrganisationId || toTeamId === undefined) {
    return { stay: isHerUnit ? 'NO_TEAM_IN_UNIT' : 'NO_TEAM_IN_PRIMARY' };
  }

  return { toTeamId, toOrganisationId, fromOrganisationId };
};

export const planBringDocuments = ({
  rows,
  ...context
}: {
  rows: BringRow[];
  teams: ReadonlyMap<number, BringTeam>;
  people: ReadonlyMap<number, BringPerson>;
  /** Documentos de uso do sistema (Patrimônio, contrato para colaboradores, representante). */
  systemIds: ReadonlySet<string>;
  /** Envelopes que chegaram à unidade atual por escolha à mão do admin. */
  humanMovedIds: ReadonlySet<string>;
  /** Saíram do espaço pessoal na v.30 ou v.31, sem o que diga se foi o "Organizar" ou o admin à mão (só notas contam). */
  maybeHumanMovedIds: ReadonlySet<string>;
}): BringPlan => {
  const plan: BringPlan = { chains: [], invoiceUnitChanges: [], stays: [] };

  for (const chain of groupEnvelopeChains(rows)) {
    const ownerUserId = chain[0].userId;
    const decision = decide(chain, context);

    if ('stay' in decision) {
      plan.stays.push({
        ownerUserId,
        reason: decision.stay,
        count: chain.length,
        envelopeId: chainHead(chain).id,
      });
      continue;
    }

    const moves = chain
      .filter((row) => row.teamId !== decision.toTeamId)
      .map((row) => ({ id: row.id, fromTeamId: row.teamId }));

    if (moves.length === 0) {
      continue;
    }

    plan.chains.push({ chainIds: chain.map((row) => row.id), ownerUserId, toTeamId: decision.toTeamId, moves });

    if (decision.fromOrganisationId !== decision.toOrganisationId && chain.some((row) => row.isInvoice)) {
      plan.invoiceUnitChanges.push({
        envelopeId: chainHead(chain).id,
        ownerUserId,
        fromOrganisationId: decision.fromOrganisationId,
        toOrganisationId: decision.toOrganisationId,
      });
    }
  }

  return plan;
};
