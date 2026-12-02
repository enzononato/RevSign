import type { InvoiceChainRow } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';

/** REVALLE (v.32): o plano de "documentos acompanham a pessoa", sem banco. */

export type ChainMove = {
  /** A cadeia inteira como foi lida (a gravação lê de novo e recusa se mudou). */
  chainIds: string[];
  ownerUserId: number;
  toTeamId: number;
  /** Os envelopes que saem, com o time em que estão (conferido de novo na gravação). */
  moves: { id: string; fromTeamId: number }[];
};

/**
 * `rows`: as versões ligadas aos documentos da pessoa no time antigo. Vai a cadeia inteira que está nos times da unidade
 * (`unitTeamIds`) e ainda não está no destino. A versão que está noutra unidade ou no espaço pessoal fica onde está (nunca
 * entre unidades). Cadeia com versão de outra pessoa não sai do lugar.
 */
export const planFollowPerson = ({
  rows,
  ownerUserId,
  toTeamId,
  unitTeamIds,
}: {
  rows: InvoiceChainRow[];
  ownerUserId: number;
  toTeamId: number;
  unitTeamIds: ReadonlySet<number>;
}): { chains: ChainMove[]; otherOwnerCount: number } => {
  const chains: ChainMove[] = [];
  let otherOwnerCount = 0;

  for (const chain of groupEnvelopeChains(rows)) {
    if (chain.some((row) => row.userId !== ownerUserId)) {
      otherOwnerCount += chain.filter((row) => row.userId === ownerUserId).length;
      continue;
    }

    const moves = chain
      .filter((row) => row.teamId !== toTeamId && unitTeamIds.has(row.teamId))
      .map((row) => ({ id: row.id, fromTeamId: row.teamId }));

    if (moves.length > 0) {
      chains.push({ chainIds: chain.map((row) => row.id), ownerUserId, toTeamId, moves });
    }
  }

  return { chains, otherOwnerCount };
};
