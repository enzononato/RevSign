import type { InvoiceChainRow } from './move-invoice-unit-plan';
import { groupEnvelopeChains } from './organize-by-hr-plan';

/** REVALLE (v.32): o plano de "Juntar em…", sem banco. */

export type MergePersonFacts = {
  /** O time padrão que ela escolheu na tela e ainda está sendo gravado (a escolha já está confirmada), ou null. */
  chosen?: string | null;
  /** O nome do time padrão em que já está nesta unidade (o de menor id), ou null. */
  standardHere: string | null;
  /** O nome do time padrão dela em outra unidade, ou null. */
  standardElsewhere: string | null;
};

/**
 * Para onde vai a pessoa que sobrou no time antigo: o time padrão que ela já tem (aqui, em outra unidade ou recém-escolhido na
 * tela: um time só, com o mesmo nome em todas) vence e nunca muda; senão o escolhido pelo admin. O papel só acompanha quem vai para o escolhido e ainda não
 * está nele (nos outros, o papel é o que o TI ou a pessoa já definiu lá; quem entra é Membro).
 */
export const decideMergePerson = (
  facts: MergePersonFacts,
  targetName: string,
): { teamName: string; keepsOldRole: boolean; hasStandardTeam: boolean } => {
  const own = facts.standardHere ?? facts.standardElsewhere ?? facts.chosen ?? null;

  return { teamName: own ?? targetName, keepsOldRole: own === null, hasStandardTeam: own !== null };
};

export type MergeChain = {
  /** A cadeia inteira como foi lida (a gravação lê de novo e recusa se mudou). */
  chainIds: string[];
  toTeamId: number;
  /** Os envelopes que saem do time antigo, com o dono de cada um. */
  moves: { id: string; userId: number }[];
};

/**
 * O que está no time antigo vai para o escolhido. Se outra versão da mesma nota já está noutro time padrão da unidade
 * (acompanhou a pessoa), vai para lá: as versões ficam juntas. Versões de outros lugares não se mexem.
 */
export const planMergeEnvelopes = ({
  rows,
  fromTeamId,
  toTeamId,
  standardTeamIds,
}: {
  rows: InvoiceChainRow[];
  fromTeamId: number;
  toTeamId: number;
  /** Os times padrão da unidade. */
  standardTeamIds: ReadonlySet<number>;
}): MergeChain[] =>
  groupEnvelopeChains(rows).flatMap((chain) => {
    const moves = chain.filter((row) => row.teamId === fromTeamId).map((row) => ({ id: row.id, userId: row.userId }));
    const linked = [...new Set(chain.map((row) => row.teamId).filter((teamId) => standardTeamIds.has(teamId)))];

    return moves.length > 0
      ? [{ chainIds: chain.map((row) => row.id), toTeamId: linked.length === 1 ? linked[0] : toTeamId, moves }]
      : [];
  });
