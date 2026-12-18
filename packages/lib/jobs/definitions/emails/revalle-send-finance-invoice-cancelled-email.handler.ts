import { RevalleFinanceInvoiceCancelledTemplate } from '@documenso/email/templates/revalle-finance-invoice-cancelled';
import { prisma } from '@documenso/prisma';
import { RevalleFinanceStatus, RevalleInvoiceFileKind } from '@prisma/client';
import { createElement } from 'react';

import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { formatRevalleDateTime } from '../../../revalle/date-format';
import {
  invoiceCancelledNoteLines,
  invoiceCancelledSubject,
  shouldNotifyInvoiceOwner,
} from '../../../revalle/finance/invoice-cancel';
import { invoicePositions } from '../../../revalle/invoice/invoice-files';
import { getEmailContext } from '../../../server-only/email/get-email-context';
import { loadInvoiceFiles } from '../../../server-only/revalle/invoice/invoice-files';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';
import type { JobRunIO } from '../../client/_internal/job';
import type { TRevalleSendFinanceInvoiceCancelledEmailJobDefinition } from './revalle-send-finance-invoice-cancelled-email';

/**
 * v.50: um e-mail para quem enviou a nota (o dono do envelope), depois que o Financeiro a cancelou: as notas, o motivo,
 * quem cancelou e quando, e o botão para a página do documento. Lê o cancelamento gravado (nada vem no payload além do
 * envelope): nota que não está cancelada não gera e-mail. Não sai para a conta desativada nem para quem cancelou a própria
 * nota. O envio é uma tarefa do job: no retry, não sai de novo. Logs só com o id do envelope.
 */
export const run = async ({
  payload,
  io,
}: {
  payload: TRevalleSendFinanceInvoiceCancelledEmailJobDefinition;
  io: JobRunIO;
}) => {
  const { envelopeId } = payload;

  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      id: true,
      title: true,
      teamId: true,
      documentMeta: true,
      team: { select: { url: true } },
      user: { select: { id: true, name: true, email: true, disabled: true } },
      revalleInvoice: {
        select: {
          financeStatus: true,
          cancelledAt: true,
          cancelledById: true,
          cancelledByName: true,
          cancelReason: true,
        },
      },
    },
  });

  const row = envelope?.revalleInvoice;

  if (!envelope || row?.financeStatus !== RevalleFinanceStatus.CANCELLED || !row.cancelledAt || !row.cancelReason) {
    io.logger.warn({ msg: 'Nota sem o cancelamento gravado; aviso não enviado', envelopeId });

    return;
  }

  if (
    !shouldNotifyInvoiceOwner({
      ownerId: envelope.user.id,
      ownerDisabled: envelope.user.disabled,
      cancelledById: row.cancelledById,
    })
  ) {
    io.logger.info({
      msg: 'Aviso do cancelamento não se aplica (conta desativada ou quem cancelou é o dono)',
      envelopeId,
    });

    return;
  }

  const files = await loadInvoiceFiles(envelopeId);
  const positions = invoicePositions(files);
  const notes = invoiceCancelledNoteLines(
    files
      .filter((file) => file.kind === RevalleInvoiceFileKind.NF)
      .flatMap((file) => {
        const position = positions.get(file.id);

        return position ? [{ title: file.title, ...position }] : [];
      }),
  );

  const assetBaseUrl = NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000';
  const documentUrl = `${assetBaseUrl}/t/${envelope.team.url}/documents/${envelope.id}`;

  // E-mail interno: sai mesmo com os e-mails do documento desligados (é o aviso a quem enviou, não aos signatários).
  const { branding, emailLanguage, senderEmail, emailTransport } = await getEmailContext({
    emailType: 'INTERNAL',
    source: { type: 'team', teamId: envelope.teamId },
    meta: envelope.documentMeta,
  });

  const template = createElement(RevalleFinanceInvoiceCancelledTemplate, {
    documentName: envelope.title,
    notes,
    reason: row.cancelReason,
    cancelledByName: row.cancelledByName ?? 'Financeiro',
    cancelledAt: formatRevalleDateTime(row.cancelledAt, { withZoneLabel: true }),
    documentUrl,
    assetBaseUrl,
  });

  await io.runTask('send-invoice-cancelled', async () => {
    const [html, text] = await Promise.all([
      renderEmailWithI18N(template, { lang: emailLanguage, branding }),
      renderEmailWithI18N(template, { lang: emailLanguage, branding, plainText: true }),
    ]);

    await emailTransport.sendMail({
      to: { name: envelope.user.name ?? '', address: envelope.user.email },
      from: senderEmail,
      subject: invoiceCancelledSubject(envelope.title),
      html,
      text,
    });
  });
};
