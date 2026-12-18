import { prisma } from '@documenso/prisma';
import { DocumentStatus, EnvelopeType, OrganisationType, RevalleInvoiceStatus, Role } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import { clearInvoiceFileUnits } from '../invoice/invoice-unit';
import { loadPeopleUnits } from '../people/load';
import { assertNotPersonalTeam, findRevalleUnitTeams, getPrimaryUnitTeamForMove } from '../visibility/unit-team';
import { loadInvoiceChainRows, lockChain, MOVE_TX_OPTIONS } from './chain-lock';
import { chainHead, type InvoiceChainRow, normalizeMoveReason, planChainMove } from './move-invoice-unit-plan';
import { type Actor, loadActor, loadSystemAccounts, type MoveOrigin, moveChainToTeamInTx } from './organize-by-hr';
import { groupEnvelopeChains } from './organize-by-hr-plan';
import { chainEnvelopeWhere, isSystemAccount, type SystemAccounts, systemEnvelopeWhere } from './organize-by-hr-where';

/**
 * REVALLE (v.30): a nota é da unidade do time por onde saiu. Quando a pessoa muda de unidade (ou a nota é de outra
 * unidade), o admin muda a nota de lugar:
 * - "Mudar de unidade" (página da nota): a nota e todas as versões dela vão para o time escolhido de uma unidade;
 * - "Levar também as notas" (Pessoas → Editar, ao trocar a unidade principal): as notas que a pessoa enviou por times
 *   de outras unidades vão para o time da unidade principal dela (`getPrimaryUnitTeamForMove`, estrito).
 *
 * O mesmo mover de "Organizar pelo RH" (`moveChainToTeamInTx`): uma transação por cadeia, linhas travadas, sem pasta e um
 * evento REVALLE_MOVED_TO_UNIT por envelope (fora do PDF). Assinaturas, comprovantes e /verificar não dependem do time.
 * Nunca: modelo, time pessoal ou de fora de unidade como destino, documento de uso do sistema (Patrimônio, contrato para
 * colaboradores) e, na página Pessoas, as notas do admin do sistema e da conta do Patrimônio. Nada de nome, e-mail ou
 * título em log: só contagens e códigos.
 */

/** Quantas notas a página Pessoas lista no diálogo (o resto só conta). */
export const SENT_INVOICES_LIST_LIMIT = 10;

/**
 * Leva a cadeia das notas `seedIds` para `toTeamId` numa transação só. Com as linhas travadas, a cadeia é lida de novo:
 * se ganhou uma versão no meio (nova versão do Financeiro), recusa (`REVALLE_MOVE_RACE`; tentar de novo resolve). O que
 * já está no time de destino fica como está (sem evento). Devolve quantos envelopes saíram.
 */
const moveInvoiceChain = async ({
  seedIds,
  toTeamId,
  system,
  actor,
  reason,
  origin,
  requestMetadata,
  clearFileUnits = false,
}: {
  seedIds: string[];
  toTeamId: number;
  system: SystemAccounts;
  actor: Actor;
  reason: string | null;
  /** v.32: MANUAL em "Mudar de unidade" (escolha à mão do admin, que "Levar os documentos…" respeita). */
  origin: MoveOrigin;
  requestMetadata: ApiRequestMetadata | undefined;
  /** v.50: "Mudar de unidade": as notas da cadeia perdem a unidade achada pelo CNPJ (a decisão do admin vence). */
  clearFileUnits?: boolean;
}): Promise<number> =>
  await prisma.$transaction(async (tx) => {
    // A cadeia inteira travada (também contra "Corrigir conta" em andamento) e lida de novo.
    const lockedRows = await lockChain(tx, seedIds);
    const ids = lockedRows.map((row) => row.id);

    if (ids.length === 0) {
      return 0;
    }

    const [templates, systemCount] = await Promise.all([
      tx.envelope.count({ where: { id: { in: ids }, type: EnvelopeType.TEMPLATE } }),
      tx.envelope.count({ where: chainEnvelopeWhere(ids, systemEnvelopeWhere(system)) }),
    ]);

    if (templates > 0) {
      throw new AppError('REVALLE_MOVE_TEMPLATE');
    }

    if (systemCount > 0) {
      throw new AppError('REVALLE_MOVE_SYSTEM_DOCUMENT');
    }

    const { moveIds } = planChainMove(lockedRows, toTeamId);

    // v.50: todas as versões, também as que já estavam no time de destino: a nota inteira segue a unidade escolhida.
    if (clearFileUnits) {
      const target = await tx.team.findUniqueOrThrow({ where: { id: toTeamId }, select: { organisationId: true } });

      await clearInvoiceFileUnits(tx, ids, target.organisationId);
    }

    return await moveChainToTeamInTx(tx, {
      envelopeIds: moveIds,
      toTeamId,
      where: { teamId: { not: toTeamId } },
      actor,
      requestMetadata,
      reason,
      origin,
    });
  }, MOVE_TX_OPTIONS);

const invoiceNotFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });

const MOVE_ERRORS: Record<string, { message: string; statusCode: number }> = {
  REVALLE_MOVE_TEMPLATE: { message: 'Modelo não muda de unidade.', statusCode: 400 },
  REVALLE_MOVE_TARGET_NOT_UNIT: {
    message: 'Escolha um time de uma unidade (nunca um time pessoal ou de fora das unidades).',
    statusCode: 400,
  },
  REVALLE_MOVE_SYSTEM_DOCUMENT: {
    message: 'Documento do Patrimônio ou do contrato para colaboradores não muda de unidade.',
    statusCode: 400,
  },
  REVALLE_MOVE_VERSION_IN_PROGRESS: {
    message: 'A conta ou o centro de custo desta nota está sendo corrigido agora. Espere terminar e tente de novo.',
    statusCode: 409,
  },
  REVALLE_MOVE_RACE: { message: 'A nota mudou agora (nova versão ou outra mudança). Tente de novo.', statusCode: 409 },
};

/** Os erros do mover com código e texto para a tela (o resto segue como veio). */
const toMoveError = (error: unknown): unknown => {
  const code = error instanceof AppError ? error.code : null;
  const known = code ? MOVE_ERRORS[code] : undefined;

  return code && known ? new AppError(code, { ...known, userMessage: known.message }) : error;
};

const loadInvoiceForMove = async (envelopeId: string) => {
  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      id: true,
      type: true,
      team: {
        select: {
          id: true,
          name: true,
          organisation: {
            select: { id: true, name: true, type: true, revalleUnit: { select: { organisationId: true } } },
          },
        },
      },
      revalleInvoice: { select: { isInvoice: true } },
    },
  });

  if (!envelope) {
    throw invoiceNotFound();
  }

  if (envelope.type === EnvelopeType.TEMPLATE) {
    throw toMoveError(new AppError('REVALLE_MOVE_TEMPLATE'));
  }

  if (envelope.revalleInvoice?.isInvoice !== RevalleInvoiceStatus.YES) {
    throw invoiceNotFound();
  }

  return envelope;
};

/** O destino tem de ser um time de uma unidade (organização marcada, nunca pessoal nem o time do contrato). */
const loadTargetTeam = async (teamId: number) => {
  await assertNotPersonalTeam(teamId);

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      url: true,
      organisation: { select: { id: true, name: true, type: true, revalleUnit: { select: { organisationId: true } } } },
    },
  });

  if (
    !team ||
    !team.organisation.revalleUnit ||
    team.organisation.type !== OrganisationType.ORGANISATION ||
    isCollaboratorContractTeamUrl(team.url)
  ) {
    throw toMoveError(new AppError('REVALLE_MOVE_TARGET_NOT_UNIT'));
  }

  return team;
};

export type InvoiceMoveOptions = {
  current: {
    teamId: number;
    teamName: string;
    /** Null quando a nota está no espaço pessoal. */
    unitName: string | null;
    organisationId: string | null;
  };
  /** Envelopes da cadeia (a nota e as versões dela) que andam juntos. */
  versionCount: number;
  /** A cadeia tem documento de uso do sistema: não muda. */
  isSystem: boolean;
  units: { organisationId: string; name: string; teams: { id: number; name: string }[] }[];
};

/** O que o diálogo "Mudar de unidade" mostra: onde a nota está e as unidades com os times delas. */
export const getInvoiceMoveOptions = async ({ envelopeId }: { envelopeId: string }): Promise<InvoiceMoveOptions> => {
  const envelope = await loadInvoiceForMove(envelopeId);
  const [system, units, chain] = await Promise.all([
    loadSystemAccounts(),
    loadPeopleUnits(),
    loadInvoiceChainRows(prisma, [envelope.id]),
  ]);
  const ids = chain.map((row) => row.id);
  const systemCount = await prisma.envelope.count({ where: chainEnvelopeWhere(ids, systemEnvelopeWhere(system)) });
  const organisation = envelope.team.organisation;

  return {
    current: {
      teamId: envelope.team.id,
      teamName: envelope.team.name,
      unitName: organisation.type === OrganisationType.PERSONAL ? null : organisation.name,
      organisationId: organisation.revalleUnit ? organisation.id : null,
    },
    versionCount: chain.length,
    isSystem: systemCount > 0,
    units: units.map((unit) => ({
      organisationId: unit.organisationId,
      name: unit.name,
      teams: unit.teams.map((team) => ({ id: team.id, name: team.name })),
    })),
  };
};

/**
 * "Mudar de unidade" (só o admin; a rota confere): a nota e todas as versões dela vão para o time `teamId`. O Financeiro e
 * a Contabilidade da unidade nova passam a vê-la na hora (o escopo segue o time da nota); os da antiga deixam de ver.
 * v.50: as notas perdem a unidade achada pelo CNPJ nelas (`unitOrganisationId`): todas passam a ser da unidade escolhida.
 */
export const moveInvoiceToUnit = async ({
  envelopeId,
  teamId,
  reason,
  actorId,
  requestMetadata,
}: {
  envelopeId: string;
  teamId: number;
  reason?: string | null;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ moved: number; unitName: string; teamName: string }> => {
  const envelope = await loadInvoiceForMove(envelopeId);
  const target = await loadTargetTeam(teamId);
  const [system, actor] = await Promise.all([loadSystemAccounts(), loadActor(actorId)]);

  let moved: number;

  try {
    moved = await moveInvoiceChain({
      seedIds: [envelope.id],
      toTeamId: target.id,
      system,
      actor,
      reason: normalizeMoveReason(reason),
      origin: 'MANUAL',
      requestMetadata,
      clearFileUnits: true,
    });
  } catch (error) {
    console.error(`[revalle] Mudar de unidade: falhou (${revalleErrorCode(error)}).`);

    throw toMoveError(error);
  }

  console.info(`[revalle] Mudar de unidade: ${moved} envelopes levados.`);

  return { moved, unitName: target.organisation.name, teamName: target.name };
};

/** O admin do sistema (é dono de todas as unidades) e a conta do Patrimônio nunca têm as notas levadas pela página Pessoas. */
const canMoveSentInvoices = async (userId: number, system: SystemAccounts): Promise<boolean> => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  return !user.roles.includes(Role.ADMIN) && !isSystemAccount(system, userId);
};

/**
 * As cadeias das notas que a pessoa enviou (não excluídas) por times de unidades que não são `organisationId`. A nota da
 * unidade principal (em qualquer time dela) e a do espaço pessoal (essa vai pelo mover do espaço pessoal) ficam fora.
 */
const loadSentInvoiceChains = async (
  userId: number,
  organisationId: string,
  system: SystemAccounts,
): Promise<InvoiceChainRow[][]> => {
  const seeds = await prisma.envelope.findMany({
    where: {
      userId,
      type: EnvelopeType.DOCUMENT,
      deletedAt: null,
      revalleInvoice: { is: { isInvoice: RevalleInvoiceStatus.YES } },
      team: {
        organisation: {
          id: { not: organisationId },
          type: OrganisationType.ORGANISATION,
          revalleUnit: { isNot: null },
        },
      },
      NOT: systemEnvelopeWhere(system),
    },
    select: { id: true },
  });

  if (seeds.length === 0) {
    return [];
  }

  const rows = await loadInvoiceChainRows(
    prisma,
    seeds.map((seed) => seed.id),
  );

  return groupEnvelopeChains(rows);
};

export type SentInvoicesOutsideUnit = {
  /** Notas (cadeias) que iriam junto. */
  total: number;
  /** As mais recentes (até `SENT_INVOICES_LIST_LIMIT`), para o TI conferir. Só na tela do admin. */
  invoices: { envelopeId: string; title: string; unitName: string; teamName: string }[];
};

/** Para o diálogo de Pessoas: as notas que a pessoa enviou por outras unidades que não `organisationId`. */
export const listSentInvoicesOutsideUnit = async ({
  userId,
  organisationId,
}: {
  userId: number;
  organisationId: string;
}): Promise<SentInvoicesOutsideUnit> => {
  const system = await loadSystemAccounts();

  if (!(await canMoveSentInvoices(userId, system))) {
    return { total: 0, invoices: [] };
  }

  const chains = await loadSentInvoiceChains(userId, organisationId, system);
  const heads = chains
    .map((chain) => chainHead(chain))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, SENT_INVOICES_LIST_LIMIT);
  const envelopes = await prisma.envelope.findMany({
    where: { id: { in: heads.map((head) => head.id) } },
    select: { id: true, title: true, team: { select: { name: true, organisation: { select: { name: true } } } } },
  });
  const byId = new Map(envelopes.map((envelope) => [envelope.id, envelope]));

  return {
    total: chains.length,
    invoices: heads.flatMap((head) => {
      const envelope = byId.get(head.id);

      return envelope
        ? [
            {
              envelopeId: envelope.id,
              title: envelope.title,
              unitName: envelope.team.organisation.name,
              teamName: envelope.team.name,
            },
          ]
        : [];
    }),
  };
};

/**
 * "Levar também as notas" (Pessoas → Editar, depois de gravar): as notas que a pessoa enviou por outras unidades vão para
 * o time da unidade principal dela (`getPrimaryUnitTeamForMove`), com as versões. Sem time na unidade principal, nada. Uma
 * cadeia que falha não para as outras (salvar de novo tenta outra vez). Conta notas (cadeias), não versões.
 */
export const moveSentInvoicesToPrimary = async ({
  userId,
  actorId,
  requestMetadata,
}: {
  userId: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ moved: number; failed: number }> => {
  const system = await loadSystemAccounts();

  if (!(await canMoveSentInvoices(userId, system))) {
    return { moved: 0, failed: 0 };
  }

  const target = await getPrimaryUnitTeamForMove(userId);
  const targetTeam = target
    ? await prisma.team.findUnique({ where: { id: target.id }, select: { organisationId: true } })
    : null;

  if (!target || !targetTeam) {
    return { moved: 0, failed: 0 };
  }

  const chains = await loadSentInvoiceChains(userId, targetTeam.organisationId, system);
  const actor = await loadActor(actorId);
  const codes = new Map<string, number>();
  let moved = 0;
  let failed = 0;

  for (const chain of chains) {
    try {
      const envelopes = await moveInvoiceChain({
        seedIds: chain.map((row) => row.id),
        toTeamId: target.id,
        system,
        actor,
        reason: null,
        origin: 'BRING_TO_TEAM',
        requestMetadata,
      });

      moved += envelopes > 0 ? 1 : 0;
    } catch (error) {
      failed += 1;

      const code = revalleErrorCode(error);

      codes.set(code, (codes.get(code) ?? 0) + 1);
    }
  }

  const codeText = [...codes.entries()].map(([code, count]) => `${code}:${count}`).join(',');

  console.info(
    `[revalle] Levar as notas enviadas: ${moved} notas levadas, ${failed} com falha${codeText ? ` (${codeText})` : ''}.`,
  );

  return { moved, failed };
};

/**
 * v.38: no envio, quem está em mais de uma unidade escolhe de que unidade é a nota. O rascunho (dele, ainda não enviado)
 * vai para o time dele na unidade escolhida, com o arquivo e o que já foi preenchido. Só entre os times de unidade da
 * própria pessoa: nunca para uma unidade em que ela não está. Fica no histórico como mudança à mão (fora do PDF).
 */
export const moveOwnDraftToUnitTeam = async ({
  envelopeId,
  teamId,
  userId,
  requestMetadata,
}: {
  envelopeId: string;
  teamId: number;
  userId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ teamUrl: string; unitName: string; teamName: string }> => {
  const draft = await prisma.envelope.findFirst({
    where: { id: envelopeId, userId, type: EnvelopeType.DOCUMENT, status: DocumentStatus.DRAFT, deletedAt: null },
    select: {
      id: true,
      teamId: true,
      revalleInvoice: { select: { previousEnvelopeId: true, supersededByEnvelopeId: true } },
    },
  });

  // Nova versão de uma nota (correção do Financeiro) fica com as outras versões: muda só pela "Mudar de unidade".
  if (!draft || draft.revalleInvoice?.previousEnvelopeId || draft.revalleInvoice?.supersededByEnvelopeId) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Rascunho não encontrado.',
      userMessage: 'Rascunho não encontrado. Só o rascunho que você subiu e ainda não enviou muda de unidade.',
    });
  }

  const unitTeamIds = new Set((await findRevalleUnitTeams(userId)).map((team) => team.id));

  if (!unitTeamIds.has(draft.teamId) || !unitTeamIds.has(teamId)) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'REVALLE_DRAFT_UNIT_NOT_YOURS',
      userMessage: 'Escolha um time de uma das suas unidades.',
      statusCode: 400,
    });
  }

  const target = await loadTargetTeam(teamId);

  if (draft.teamId !== target.id) {
    const actor = await loadActor(userId);

    try {
      await prisma.$transaction(
        async (tx) =>
          await moveChainToTeamInTx(tx, {
            envelopeIds: [draft.id],
            toTeamId: target.id,
            // Enviado no meio (outra aba): não muda mais.
            where: { teamId: { not: target.id }, status: DocumentStatus.DRAFT, deletedAt: null },
            actor,
            requestMetadata,
            origin: 'MANUAL',
          }),
        MOVE_TX_OPTIONS,
      );
    } catch (error) {
      console.error(`[revalle] Unidade da nota no envio: falhou (${revalleErrorCode(error)}).`);

      throw toMoveError(error);
    }
  }

  return { teamUrl: target.url, unitName: target.organisation.name, teamName: target.name };
};
