import type { InvoiceChainRow } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';

/**
 * REVALLE (v.30): o plano de "Reparar a mudança de 01/12", sem banco. Até a v.29, levar o espaço pessoal de uma pessoa
 * levava o de todas (ver `chainEnvelopeWhere`) para o time dela. O reparo devolve ao espaço pessoal do dono o que a
 * varrida pôs num lugar errado; depois o "Organizar pelo RH" (corrigido) leva cada um para o time certo.
 *
 * Só a assinatura da varrida volta (`findSweptEventIds`): um evento REVALLE_MOVED_TO_UNIT de saída do espaço pessoal
 * (sem unidade de origem), de antes da v.30 (sem a marca `v`), num lote que levou envelopes de MAIS DE UM dono para o
 * mesmo time, pelo mesmo admin. O mover certo leva uma cadeia (um dono) por vez.
 *
 * Volta: o envelope cujo último evento de mudança é esse evento da varrida, que ainda está no time para onde ele o
 * levou, quando esse time não é o time estrito do dono (`getPrimaryUnitTeamForMove`: o do setor na unidade principal,
 * senão o de menor id lá) ou o dono não tem um (ou é o admin do sistema). A mesma unidade com outro time também volta.
 * Fica: o que alguém mudou depois (à mão, com unidade de origem; ou pela v.30, com a marca), o que já foi devolvido, o
 * que mudou de time sem evento, o mover que não foi da varrida, o documento de uso do sistema e a cadeia com versões
 * que não voltam.
 */

/** Distância máxima entre dois eventos seguidos do mesmo lote (mesmo destino e mesmo admin). */
export const SWEEP_GAP_MS = 10_000;

export type UnmarkedMoveEvent = {
  id: string;
  createdAt: Date;
  /** Quem moveu (`DocumentAuditLog.userId`; 0 sem ninguém). */
  actorId: number;
  toTeamId: string | null;
  /** O dono do envelope (`Envelope.userId`). */
  ownerUserId: number;
};

/**
 * Os eventos da varrida, entre os eventos de saída do espaço pessoal sem a marca da v.30. Agrupa por destino e admin e,
 * dentro de cada grupo, em ordem de `createdAt`, corta um lote novo quando o evento seguinte vem mais de `gapMs` depois
 * do anterior (ilhas). Um lote com envelopes de MAIS DE UM dono é da varrida (ela levou o espaço pessoal de todo mundo
 * numa gravação só); o lote de um dono só é o mover certo (uma cadeia por vez) e nunca volta. Não depende do instante
 * exato: os eventos de uma gravação podem diferir em milissegundos.
 */
export const findSweptEventIds = (events: UnmarkedMoveEvent[], gapMs = SWEEP_GAP_MS): Set<string> => {
  const groups = new Map<string, UnmarkedMoveEvent[]>();

  for (const event of events) {
    const key = `${event.toTeamId ?? ''}|${event.actorId}`;
    const list = groups.get(key) ?? [];

    list.push(event);
    groups.set(key, list);
  }

  const swept = new Set<string>();

  for (const list of groups.values()) {
    const ordered = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    let island: UnmarkedMoveEvent[] = [];

    const close = () => {
      if (new Set(island.map((event) => event.ownerUserId)).size > 1) {
        for (const event of island) {
          swept.add(event.id);
        }
      }

      island = [];
    };

    for (const event of ordered) {
      const previous = island.at(-1);

      if (previous && event.createdAt.getTime() - previous.createdAt.getTime() > gapMs) {
        close();
      }

      island.push(event);
    }

    close();
  }

  return swept;
};

export type LastMoveEvent = {
  /** Id do evento (para conferir se é da varrida). */
  id: string;
  envelopeId: string;
  kind: 'MOVED' | 'REVERTED';
  /** Unidade de origem gravada: presente quando a mudança foi de uma unidade para outra (ação do admin). */
  fromUnitName: string | null;
  fromTeamId: number | null;
  toTeamId: number | null;
  /** Gravado pela v.30 ou depois (marca `v` no evento). */
  isV30: boolean;
};

export type RepairRow = InvoiceChainRow;

export type RepairInput = {
  /** O último evento de mudança de cada envelope que já saiu do espaço pessoal alguma vez. */
  events: LastMoveEvent[];
  /** Os eventos que são da varrida (lote de vários donos; ver `repair-sweep.ts`). */
  sweptEventIds: ReadonlySet<string>;
  /** Os envelopes desses eventos e as versões ligadas a eles. */
  rows: RepairRow[];
  /** Os times pessoais que existem (de origem). */
  personalTeamIds: ReadonlySet<number>;
  /** Times que existem (de origem). */
  existingTeamIds: ReadonlySet<number>;
  /** O time estrito de cada dono (`getPrimaryUnitTeamForMove`); null: nenhum (ou admin do sistema). */
  primaryTeamByUser: ReadonlyMap<number, number | null>;
  /** Os times pessoais de cada dono (o primeiro é o padrão). */
  personalTeamsByUser: ReadonlyMap<number, number[]>;
  /** Envelopes de uso do sistema (Patrimônio, contrato para colaboradores). */
  systemIds: ReadonlySet<string>;
};

export type RepairChain = {
  ownerUserId: number;
  /** Toda a cadeia como foi lida (a gravação lê de novo e recusa se mudou). */
  chainIds: string[];
  /** Os envelopes que voltam, com o time em que estão agora (conferido de novo na gravação). */
  envelopes: { id: string; teamId: number }[];
  toTeamId: number;
  /** O dono não tem time na unidade principal: depois do "Organizar pelo RH", fica no espaço pessoal. */
  staysPersonal: boolean;
};

export type RepairPlan = {
  chains: RepairChain[];
  skipped: {
    /** Mudado depois por uma pessoa (evento com unidade de origem). */
    humanMoved: number;
    /** Já devolvido por um reparo anterior. */
    reverted: number;
    /** Mudado depois pela v.30, ou não está mais no time para onde o evento o levou. */
    movedSince: number;
    /** Saiu do espaço pessoal sozinho (mover certo de um dono só): não é da varrida. */
    notSweep: number;
    system: number;
    /** Versões ligadas que não voltam (estão num lugar certo). */
    conflict: number;
    /** O dono não tem espaço pessoal. */
    noPersonalTeam: number;
  };
};

type Verdict = keyof RepairPlan['skipped'] | 'correct' | 'back';

const classify = (row: RepairRow, event: LastMoveEvent | undefined, input: RepairInput): Verdict => {
  if (!event) {
    return 'correct';
  }

  if (event.kind === 'REVERTED') {
    return 'reverted';
  }

  if (event.fromUnitName !== null) {
    return 'humanMoved';
  }

  if (event.isV30) {
    return 'movedSince';
  }

  const fromPersonal =
    event.fromTeamId === null ||
    input.personalTeamIds.has(event.fromTeamId) ||
    !input.existingTeamIds.has(event.fromTeamId);

  if (!fromPersonal) {
    return 'humanMoved';
  }

  if (!input.sweptEventIds.has(event.id)) {
    return 'notSweep';
  }

  if (event.toTeamId !== row.teamId) {
    return 'movedSince';
  }

  if (input.systemIds.has(row.id)) {
    return 'system';
  }

  const primaryTeam = input.primaryTeamByUser.get(row.userId) ?? null;

  return primaryTeam === null || row.teamId !== primaryTeam ? 'back' : 'correct';
};

export const planSweepRepair = (input: RepairInput): RepairPlan => {
  const plan: RepairPlan = {
    chains: [],
    skipped: { humanMoved: 0, reverted: 0, movedSince: 0, notSweep: 0, system: 0, conflict: 0, noPersonalTeam: 0 },
  };
  const eventById = new Map(input.events.map((event) => [event.envelopeId, event]));

  for (const chain of groupEnvelopeChains(input.rows)) {
    const ownerUserId = chain[0].userId;
    const personalTeams = input.personalTeamsByUser.get(ownerUserId) ?? [];
    const verdicts = chain.map((row) => ({ row, verdict: classify(row, eventById.get(row.id), input) }));
    const back = verdicts.filter((item) => item.verdict === 'back');

    if (back.length === 0) {
      for (const item of verdicts) {
        if (item.verdict !== 'correct' && item.verdict !== 'back') {
          plan.skipped[item.verdict] += 1;
        }
      }

      continue;
    }

    // Uma versão que fica num time de unidade (certo, ou mudada depois) segura a cadeia: as versões andam juntas. A que
    // já está no espaço pessoal do dono não segura.
    const holds = verdicts.some((item) => item.verdict !== 'back' && !personalTeams.includes(item.row.teamId));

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
      chainIds: chain.map((row) => row.id),
      envelopes: back.map((item) => ({ id: item.row.id, teamId: item.row.teamId })),
      toTeamId,
      staysPersonal: (input.primaryTeamByUser.get(ownerUserId) ?? null) === null,
    });
  }

  return plan;
};
