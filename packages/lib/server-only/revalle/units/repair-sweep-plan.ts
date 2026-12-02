import type { InvoiceChainRow } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';

/**
 * REVALLE (v.30): o plano de "Reparar a mudança de 01/12", sem banco. Até a v.29, levar o espaço pessoal de uma pessoa
 * levava o de todas (ver `chainEnvelopeWhere`) para o time dela. O reparo devolve ao espaço pessoal do dono o que saiu
 * de lá para um lugar errado; depois o "Organizar pelo RH" (corrigido) leva cada um para a unidade principal certa.
 *
 * Volta: o envelope cujo último evento de mudança é a saída do espaço pessoal (REVALLE_MOVED_TO_UNIT sem unidade de
 * origem), que ainda está no time para onde aquele evento o levou, e esse time não é da unidade principal do dono (ou o
 * dono não tem time nela, ou é o admin do sistema). Fica: o que alguém mudou depois à mão ("Mudar de unidade", "Levar
 * também as notas": evento com unidade de origem), o que já foi devolvido, o que mudou de time sem evento, o documento
 * de uso do sistema e a cadeia com versões que não voltam.
 */

export type LastMoveEvent = {
  envelopeId: string;
  kind: 'MOVED' | 'REVERTED';
  /** Unidade de origem gravada: presente quando a mudança foi de uma unidade para outra (ação do admin). */
  fromUnitName: string | null;
  fromTeamId: number | null;
  toTeamId: number | null;
};

export type RepairRow = InvoiceChainRow;

export type RepairInput = {
  /** O último evento de mudança de cada envelope que já saiu do espaço pessoal alguma vez. */
  events: LastMoveEvent[];
  /** Os envelopes desses eventos e as versões ligadas a eles. */
  rows: RepairRow[];
  /** A organização de cada time (os atuais e os de origem). */
  organisationOfTeam: ReadonlyMap<number, string>;
  /** Os times de organização pessoal que existem (de origem). */
  personalTeamIds: ReadonlySet<number>;
  /** A organização do destino estrito de cada dono (`getPrimaryUnitTeamForMove`); null: nenhum (ou admin do sistema). */
  primaryOrganisationByUser: ReadonlyMap<number, string | null>;
  /** Os times pessoais de cada dono (o primeiro é o padrão). */
  personalTeamsByUser: ReadonlyMap<number, number[]>;
  /** Envelopes de uso do sistema (Patrimônio, contrato para colaboradores). */
  systemIds: ReadonlySet<string>;
};

export type RepairChain = {
  ownerUserId: number;
  /** Os envelopes que voltam, com o time em que estão agora (conferido de novo na gravação). */
  envelopes: { id: string; teamId: number }[];
  toTeamId: number;
};

export type RepairPlan = {
  chains: RepairChain[];
  skipped: {
    /** Mudado depois por uma pessoa (evento com unidade de origem). */
    humanMoved: number;
    /** Já devolvido por um reparo anterior. */
    reverted: number;
    /** Não está mais no time para onde o evento o levou. */
    movedSince: number;
    system: number;
    /** Versões ligadas que não voltam (estão num lugar certo). */
    conflict: number;
    /** O dono não tem espaço pessoal. */
    noPersonalTeam: number;
  };
};

const isWrongPlace = (row: RepairRow, input: RepairInput): boolean => {
  const primary = input.primaryOrganisationByUser.get(row.userId) ?? null;

  return primary === null || input.organisationOfTeam.get(row.teamId) !== primary;
};

/** O envelope volta? Devolve o motivo de ficar, ou null quando volta. */
const classify = (
  row: RepairRow,
  event: LastMoveEvent | undefined,
  input: RepairInput,
): keyof RepairPlan['skipped'] | 'correct' | null => {
  if (!event) {
    return 'correct';
  }

  if (event.kind === 'REVERTED') {
    return 'reverted';
  }

  const fromPersonal =
    event.fromUnitName === null &&
    (event.fromTeamId === null ||
      input.personalTeamIds.has(event.fromTeamId) ||
      !input.organisationOfTeam.has(event.fromTeamId));

  if (!fromPersonal) {
    return 'humanMoved';
  }

  if (event.toTeamId !== row.teamId) {
    return 'movedSince';
  }

  if (input.systemIds.has(row.id)) {
    return 'system';
  }

  return isWrongPlace(row, input) ? null : 'correct';
};

export const planSweepRepair = (input: RepairInput): RepairPlan => {
  const plan: RepairPlan = {
    chains: [],
    skipped: { humanMoved: 0, reverted: 0, movedSince: 0, system: 0, conflict: 0, noPersonalTeam: 0 },
  };
  const eventById = new Map(input.events.map((event) => [event.envelopeId, event]));

  for (const chain of groupEnvelopeChains(input.rows)) {
    const ownerUserId = chain[0].userId;
    const personalTeams = input.personalTeamsByUser.get(ownerUserId) ?? [];
    const verdicts = chain.map((row) => ({ row, verdict: classify(row, eventById.get(row.id), input) }));
    const back = verdicts.filter((item) => item.verdict === null);

    if (back.length === 0) {
      for (const item of verdicts) {
        if (item.verdict && item.verdict !== 'correct') {
          plan.skipped[item.verdict] += 1;
        }
      }

      continue;
    }

    // Uma versão que fica num time de unidade (certo, ou mudada à mão) segura a cadeia: as versões andam juntas. A que já
    // está no espaço pessoal do dono não segura.
    const holds = verdicts.some((item) => item.verdict !== null && !personalTeams.includes(item.row.teamId));

    if (holds) {
      plan.skipped.conflict += back.length;
      continue;
    }

    if (personalTeams.length === 0) {
      plan.skipped.noPersonalTeam += back.length;
      continue;
    }

    // O time pessoal gravado no evento, se ainda é do dono; senão o espaço pessoal atual dele.
    const recorded = eventById.get(back[0].row.id)?.fromTeamId ?? null;
    const toTeamId = recorded !== null && personalTeams.includes(recorded) ? recorded : personalTeams[0];

    plan.chains.push({
      ownerUserId,
      envelopes: back.map((item) => ({ id: item.row.id, teamId: item.row.teamId })),
      toTeamId,
    });
  }

  return plan;
};
