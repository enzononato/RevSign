import type { TDocumentAuditLog } from '@documenso/lib/types/document-audit-logs';
import { prisma } from '@documenso/prisma';
import { PDF } from '@libpdf/core';
import { i18n } from '@lingui/core';

import { ZSupportedLanguageCodeSchema } from '../../constants/i18n';
import { parseDocumentAuditLogData } from '../../utils/document-audit-logs';
import { getTranslations } from '../../utils/i18n';
import { getOrganisationClaimByTeamId } from '../organisation/get-organisation-claims';
import type { GenerateCertificatePdfOptions } from './generate-certificate-pdf';
import { renderAuditLogs } from './render-audit-logs';

type GenerateAuditLogPdfOptions = GenerateCertificatePdfOptions & {
  envelopeItems: string[];
  additionalAuditLogs?: TDocumentAuditLog[];
};

export const generateAuditLogPdf = async (options: GenerateAuditLogPdfOptions) => {
  const {
    envelope,
    envelopeOwner,
    envelopeItems,
    recipients,
    language,
    pageWidth,
    pageHeight,
    additionalAuditLogs = [],
  } = options;

  const documentLanguage = ZSupportedLanguageCodeSchema.parse(language);

  const [organisationClaim, partialAuditLogs, messages] = await Promise.all([
    getOrganisationClaimByTeamId({ teamId: envelope.teamId }),
    getAuditLogs(envelope.id),
    getTranslations(documentLanguage),
  ]);

  i18n.loadAndActivate({
    locale: documentLanguage,
    messages,
  });

  const auditLogs: TDocumentAuditLog[] = [...additionalAuditLogs, ...partialAuditLogs];

  const auditLogPages = await renderAuditLogs({
    envelope,
    envelopeOwner,
    envelopeItems,
    recipients,
    auditLogs,
    hidePoweredBy: organisationClaim.flags.hidePoweredBy ?? false,
    pageWidth,
    pageHeight,
    i18n,
  });

  return await PDF.merge(auditLogPages, {
    includeAnnotations: true,
  });
};

const getAuditLogs = async (envelopeId: string) => {
  const auditLogs = await prisma.documentAuditLog.findMany({
    where: {
      envelopeId,
      // REVALLE: a conta contábil, o centro de custo e a validação da NF ficam fora do PDF (selado ou baixado); aparecem
      // só no histórico da tela. v.26: a nota antiga levada para o time da unidade também (v.27: e todo envelope levado;
      // v.29: e a conferência da nota na Receita).
      type: {
        notIn: [
          'REVALLE_INVOICE_ACCOUNT_SET',
          'REVALLE_INVOICE_COST_CENTER_SET',
          'REVALLE_COST_CENTER_VALIDATED',
          'REVALLE_INVOICE_MOVED_TO_UNIT',
          'REVALLE_MOVED_TO_UNIT',
          'REVALLE_INVOICE_RECEITA_CHECKED', // REVALLE: v.29, "Conferir na Receita"
          'REVALLE_MOVE_REVERTED', // REVALLE: v.30, "Reparar a mudança de 01/12"
          'REVALLE_INVOICE_LAUNCHED', // REVALLE (v.61): "Marcar como lançada"
          'REVALLE_INVOICE_LAUNCH_UNDONE', // REVALLE (v.61): "Desfazer lançamento"
          'REVALLE_INVOICE_PAYMENT_CHANGED', // REVALLE (v.61): forma de pagamento mudada pelo Financeiro
          'REVALLE_INVOICE_PIX_HOLDER_CHECKED', // REVALLE (v.65): "Conferi o titular da chave PIX"
        ],
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
  });

  return auditLogs.map((auditLog) => parseDocumentAuditLogData(auditLog));
};
