import { prisma } from '@documenso/prisma';
import { DocumentStatus, type Prisma, RevalleInvoiceFileKind, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import type { FinanceStatus } from '../../../revalle/finance/finance-status';
import { invoicePositions } from '../../../revalle/invoice/invoice-files';
import {
  detectLaunchProofType,
  invoiceLaunchBlocker,
  invoiceLaunchUndoBlocker,
  LAUNCH_BATCH_MAX,
  LAUNCH_NOTE_MAX_LENGTH,
  LAUNCH_NOTE_TOO_LONG_MESSAGE,
  LAUNCH_PROOF_MAX_BYTES,
  LAUNCH_PROOF_TOO_BIG_MESSAGE,
  LAUNCH_PROOF_TYPE_MESSAGE,
  type LaunchProofType,
  normalizeLaunchNote,
} from '../../../revalle/invoice/launch';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { invoiceAuditDocument } from '../invoice/classify';
import { loadInvoiceFiles, lockInvoiceEnvelope } from '../invoice/invoice-files';
import { assertInvoiceInUserScope } from '../invoice/unit-scope';

type LaunchUser = { id: number; name: string | null; email: string };

export type LaunchNoteRef = { envelopeId: string; envelopeItemId: string };

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });

/** A nota e o envio dela, com o que `invoiceLaunchBlocker` lê. Dentro da transação, depois da trava do envio. */
const loadLaunchNote = async (tx: Prisma.TransactionClient, ref: LaunchNoteRef) => {
  const file = await tx.revalleInvoiceFile.findFirst({
    where: { envelopeId: ref.envelopeId, envelopeItemId: ref.envelopeItemId, kind: RevalleInvoiceFileKind.NF },
    select: {
      id: true,
      approvedAt: true,
      launchedAt: true,
      launchProofId: true,
      envelope: {
        select: {
          status: true,
          deletedAt: true,
          revalleInvoice: { select: { financeStatus: true } },
          recipients: { where: { signingStatus: SigningStatus.REJECTED }, select: { id: true }, take: 1 },
        },
      },
    },
  });

  if (!file) {
    throw notFound();
  }

  const { envelope } = file;

  return {
    id: file.id,
    launchProofId: file.launchProofId,
    state: {
      envelopeFinanceStatus: (envelope.revalleInvoice?.financeStatus ?? null) as FinanceStatus | null,
      approvedAt: file.approvedAt,
      // A recusa de alguém já encerra a nota, mesmo antes de o envio virar REJECTED (como na página e nas filas).
      envelopeStatus: envelope.recipients.length > 0 ? DocumentStatus.REJECTED : envelope.status,
      isDeleted: envelope.deletedAt !== null,
      launchedAt: file.launchedAt,
    },
  };
};

/** O texto do registro: a nota e a posição dela (com 2+ notas no envio). */
const auditDocumentsOf = async (envelopeIds: string[]) => {
  const byEnvelope = new Map<string, Map<string, ReturnType<typeof invoiceAuditDocument>>>();

  for (const envelopeId of envelopeIds) {
    const files = await loadInvoiceFiles(envelopeId);
    const positions = invoicePositions(files);

    byEnvelope.set(
      envelopeId,
      new Map(files.map((file) => [file.envelopeItemId, invoiceAuditDocument(file, positions)])),
    );
  }

  return (ref: LaunchNoteRef) => byEnvelope.get(ref.envelopeId)?.get(ref.envelopeItemId) ?? {};
};

export type LaunchProofInput = { fileName: string; bytes: Uint8Array };

const checkedProof = (proof: LaunchProofInput | null | undefined): (LaunchProofInput & LaunchProofType) | null => {
  if (!proof) {
    return null;
  }

  if (proof.bytes.length > LAUNCH_PROOF_MAX_BYTES) {
    throw invalid(LAUNCH_PROOF_TOO_BIG_MESSAGE);
  }

  const type = detectLaunchProofType(proof.bytes);

  if (!type) {
    throw invalid(LAUNCH_PROOF_TYPE_MESSAGE);
  }

  const baseName = proof.fileName.replace(/[\\/]/g, '_').trim().slice(0, 120) || 'prova';

  return { ...proof, ...type, fileName: baseName };
};

const uniqueRefs = (refs: LaunchNoteRef[]) => {
  const seen = new Set<string>();

  return refs.filter((ref) => {
    const key = `${ref.envelopeId}\u0000${ref.envelopeItemId}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);

    return true;
  });
};

/**
 * v.61, "Marcar como lançada": o Financeiro confirma que lançou a nota no sistema dele, uma ou várias de uma vez, com uma
 * prova opcional (texto até 500 letras e/ou uma imagem PNG/JPG ou PDF até 5 MB, a mesma para o lote).
 *
 * - A rota é do Financeiro (`financeProcedure`, 403); cada nota precisa estar nas unidades de quem lança (a revenda da
 *   NOTA, v.50): uma de fora derruba o lote inteiro com 404, antes de gravar qualquer coisa.
 * - Só a nota aprovada, enviada e viva (`invoiceLaunchBlocker`): cancelada, substituída, recusada e excluída não. Uma nota
 *   que não pode derruba o lote (com o título); a que outra pessoa acabou de lançar só é pulada.
 * - Tudo numa transação, com cada envio travado (`lockInvoiceEnvelope`, em ordem, sem impasse entre dois lotes): o
 *   cancelamento ou a nova versão ao mesmo tempo esperam, e a conferência é refeita depois da trava.
 * - Um registro no histórico de cada nota (`REVALLE_INVOICE_LAUNCHED`, fora do PDF).
 */
export const launchInvoiceNotes = async ({
  notes,
  note,
  proof,
  user,
  requestMetadata,
}: {
  notes: LaunchNoteRef[];
  note?: string | null;
  proof?: LaunchProofInput | null;
  user: LaunchUser;
  requestMetadata: ApiRequestMetadata;
}): Promise<{ launched: number; skipped: number }> => {
  const refs = uniqueRefs(notes);

  if (refs.length === 0) {
    throw invalid('Escolha a nota a lançar.');
  }

  if (refs.length > LAUNCH_BATCH_MAX) {
    throw invalid(`Lance até ${LAUNCH_BATCH_MAX} notas de uma vez.`);
  }

  const text = normalizeLaunchNote(note);

  if (text !== null && Array.from(text).length > LAUNCH_NOTE_MAX_LENGTH) {
    throw invalid(LAUNCH_NOTE_TOO_LONG_MESSAGE);
  }

  const image = checkedProof(proof);

  for (const ref of refs) {
    await assertInvoiceInUserScope({ envelopeId: ref.envelopeId, envelopeItemId: ref.envelopeItemId, userId: user.id });
  }

  const envelopeIds = [...new Set(refs.map((ref) => ref.envelopeId))].sort();
  const auditDocumentOf = await auditDocumentsOf(envelopeIds);
  const now = new Date();
  const byName = user.name?.trim() || user.email;

  return await prisma.$transaction(async (tx) => {
    for (const envelopeId of envelopeIds) {
      if (!(await lockInvoiceEnvelope(tx, envelopeId))) {
        throw notFound();
      }
    }

    const loaded = [];

    for (const ref of refs) {
      const row = await loadLaunchNote(tx, ref);

      if (row.state.launchedAt !== null) {
        continue;
      }

      const blocker = invoiceLaunchBlocker(row.state);

      if (blocker) {
        const document = auditDocumentOf(ref).document;

        throw invalid(refs.length > 1 && document ? `${document.title}: ${blocker}` : blocker);
      }

      loaded.push({ ref, row });
    }

    const proofRow =
      image && loaded.length > 0
        ? await tx.revalleInvoiceLaunchProof.create({
            data: {
              fileName: image.fileName,
              mimeType: image.mimeType,
              size: image.bytes.length,
              data: Buffer.from(image.bytes),
              createdById: user.id,
            },
            select: { id: true },
          })
        : null;

    let launched = 0;

    for (const { ref, row } of loaded) {
      const { count } = await tx.revalleInvoiceFile.updateMany({
        where: { id: row.id, launchedAt: null },
        data: {
          launchedAt: now,
          launchedById: user.id,
          launchedByName: byName,
          launchNote: text,
          launchProofId: proofRow?.id ?? null,
          launchedBeforeV61: false,
        },
      });

      if (count === 0) {
        continue;
      }

      launched += 1;

      await tx.documentAuditLog.create({
        data: createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCHED,
          envelopeId: ref.envelopeId,
          data: { note: text, hasProof: proofRow !== null, ...auditDocumentOf(ref) },
          user,
          requestMetadata: requestMetadata.requestMetadata,
        }),
      });
    }

    return { launched, skipped: refs.length - launched };
  });
};

/**
 * v.61, "Desfazer lançamento": a nota volta para "A lançar" (ou sai das listas, se foi cancelada depois). Quem e quando
 * ficam no histórico (`REVALLE_INVOICE_LAUNCH_UNDONE`); a prova anterior fica guardada. Mesmas regras de quem lança.
 */
export const undoInvoiceLaunch = async ({
  envelopeId,
  envelopeItemId,
  user,
  requestMetadata,
}: LaunchNoteRef & { user: LaunchUser; requestMetadata: ApiRequestMetadata }): Promise<void> => {
  await assertInvoiceInUserScope({ envelopeId, envelopeItemId, userId: user.id });

  const auditDocumentOf = await auditDocumentsOf([envelopeId]);

  await prisma.$transaction(async (tx) => {
    if (!(await lockInvoiceEnvelope(tx, envelopeId))) {
      throw notFound();
    }

    const row = await loadLaunchNote(tx, { envelopeId, envelopeItemId });
    const blocker = invoiceLaunchUndoBlocker(row.state);

    if (blocker) {
      throw invalid(blocker);
    }

    await tx.revalleInvoiceFile.updateMany({
      where: { id: row.id, launchedAt: { not: null } },
      data: {
        launchedAt: null,
        launchedById: null,
        launchedByName: null,
        launchNote: null,
        launchProofId: null,
        launchedBeforeV61: false,
      },
    });

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_LAUNCH_UNDONE,
        envelopeId,
        data: { ...auditDocumentOf({ envelopeId, envelopeItemId }) },
        user,
        requestMetadata: requestMetadata.requestMetadata,
      }),
    });
  });
};
