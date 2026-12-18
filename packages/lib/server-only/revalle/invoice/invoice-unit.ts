import { prisma } from '@documenso/prisma';
import { type Prisma, RevalleInvoiceFileKind } from '@prisma/client';

import { extractAccessKeys } from '../../../revalle/invoice/detect-invoice';
import { accessKeyCnpj } from '../../../revalle/invoice/invoice-check';
import { buildUnitCnpjs, detectInvoiceUnit, type UnitCnpjs } from '../../../revalle/invoice/invoice-unit';
import { logger } from '../../../utils/logger';
import { type InvoiceFileContent, loadEnvelopeFile, readFilesContent } from './envelope-files';

/**
 * v.50: a unidade (revenda) de cada nota, pelo CNPJ da Revalle no texto dela (`detectInvoiceUnit`). Vazia = a unidade do
 * time por onde o envio saiu, como antes. Gravada:
 * - na classificação do rascunho (`refreshDraftInvoiceFiles`), para todo arquivo com texto (o remetente pode marcar
 *   depois um "outro" como nota; só a das notas conta no escopo);
 * - na nota refeita de um envio de antes da Fase 9 (`ensureLegacyInvoiceFiles`);
 * - copiada da versão anterior na nova versão do Financeiro;
 * - depois, por `fillInvoiceFileUnits` (marcar como nota depois do envio, e o preenchimento na subida).
 * "Mudar de unidade" (admin) grava a unidade escolhida em todas as notas do envio: a decisão do admin vence a detecção.
 */

/** As unidades do RevSign com os CNPJs das empresas delas. */
export const loadUnitCnpjs = async (): Promise<UnitCnpjs[]> =>
  buildUnitCnpjs(
    (
      await prisma.revalleUnit.findMany({
        select: { organisationId: true, hrUnitName: true, organisation: { select: { name: true } } },
      })
    ).map((unit) => ({
      organisationId: unit.organisationId,
      hrUnitName: unit.hrUnitName,
      name: unit.organisation.name,
    })),
  );

/** A unidade do texto de um arquivo; sem texto (escaneado), nula. Os emitentes saem das chaves de acesso do arquivo. */
export const detectContentUnit = (content: InvoiceFileContent, units: readonly UnitCnpjs[]): string | null =>
  content.isSparse
    ? null
    : detectInvoiceUnit({
        pages: content.pages,
        units,
        issuerCnpjs: extractAccessKeys(content.pages).map(accessKeyCnpj),
      });

/**
 * Lê as notas do envio ainda sem unidade e grava a achada (só a que casou com uma unidade; nada é gravado nas outras).
 * Condicionado ao arquivo lido (`fileSha256`) e à unidade ainda vazia: uma troca de arquivo ou uma decisão do admin no
 * meio vencem. Devolve quantas notas ganharam unidade. Nunca registra texto da nota.
 */
export const fillInvoiceFileUnits = async (
  envelopeId: string,
  units?: readonly UnitCnpjs[],
): Promise<{ read: number; filled: number }> => {
  const notes = await prisma.revalleInvoiceFile.findMany({
    where: { envelopeId, kind: RevalleInvoiceFileKind.NF, unitOrganisationId: null },
    select: { id: true, envelopeItemId: true, fileSha256: true },
  });

  if (notes.length === 0) {
    return { read: 0, filled: 0 };
  }

  const unitCnpjs = units ?? (await loadUnitCnpjs());

  if (unitCnpjs.length === 0) {
    return { read: 0, filled: 0 };
  }

  let filled = 0;

  for (const note of notes) {
    const [content] = await readFilesContent([await loadEnvelopeFile(note.envelopeItemId)]);
    const unitId = content ? detectContentUnit(content, unitCnpjs) : null;

    if (!content || !unitId || (note.fileSha256 !== null && note.fileSha256 !== content.file.sha256)) {
      continue;
    }

    const { count } = await prisma.revalleInvoiceFile.updateMany({
      where: { id: note.id, kind: RevalleInvoiceFileKind.NF, unitOrganisationId: null, fileSha256: note.fileSha256 },
      data: { unitOrganisationId: unitId },
    });

    filled += count;
  }

  return { read: notes.length, filled };
};

/** Mesma coisa, sem lançar (registra só o tipo do erro). Para depois de "marcar como nota" num envio já enviado. */
export const fillInvoiceFileUnitsQuietly = async (envelopeId: string) => {
  await fillInvoiceFileUnits(envelopeId).catch((error: unknown) => {
    logger.warn({
      msg: 'revalle.invoice.unit.fill-failed',
      envelopeId,
      error: error instanceof Error ? error.name : 'unknown',
    });
  });
};

/** Quantos envios o preenchimento da subida lê de uma vez (o resto fica para a próxima subida). */
export const INVOICE_UNIT_BACKFILL_LIMIT = 300;

/**
 * Na subida (v.50): as notas já existentes em envios com 2 ou mais notas, ainda sem unidade, ganham a unidade pelo CNPJ
 * delas, lendo o texto do PDF como a classificação faz. Idempotente: só lê notas sem unidade; a que não casou com nenhuma
 * unidade volta a ser lida na próxima subida (são poucas). No máximo `INVOICE_UNIT_BACKFILL_LIMIT` envios por subida, os
 * mais novos primeiro. Um envio que falha não para os outros. Só contagens no retorno (para o log).
 */
export const backfillInvoiceFileUnits = async (
  limit = INVOICE_UNIT_BACKFILL_LIMIT,
): Promise<{ envelopes: number; read: number; filled: number; failed: number }> => {
  const rows = await prisma.$queryRaw<Array<{ envelopeId: string }>>`
    SELECT f."envelopeId"
    FROM "RevalleInvoiceFile" f
    WHERE f.kind = ${RevalleInvoiceFileKind.NF}::"RevalleInvoiceFileKind"
    GROUP BY f."envelopeId"
    HAVING COUNT(*) >= 2 AND COUNT(*) FILTER (WHERE f."unitOrganisationId" IS NULL) > 0
    ORDER BY MAX(f."createdAt") DESC
    LIMIT ${limit}`;

  const result = { envelopes: rows.length, read: 0, filled: 0, failed: 0 };

  if (rows.length === 0) {
    return result;
  }

  const units = await loadUnitCnpjs();

  if (units.length === 0) {
    return result;
  }

  for (const { envelopeId } of rows) {
    try {
      const { read, filled } = await fillInvoiceFileUnits(envelopeId, units);

      result.read += read;
      result.filled += filled;
    } catch (error) {
      result.failed += 1;

      logger.warn({
        msg: 'revalle.invoice.unit.backfill-failed',
        envelopeId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  return result;
};

/**
 * "Mudar de unidade" (admin): todas as notas dos envios passam para a unidade escolhida. Grava a unidade (e não vazio)
 * para o preenchimento da subida, que só lê notas sem unidade, não desfazer a decisão do admin. Dentro da transação.
 */
export const clearInvoiceFileUnits = async (
  tx: Prisma.TransactionClient,
  envelopeIds: string[],
  organisationId: string,
) =>
  envelopeIds.length === 0
    ? 0
    : (
        await tx.revalleInvoiceFile.updateMany({
          where: { envelopeId: { in: envelopeIds } },
          data: { unitOrganisationId: organisationId },
        })
      ).count;
