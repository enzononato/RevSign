import { OrganisationType, type Prisma } from '@prisma/client';

/**
 * REVALLE (v.27, v.30): os filtros de envelope de "Organizar pelo RH" e dos movers de unidade, sem banco (testáveis).
 */

/**
 * O time "Contratos para colaboradores" (v.22) fica na organização pessoal do admin e nunca sai de lá (o mesmo critério
 * de `isCollaboratorContractTeamUrl`; o prefixo inteiro é reservado, então não pega time de ninguém).
 */
export const COLLABORATOR_CONTRACT_TEAM_URL_PREFIX = 'contratos-colab-';

/**
 * O que é de uso do sistema e nunca sai do lugar, mesmo que a variável de ambiente falte ou esteja errada:
 * - o espaço pessoal da conta de serviço do Patrimônio (`NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL`, a mesma de
 *   `getPatrimonioSender`, aqui sem log quando falta). Ela nunca entra em unidade pelo RH;
 * - por marca no próprio envelope: termo do Patrimônio, modelo e documentos do contrato para colaboradores (v.21, que
 *   podiam nascer no time pessoal do admin) e o documento do representante.
 */
export type SystemAccounts = {
  patrimonioUserId: number | null;
  /** A variável está definida, mas nenhuma conta tem esse e-mail (a prévia avisa). */
  patrimonioAccountMissing: boolean;
  representativeEnvelopeIds: string[];
};

export const isSystemAccount = (system: SystemAccounts, userId: number) => system.patrimonioUserId === userId;

export const personalSpaceTeamWhere = {
  organisation: { type: OrganisationType.PERSONAL, revalleUnit: { is: null } },
} satisfies Prisma.TeamWhereInput;

/**
 * Envelope do espaço pessoal: documento ou modelo (qualquer situação, também o excluído pelo remetente: levar só parte
 * de uma cadeia separaria as versões) num time de organização pessoal que não é unidade, fora os de uso do sistema. O
 * que foi apagado de vez já não existe.
 */
export const personalEnvelopeWhere = (system: SystemAccounts): Prisma.EnvelopeWhereInput => ({
  team: {
    organisation: {
      ...personalSpaceTeamWhere.organisation,
      ...(system.patrimonioUserId !== null ? { NOT: { ownerUserId: system.patrimonioUserId } } : {}),
    },
    NOT: { url: { startsWith: COLLABORATOR_CONTRACT_TEAM_URL_PREFIX } },
  },
  revallePatrimonioTermo: { is: null },
  revalleCollaboratorContract: { is: null },
  revalleBulkSendQueue: { is: null },
  ...(system.representativeEnvelopeIds.length > 0 ? { id: { notIn: system.representativeEnvelopeIds } } : {}),
});

/**
 * v.30: envelope de uso do sistema, esteja onde estiver (o mesmo critério do filtro do pessoal): termo do Patrimônio,
 * modelo e documentos do contrato para colaboradores, documento do representante, time "Contratos para colaboradores" e
 * o espaço pessoal da conta do Patrimônio. Nunca muda de unidade.
 */
export const systemEnvelopeWhere = (system: SystemAccounts): Prisma.EnvelopeWhereInput => ({
  OR: [
    { revallePatrimonioTermo: { isNot: null } },
    { revalleCollaboratorContract: { isNot: null } },
    { revalleBulkSendQueue: { isNot: null } },
    { team: { url: { startsWith: COLLABORATOR_CONTRACT_TEAM_URL_PREFIX } } },
    ...(system.patrimonioUserId !== null
      ? [{ team: { organisation: { type: OrganisationType.PERSONAL, ownerUserId: system.patrimonioUserId } } }]
      : []),
    ...(system.representativeEnvelopeIds.length > 0 ? [{ id: { in: system.representativeEnvelopeIds } }] : []),
  ],
});

/**
 * Os envelopes `envelopeIds` que ainda casam com `where`. Sempre com `AND`: `{ id: { in }, ...where }` perde a lista
 * quando `where` também tem `id` (o filtro do pessoal tem, com os documentos do representante), e a consulta passa a
 * pegar tudo o que casa com `where`. Foi o que levou documentos de todo o espaço pessoal para o time de uma pessoa só
 * no "Organizar pelo RH" da v.27 (corrigido na v.30).
 */
export const chainEnvelopeWhere = (
  envelopeIds: string[],
  where: Prisma.EnvelopeWhereInput,
): Prisma.EnvelopeWhereInput => ({
  AND: [{ id: { in: envelopeIds } }, where],
});
