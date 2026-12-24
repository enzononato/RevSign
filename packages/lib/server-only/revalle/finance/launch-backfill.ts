import { prisma } from '@documenso/prisma';

/** A migração da v.61: o fim dela é o corte da marcação das notas antigas. */
export const V61_MIGRATION_NAME = '20261224180000_revalle_v61_nf_pagamento';

const BACKFILL_ID = 1;

/** O fim da migração da v.61 (`_prisma_migrations`); sem ele (banco montado de outro jeito), agora. */
const migrationCutoff = async (): Promise<Date> => {
  const rows = await prisma.$queryRaw<Array<{ finished_at: Date | null }>>`
    SELECT "finished_at" FROM "_prisma_migrations"
    WHERE "migration_name" = ${V61_MIGRATION_NAME} AND "rolled_back_at" IS NULL
    ORDER BY "finished_at" DESC NULLS LAST
    LIMIT 1`.catch(() => []);

  return rows[0]?.finished_at ?? new Date();
};

/**
 * v.61: na subida, as notas já aprovadas antes da v.61 viram "Lançada (antes da v.61)" (o Financeiro já lançou essas no
 * sistema dele): a NF aprovada (ela mesma, num envio que ainda aguarda outras), enviada, viva e sem recusa, aprovada até o
 * corte (`isLegacyLaunchCandidate`, aqui em SQL). A data do lançamento é o corte; ninguém fica como quem lançou.
 *
 * Roda uma vez só: a linha única de `RevalleInvoiceLaunchBackfill` é gravada na mesma transação, e a que já existe faz
 * nada (nem depois de o admin voltar as notas para "A lançar"). Duas instâncias subindo juntas: a segunda espera a
 * primeira e não grava nada. Devolve quantas marcou, ou nulo se já tinha rodado.
 */
export const backfillLegacyLaunches = async (): Promise<number | null> => {
  const cutoff = await migrationCutoff();

  return await prisma.$transaction(async (tx) => {
    const claimed = await tx.$executeRaw`
      INSERT INTO "RevalleInvoiceLaunchBackfill" ("id", "ranAt", "cutoff", "markedCount")
      VALUES (${BACKFILL_ID}, now(), ${cutoff}, 0)
      ON CONFLICT ("id") DO NOTHING`;

    if (claimed === 0) {
      return null;
    }

    const marked = await tx.$executeRaw`
      UPDATE "RevalleInvoiceFile" AS f
      SET "launchedAt" = ${cutoff}, "launchedBeforeV61" = true, "updatedAt" = now()
      FROM "RevalleInvoiceClassification" AS c, "Envelope" AS e
      WHERE c."envelopeId" = f."envelopeId"
        AND e."id" = f."envelopeId"
        AND f."kind" = 'NF'
        AND f."launchedAt" IS NULL
        AND c."isInvoice" = 'YES'
        AND (
          c."financeStatus" = 'APPROVED'
          OR (c."financeStatus" = 'PENDING_APPROVAL' AND f."approvedAt" IS NOT NULL)
        )
        AND e."status" IN ('PENDING', 'COMPLETED')
        AND e."deletedAt" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "Recipient" AS r WHERE r."envelopeId" = e."id" AND r."signingStatus" = 'REJECTED'
        )
        AND COALESCE(f."approvedAt", f."createdAt") <= ${cutoff}`;

    await tx.revalleInvoiceLaunchBackfill.update({ where: { id: BACKFILL_ID }, data: { markedCount: marked } });

    return marked;
  });
};

export type LegacyLaunchSummary = {
  ranAt: Date | null;
  cutoff: Date | null;
  markedCount: number;
  /** Quantas ainda estão como "Lançada (antes da v.61)" (o Financeiro pode ter desfeito algumas). */
  current: number;
  reverted: { at: Date; byName: string | null; count: number } | null;
};

/** O que o admin vê antes de voltar as notas antigas para "A lançar". */
export const getLegacyLaunchSummary = async (): Promise<LegacyLaunchSummary> => {
  const [row, current] = await Promise.all([
    prisma.revalleInvoiceLaunchBackfill.findUnique({ where: { id: BACKFILL_ID } }),
    prisma.revalleInvoiceFile.count({ where: { launchedBeforeV61: true } }),
  ]);

  return {
    ranAt: row?.ranAt ?? null,
    cutoff: row?.cutoff ?? null,
    markedCount: row?.markedCount ?? 0,
    current,
    reverted: row?.revertedAt
      ? { at: row.revertedAt, byName: row.revertedByName, count: row.revertedCount ?? 0 }
      : null,
  };
};

/**
 * v.61, admin: "Voltar as notas antigas para A lançar". As notas ainda marcadas pela subida (`launchedBeforeV61`) perdem
 * o lançamento; as lançadas por alguém do Financeiro ficam. Quem fez, quando e quantas ficam na linha da marcação (o
 * admin vê na tela). A marcação nunca roda de novo. Devolve quantas voltaram.
 */
export const revertLegacyLaunches = async ({ user }: { user: { id: number; name: string | null; email: string } }) =>
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.revalleInvoiceFile.updateMany({
      where: { launchedBeforeV61: true },
      data: {
        launchedAt: null,
        launchedById: null,
        launchedByName: null,
        launchNote: null,
        launchProofId: null,
        launchedBeforeV61: false,
      },
    });

    const byName = user.name?.trim() || user.email;

    await tx.revalleInvoiceLaunchBackfill.upsert({
      where: { id: BACKFILL_ID },
      create: {
        id: BACKFILL_ID,
        cutoff: new Date(),
        markedCount: 0,
        revertedAt: new Date(),
        revertedById: user.id,
        revertedByName: byName,
        revertedCount: count,
      },
      update: { revertedAt: new Date(), revertedById: user.id, revertedByName: byName, revertedCount: count },
    });

    return { reverted: count };
  });
