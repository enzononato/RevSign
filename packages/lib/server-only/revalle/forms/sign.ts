import { PDFDocument, type PDFFont, type PDFPage, rgb } from '@cantoo/pdf-lib';
import { prisma } from '@documenso/prisma';
import fontkit from '@pdf-lib/fontkit';
import { DocumentDistributionMethod, DocumentStatus, EnvelopeType, FieldType, RecipientRole } from '@prisma/client';

import { NEXT_PRIVATE_INTERNAL_WEBAPP_URL, NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { REVALLE_APP_NAME } from '../../../revalle/brand';
import { maskCpf } from '../../../revalle/cpf';
import { formatRevalleDateTime } from '../../../revalle/date-format';
import { normalizeEmail } from '../../../revalle/email-domain';
import { FORM_EMAIL_SOURCE_LABELS, type FormEmailSource } from '../../../revalle/forms/email-code';
import { formSignerSyntheticEmail } from '../../../revalle/forms/signer-email';
import { formatCpfInput } from '../../../revalle/input-masks';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { DocumentAuth, ZDocumentAuthOptionsSchema, ZRecipientAuthOptionsSchema } from '../../../types/document-auth';
import { FIELD_SIGNATURE_META_DEFAULT_VALUES } from '../../../types/field-meta';
import type { ApiRequestMetadata, RequestMetadata } from '../../../universal/extract-request-metadata';
import { putPdfFileServerSide } from '../../../universal/upload/put-file.server';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { logger } from '../../../utils/logger';
import { sendDocument } from '../../document/send-document';
import { createEnvelope } from '../../envelope/create-envelope';
import { ensureCollaboratorContractTeam } from '../collaborator-contract/team';
import { signedDocumentWhere } from '../document-deletion/guard';
import { revalleErrorCode } from '../error-code';

// REVALLE (v.57): termo com assinatura do RevSign. Na hora do envio da página pública, o termo vira um PDF com o texto e
// os dados do RH da pessoa, num documento do criador do formulário (no time interno "Contratos para colaboradores" dele,
// que fica fora das listas de todo mundo). O convite não sai por e-mail: a pessoa vai direto para a tela de assinar, com
// a identidade já confirmada pela página do formulário (o portão não pede CPF de novo; o termo de uso da assinatura
// eletrônica continua).
// v.58: o destinatário nunca é um e-mail digitado na página. Com e-mail da empresa no RH, é ele (código de 6 dígitos e
// cópia assinada vão para lá). Sem, é um endereço sintético que não recebe e-mail e que nenhuma conta pode ter: o
// documento sai sem o código por e-mail (a pessoa acabou de se identificar por CPF e data de nascimento) e a cópia
// assinada fica para baixar na própria página do formulário.

const PAGE_WIDTH = 595.28; // A4
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 56;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 56;
const SIGNATURE_WIDTH = 230;
const SIGNATURE_HEIGHT = 64;

const COLOR_TEXT = rgb(0.09, 0.1, 0.13);
const COLOR_MUTED = rgb(0.38, 0.41, 0.47);
const COLOR_BRAND = rgb(0.115, 0.248, 0.585);
const COLOR_RULE = rgb(0.85, 0.87, 0.9);

const wrapText = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const width = (value: string) => font.widthOfTextAtSize(value, size);
  const lines: string[] = [];
  let current = '';

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;

    if (width(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
    }

    // Palavra maior que a linha (link, código): quebra por caractere.
    let chunk = '';

    for (const char of word) {
      if (chunk && width(chunk + char) > maxWidth) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk += char;
      }
    }

    current = chunk;
  }

  lines.push(current);

  return lines;
};

const loadFontBytes = async () => {
  const response = await fetch(`${NEXT_PRIVATE_INTERNAL_WEBAPP_URL()}/fonts/noto-sans.ttf`, {
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Font request failed with ${response.status}`);
  }

  return await response.arrayBuffer();
};

export type FormTermSigner = {
  name: string;
  cpf: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
};

/** v.60: o e-mail que recebeu o código (mascarado) e de onde ele veio, impressos no termo. */
export type FormTermCodeEvidence = { maskedEmail: string; source: FormEmailSource };

export type FormTermPdf = {
  bytes: Uint8Array;
  /** Onde fica o campo de assinatura (página a partir de 1; posição e tamanho em % da página, como `Field`). */
  signature: { page: number; positionX: number; positionY: number; width: number; height: number };
};

/** O PDF do termo: título, protocolo, o texto, os dados de quem assina e o quadro da assinatura no fim. */
export const renderFormTermPdf = async ({
  title,
  termText,
  protocol,
  signer,
  createdAt,
  codeEvidence = null,
}: {
  title: string;
  termText: string;
  protocol: string;
  signer: FormTermSigner;
  createdAt: Date;
  codeEvidence?: FormTermCodeEvidence | null;
}): Promise<FormTermPdf> => {
  const pdf = await PDFDocument.create({ updateMetadata: false });

  pdf.registerFontkit(fontkit);

  const font = await pdf.embedFont(await loadFontBytes(), { customName: 'NotoSans-RevSign' });

  pdf.setTitle(title);
  pdf.setAuthor(REVALLE_APP_NAME);
  pdf.setCreator(REVALLE_APP_NAME);
  pdf.setProducer(REVALLE_APP_NAME);
  pdf.setLanguage('pt-BR');
  pdf.setCreationDate(createdAt);
  pdf.setModificationDate(createdAt);

  let page: PDFPage = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN_TOP;
  const contentWidth = PAGE_WIDTH - MARGIN_X * 2;

  const ensureSpace = (height: number) => {
    if (y - height < MARGIN_BOTTOM) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };

  const drawLines = (lines: string[], size: number, leading: number, color = COLOR_TEXT) => {
    for (const line of lines) {
      ensureSpace(leading);
      y -= leading;
      page.drawText(line, { x: MARGIN_X, y, size, font, color });
    }
  };

  drawLines(wrapText(title, font, 17, contentWidth), 17, 24, COLOR_BRAND);
  drawLines([`Protocolo ${protocol}`], 9.5, 15, COLOR_MUTED);
  y -= 8;
  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: PAGE_WIDTH - MARGIN_X, y }, thickness: 1, color: COLOR_RULE });
  y -= 6;

  for (const paragraph of termText.replace(/\r\n/g, '\n').split('\n')) {
    if (!paragraph.trim()) {
      y -= 8;
      continue;
    }

    drawLines(wrapText(paragraph, font, 11, contentWidth), 11, 16);
  }

  y -= 18;

  const details = [
    `Nome: ${signer.name}`,
    `CPF: ${formatCpfInput(signer.cpf)}`,
    ...(signer.position ? [`Cargo: ${signer.position}`] : []),
    ...(signer.sector ? [`Setor: ${signer.sector}`] : []),
    ...(signer.unit ? [`Unidade: ${signer.unit}`] : []),
    `Data: ${formatRevalleDateTime(createdAt)}`,
    ...(codeEvidence
      ? [
          `Confirmação: código de 6 dígitos enviado a ${codeEvidence.maskedEmail} (${FORM_EMAIL_SOURCE_LABELS[codeEvidence.source]})`,
        ]
      : []),
  ];

  for (const line of details) {
    drawLines(wrapText(line, font, 10.5, contentWidth), 10.5, 15);
  }

  // O quadro da assinatura (e o rótulo embaixo) não se divide entre páginas.
  y -= 16;
  ensureSpace(SIGNATURE_HEIGHT + 24);

  const boxTop = y;
  const boxBottom = boxTop - SIGNATURE_HEIGHT;

  page.drawLine({
    start: { x: MARGIN_X, y: boxBottom },
    end: { x: MARGIN_X + SIGNATURE_WIDTH, y: boxBottom },
    thickness: 0.8,
    color: COLOR_MUTED,
  });
  page.drawText(`Assinatura de ${signer.name}`, { x: MARGIN_X, y: boxBottom - 13, size: 9, font, color: COLOR_MUTED });

  const bytes = await pdf.save({ useObjectStreams: false });

  return {
    bytes,
    signature: {
      page: pdf.getPageCount(),
      positionX: (MARGIN_X / PAGE_WIDTH) * 100,
      positionY: ((PAGE_HEIGHT - boxTop) / PAGE_HEIGHT) * 100,
      width: (SIGNATURE_WIDTH / PAGE_WIDTH) * 100,
      height: (SIGNATURE_HEIGHT / PAGE_HEIGHT) * 100,
    },
  };
};

/** Apaga o documento que não chegou à pessoa (rascunho ou enviado sem ninguém ter recebido o endereço de assinar). */
const discardEnvelope = async (envelopeId: string) => {
  try {
    await prisma.envelope.deleteMany({
      // v.69: nunca com assinatura (ninguém recebeu o endereço, mas a regra vale aqui também).
      where: {
        id: envelopeId,
        status: { in: [DocumentStatus.DRAFT, DocumentStatus.PENDING] },
        NOT: signedDocumentWhere,
      },
    });
  } catch (error) {
    logger.error({
      msg: '[RevSign] Formulários: rascunho do termo não apagado',
      envelopeId,
      code: revalleErrorCode(error),
    });
  }
};

/**
 * Cria e envia (sem e-mail de convite) o documento do termo e deixa o portão com a identidade confirmada (CPF do RH).
 * Devolve o envelope, o destinatário e o endereço de assinar.
 */
export const createFormTermEnvelope = async ({
  form,
  responseId,
  protocol,
  signer,
  hrEmail,
  codeEvidence = null,
  downloadPass,
  requestMetadata,
}: {
  form: { id: string; code: string; title: string; termText: string; createdById: number };
  responseId: string;
  protocol: string;
  signer: FormTermSigner;
  /** E-mail da empresa no RH (já validado), ou null. */
  hrEmail: string | null;
  /** v.60: o código conferido no e-mail pessoal (vai impresso no termo). */
  codeEvidence?: FormTermCodeEvidence | null;
  /** Passe de baixar o PDF assinado na página do formulário (vai no endereço de volta depois de assinar). */
  downloadPass: string;
  requestMetadata: RequestMetadata;
}): Promise<{ envelopeId: string; recipientId: number; signUrl: string }> => {
  const createdAt = new Date();
  const synthetic = !hrEmail;
  const email = hrEmail ?? formSignerSyntheticEmail(responseId);
  const teamId = await ensureCollaboratorContractTeam(form.createdById);
  const pdf = await renderFormTermPdf({
    title: form.title,
    termText: form.termText,
    protocol,
    signer,
    createdAt,
    codeEvidence,
  });

  const { documentData } = await putPdfFileServerSide({
    name: `${form.title}.pdf`,
    type: 'application/pdf',
    arrayBuffer: async () => Promise.resolve(pdf.bytes.buffer as ArrayBuffer),
  });

  // Ação do sistema em nome do criador (a pessoa que responde não tem conta): como os documentos do contrato.
  const apiRequestMetadata: ApiRequestMetadata = { source: 'app', auth: null, requestMetadata };

  const envelope = await createEnvelope({
    userId: form.createdById,
    teamId,
    internalVersion: 2,
    bypassDefaultRecipients: true,
    data: {
      type: EnvelopeType.DOCUMENT,
      title: `${form.title} · ${protocol}`,
      externalId: `revalle-form:${responseId}`,
      envelopeItems: [{ title: form.title, documentDataId: documentData.id }],
      recipients: [
        {
          email,
          name: signer.name,
          role: RecipientRole.SIGNER,
          fields: [
            {
              type: FieldType.SIGNATURE,
              fieldMeta: FIELD_SIGNATURE_META_DEFAULT_VALUES,
              documentDataId: documentData.id,
              ...pdf.signature,
            },
          ],
        },
      ],
    },
    meta: {
      distributionMethod: DocumentDistributionMethod.EMAIL,
      redirectUrl: `${NEXT_PUBLIC_WEBAPP_URL()}/f/${form.code}?protocolo=${encodeURIComponent(protocol)}&t=${encodeURIComponent(downloadPass)}`,
      // Só a cópia assinada para a pessoa (quando há e-mail da empresa); o criador acompanha pela aba Formulários.
      emailSettings: {
        recipientSigningRequest: false,
        recipientRemoved: false,
        recipientSigned: false,
        documentPending: false,
        documentCompleted: !synthetic,
        documentDeleted: false,
        ownerDocumentCompleted: false,
        ownerRecipientExpired: false,
        ownerDocumentCreated: false,
      },
    },
    requestMetadata: apiRequestMetadata,
  });

  try {
    await sendDocument({
      id: { type: 'envelopeId', id: envelope.id },
      userId: form.createdById,
      teamId,
      sendEmail: false,
      requestMetadata: apiRequestMetadata,
    });
  } catch (error) {
    await discardEnvelope(envelope.id);

    throw error;
  }

  // Daqui para a frente, uma falha apaga o documento: o endereço de assinar ainda não saiu para ninguém e a resposta é
  // apagada por quem chamou (a pessoa tenta de novo).
  try {
    const recipient = await prisma.recipient.findFirstOrThrow({
      where: { envelopeId: envelope.id, role: RecipientRole.SIGNER },
      select: { id: true, token: true, name: true, email: true },
    });

    if (synthetic) {
      // Sem caixa de e-mail: o envio pôs o código por e-mail no documento e no destinatário; aqui ele sai, e lembrete
      // nenhum é agendado (iria para um endereço que não existe).
      const current = await prisma.envelope.findUniqueOrThrow({
        where: { id: envelope.id },
        select: { authOptions: true, recipients: { select: { id: true, authOptions: true } } },
      });
      const documentAuth = ZDocumentAuthOptionsSchema.parse(current.authOptions);

      await prisma.envelope.update({
        where: { id: envelope.id },
        data: {
          authOptions: {
            ...documentAuth,
            globalAccessAuth: documentAuth.globalAccessAuth.filter((auth) => auth !== DocumentAuth.TWO_FACTOR_AUTH),
          },
        },
      });

      for (const row of current.recipients) {
        const recipientAuth = ZRecipientAuthOptionsSchema.parse(row.authOptions);

        await prisma.recipient.update({
          where: { id: row.id },
          data: {
            nextReminderAt: null,
            authOptions: {
              ...recipientAuth,
              accessAuth: recipientAuth.accessAuth.filter((auth) => auth !== DocumentAuth.TWO_FACTOR_AUTH),
            },
          },
        });
      }
    } else {
      await prisma.recipient.updateMany({ where: { envelopeId: envelope.id }, data: { nextReminderAt: null } });
    }

    // A marca do formulário (portão e regra de conta) antes do portão existir.
    await prisma.revalleFormResponse.update({
      where: { id: responseId },
      data: { envelopeId: envelope.id, recipientId: recipient.id },
    });

    await prisma.revalleRecipientGate.create({
      data: {
        recipientId: recipient.id,
        email: normalizeEmail(email),
        identityStatus: 'CONFIRMED',
        cpf: signer.cpf,
        identityConfirmedAt: createdAt,
      },
    });

    await prisma.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_CONFIRMED,
        envelopeId: envelope.id,
        data: { cpfMasked: maskCpf(signer.cpf) },
        user: { name: recipient.name, email: recipient.email },
        requestMetadata,
      }),
    });

    return { envelopeId: envelope.id, recipientId: recipient.id, signUrl: `/sign/${recipient.token}` };
  } catch (error) {
    await discardEnvelope(envelope.id);

    throw error;
  }
};

export { findFormSignerCpf } from './signer';
