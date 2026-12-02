import type { PersonalEnvelopeRow } from './organize-by-hr-plan';

/**
 * REVALLE (v.30): "Mudar de unidade" (página da nota, só o admin) e "Levar também as notas" (Pessoas → Editar), sem
 * banco. A nota anda sempre com as versões dela (a mesma cadeia de "Organizar pelo RH"), estejam onde estiverem.
 */

export type InvoiceChainRow = PersonalEnvelopeRow & { teamId: number; deletedAt: Date | null };

/** As versões ligadas (anterior e seguinte) às linhas lidas que ainda não foram vistas. */
export const nextChainFrontier = (
  rows: Pick<PersonalEnvelopeRow, 'id' | 'previousEnvelopeId' | 'supersededByEnvelopeId'>[],
  seen: ReadonlySet<string>,
): string[] => {
  const next = new Set<string>();

  for (const row of rows) {
    for (const id of [row.id, row.previousEnvelopeId, row.supersededByEnvelopeId]) {
      if (id && !seen.has(id)) {
        next.add(id);
      }
    }
  }

  return [...next];
};

/** O que sai do lugar: as versões que ainda não estão no time de destino. */
export const planChainMove = (
  chain: Pick<InvoiceChainRow, 'id' | 'teamId'>[],
  toTeamId: number,
): { moveIds: string[]; alreadyIds: string[] } => ({
  moveIds: chain.filter((row) => row.teamId !== toTeamId).map((row) => row.id),
  alreadyIds: chain.filter((row) => row.teamId === toTeamId).map((row) => row.id),
});

/**
 * A versão que representa a nota na lista: a mais nova que não foi excluída; se todas foram, a mais nova. A cadeia vem em
 * ordem de criação (`groupEnvelopeChains`).
 */
export const chainHead = <T extends Pick<InvoiceChainRow, 'createdAt' | 'deletedAt' | 'id'>>(chain: T[]): T => {
  const byNewest = [...chain].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));

  return byNewest.find((row) => row.deletedAt === null) ?? byNewest[0];
};

/** O motivo do admin: sem espaços sobrando e vazio vira null (o histórico só mostra o que foi escrito). */
export const normalizeMoveReason = (reason: string | null | undefined): string | null => {
  const text = reason?.replace(/\s+/g, ' ').trim() ?? '';

  return text === '' ? null : text;
};
