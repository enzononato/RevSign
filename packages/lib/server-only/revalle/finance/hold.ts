import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';
import { RevalleFinanceStatus, RevalleInvoiceStatus } from '@prisma/client';

import { jobs } from '../../../jobs/client';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { logger } from '../../../utils/logger';
import { lockInvoiceEnvelope, syncInvoiceEnvelopeMirror } from '../invoice/invoice-files';

/**
 * Primeiro envio de uma NF com conta: aguardando a aprovação do Financeiro. Vale também sobre `LEGACY` (rascunho de
 * antes da Fase 6 nunca pula o Financeiro). `APPROVED` fica: é uma nova versão já aprovada pela correção do Financeiro
 * (ou, antes da v.41, com a aprovação copiada pela correção do centro da Contabilidade). `SUPERSEDED` fica: esta marca
 * roda antes da transação do envio, e um envio atrasado (leu o rascunho, outro envio saiu e a versão foi substituída)
 * não pode trazer a versão de volta. `CANCELLED` (v.41) fica: a nota cancelada pelo Financeiro nunca volta à fila.
 */
export const markInvoiceAwaitingApproval = async (envelopeId: string) => {
  await prisma.revalleInvoiceClassification.updateMany({
    where: {
      envelopeId,
      isInvoice: RevalleInvoiceStatus.YES,
      OR: [
        { financeStatus: null },
        {
          financeStatus: {
            notIn: [RevalleFinanceStatus.APPROVED, RevalleFinanceStatus.SUPERSEDED, RevalleFinanceStatus.CANCELLED],
          },
        },
      ],
    },
    data: { financeStatus: RevalleFinanceStatus.PENDING_APPROVAL },
  });
};

/**
 * Na transação do envio: a nova versão de uma correção (`APPROVED`) com a reserva solta (o envio dela falhou) que sai
 * agora por quem tem o rascunho. A aprovação foi a correção do Financeiro (mesmo ato, mesma hora): `approvedAt` = a hora
 * mais recente entre a escolha da conta e a do centro (a que a correção gravou), para o certificado ter a data. Só grava
 * junto com o envio: um envio que falha deixa a reserva solta.
 */
export const stampReleasedApproval = async (envelopeId: string, tx: Prisma.TransactionClient) => {
  // Fase 9: a ordem de sempre (a classificação travada primeiro, depois as linhas de arquivo e o espelho): sem isto, dois
  // pedidos simultâneos travam um ao outro.
  await lockInvoiceEnvelope(tx, envelopeId);

  // Na linha da nota (o envio continua `APPROVED`), e o espelho em seguida. Os nomes congelados vêm da reserva
  // (a troca); sem eles, os atuais, junto com a data.
  const count = await tx.$executeRaw`
    UPDATE "RevalleInvoiceFile" f
    SET "approvedAt" = GREATEST(f."choiceAt", f."costCenterAt"),
      "approvedAccountName" = COALESCE(
        f."approvedAccountName",
        (SELECT a.name FROM "RevalleAccountingAccount" a WHERE a.code = f."choiceCode")
      ),
      "approvedByName" = COALESCE(
        f."approvedByName",
        (SELECT NULLIF(btrim(u.name), '') FROM "User" u WHERE u.id = f."approvedById")
      ),
      "updatedAt" = now()
    FROM "RevalleInvoiceClassification" c
    WHERE c."envelopeId" = f."envelopeId"
      AND f."envelopeId" = ${envelopeId}
      AND f.kind = 'NF'
      AND c."financeStatus" = 'APPROVED'
      AND f."approvedAt" IS NULL
      AND f."choiceAt" IS NOT NULL`;

  if (count > 0) {
    await syncInvoiceEnvelopeMirror(tx, envelopeId);
  }
};

/**
 * Primeiro envio de uma nova versão, de uma correção da conta e/ou do centro (pelo próprio pedido, pelo "Enviar de novo"
 * ou pelo remetente depois de corrigir o rascunho): o aviso sai agora, com o link de assinatura da nova versão. Antes do
 * envio não há convite nem link para dar. Falhar o aviso não desfaz o envio. O que mudou vem dos eventos que a correção
 * gravou na nova versão (um por coisa que mudou).
 */
export const notifyInvoiceAccountChangeOnSend = async (envelopeId: string) => {
  try {
    const row = await prisma.revalleInvoiceClassification.findUnique({
      where: { envelopeId },
      select: { isInvoice: true, previousEnvelopeId: true },
    });

    if (row?.isInvoice !== RevalleInvoiceStatus.YES || !row.previousEnvelopeId) {
      return;
    }

    const events = await prisma.documentAuditLog.findMany({
      where: {
        envelopeId,
        type: {
          in: [
            DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_CHANGED,
            DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_CHANGED,
          ],
        },
      },
      select: { type: true },
    });
    const types = new Set(events.map((event) => event.type));

    await jobs.triggerJob({
      name: 'send.revalle.finance.account.changed.email',
      payload: {
        oldEnvelopeId: row.previousEnvelopeId,
        newEnvelopeId: envelopeId,
        // Sem os eventos (não deveria acontecer), o aviso usa o tipo gravado na versão substituída.
        ...(types.size > 0
          ? {
              changes: {
                account: types.has(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_CHANGED),
                costCenter: types.has(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_CHANGED),
              },
            }
          : {}),
      },
    });
  } catch (error) {
    logger.warn({
      msg: 'revalle finance: falha ao disparar o aviso da nova versão',
      envelopeId,
      error: String(error),
    });
  }
};
