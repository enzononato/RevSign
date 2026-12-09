import { prisma } from '@documenso/prisma';
import { PDF } from '@libpdf/core';
import { RevalleCollaboratorContractStatus } from '@prisma/client';
import { z } from 'zod';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { type SignatureRect, ZSignatureRectSchema } from '../../../revalle/collaborator-contract-rect';
import {
  extractWordPlaceholders,
  WORD_MAX_PLACEHOLDERS,
  WORD_MAX_VALUE_LENGTH,
  type WordPlaceholder,
  WordTemplateError,
} from '../../../revalle/word-template';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { putPdfFileServerSide } from '../../../universal/upload/put-file.server';
import { revalleErrorCode } from '../error-code';
import { assertCollaboratorContractAdmin } from './create-from-envelope';
import { convertWordToPdf } from './gotenberg';
import { renderWordDocument, type WordLayoutProblem } from './word-document';

// REVALLE (v.37): o contrato em Word do assistente. Subir: o arquivo fica guardado com os campos e o PDF do modelo (o
// Word sem preencher). A prévia do pior caso confere o layout antes do envio.

export const WORD_MODEL_MAX_BYTES = 5 * 1024 * 1024;

/** Modelo subido e nunca usado num contrato: sai depois disso. */
const ORPHAN_WORD_MODEL_MS = 2 * 24 * 60 * 60 * 1000;

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

const ZPlaceholders = z.array(z.object({ key: z.string(), label: z.string(), optional: z.boolean() }));

export const parseWordPlaceholders = (value: unknown): WordPlaceholder[] => {
  const parsed = ZPlaceholders.safeParse(value);

  return parsed.success ? parsed.data : [];
};

/** A mensagem para a tela de uma falha da conversão (o resto sobe como está). */
export const wordConversionUserError = (error: unknown): unknown => {
  const code = revalleErrorCode(error);

  if (code === 'WORD_UNREADABLE') {
    return invalid('Não foi possível abrir este Word. Salve de novo como .docx e tente outra vez.');
  }

  if (code === 'WORD_CONVERSION_FAILED') {
    return invalid('A conversão do Word não respondeu. Tente de novo em instantes.', 503);
  }

  return error;
};

export type UploadedWordModel = {
  wordModelId: string;
  documentDataId: string;
  fileName: string;
  placeholders: WordPlaceholder[];
  pdf: Uint8Array;
};

/** Guarda o Word, lê os campos e cria o PDF do modelo (o que aparece para desenhar os quadros). */
export const uploadWordModel = async ({
  userId,
  fileName,
  docx,
}: {
  userId: number;
  fileName: string;
  docx: Uint8Array;
}): Promise<UploadedWordModel> => {
  await assertCollaboratorContractAdmin(userId);

  if (docx.length === 0 || docx.length > WORD_MODEL_MAX_BYTES) {
    throw invalid('O Word precisa ter até 5 MB.');
  }

  let placeholders: WordPlaceholder[];

  try {
    placeholders = extractWordPlaceholders(docx);
  } catch (error) {
    if (error instanceof WordTemplateError) {
      throw invalid(
        error.code === 'WORD_TOO_MANY_FIELDS'
          ? `O Word tem mais de ${WORD_MAX_PLACEHOLDERS} campos diferentes.`
          : 'O arquivo não é um Word (.docx) válido. Salve como .docx e tente de novo.',
      );
    }

    throw error;
  }

  let pdf: Uint8Array;

  try {
    pdf = await convertWordToPdf(docx);
  } catch (error) {
    throw wordConversionUserError(error);
  }

  try {
    if ((await PDF.load(pdf)).getPageCount() < 1) {
      throw new Error('EMPTY');
    }
  } catch {
    throw invalid('O Word virou um PDF que não abre. Confira o arquivo e tente de novo.');
  }

  const { documentData } = await putPdfFileServerSide({
    name: fileName.replace(/\.docx$/i, '.pdf'),
    type: 'application/pdf',
    arrayBuffer: async () => Promise.resolve(pdf.slice().buffer),
  });

  const model = await prisma.revalleWordModel.create({
    data: {
      createdById: userId,
      fileName: fileName.slice(0, 255),
      data: Buffer.from(docx),
      placeholders,
      pdfDocumentDataId: documentData.id,
    },
    select: { id: true },
  });

  return { wordModelId: model.id, documentDataId: documentData.id, fileName, placeholders, pdf };
};

/** O modelo de um rascunho ou envio: existe, é deste PDF e não é de outro contrato. */
export const assertWordModelFor = async ({
  wordModelId,
  documentDataId,
  contractId,
}: {
  wordModelId: string;
  documentDataId: string | null | undefined;
  contractId?: string;
}): Promise<{ id: string; placeholders: WordPlaceholder[] }> => {
  const model = await prisma.revalleWordModel.findUnique({
    where: { id: wordModelId },
    select: { id: true, pdfDocumentDataId: true, placeholders: true, contract: { select: { id: true } } },
  });

  if (
    !model ||
    (documentDataId && model.pdfDocumentDataId !== documentDataId) ||
    (model.contract && model.contract.id !== contractId)
  ) {
    throw invalid('Suba o Word do contrato de novo.');
  }

  return { id: model.id, placeholders: parseWordPlaceholders(model.placeholders) };
};

/** O PDF de um Word sem o Word junto: cada pessoa receberia os `{{campos}}` em branco. */
export const assertNotWordModelPdf = async (documentDataId: string) => {
  const model = await prisma.revalleWordModel.findFirst({
    where: { pdfDocumentDataId: documentDataId },
    select: { id: true },
  });

  if (model) {
    throw invalid('Suba o Word do contrato de novo.');
  }
};

const ZValues = z
  .record(z.string().max(60), z.string().max(WORD_MAX_VALUE_LENGTH))
  .refine((values) => Object.keys(values).length <= WORD_MAX_PLACEHOLDERS + 3);

/**
 * O exemplo do pior caso (o valor mais longo de cada campo) de um rascunho com Word: o PDF e o que mudou no layout em
 * relação ao modelo (páginas, ou texto dentro de um quadro).
 */
export const previewWordDocument = async ({
  userId,
  contractId,
  values,
  representativeRect,
  collaboratorRect,
}: {
  userId: number;
  contractId: string;
  values: Record<string, string>;
  representativeRect: SignatureRect;
  collaboratorRect: SignatureRect;
}): Promise<{ pdf: Uint8Array; problems: WordLayoutProblem[] }> => {
  await assertCollaboratorContractAdmin(userId);

  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { status: true, wordModel: { select: { data: true, pdfDocumentDataId: true } } },
  });

  if (!contract?.wordModel || contract.status !== RevalleCollaboratorContractStatus.DRAFT) {
    throw invalid('Este rascunho não tem um contrato em Word.');
  }

  const modelData = await prisma.documentData.findUnique({
    where: { id: contract.wordModel.pdfDocumentDataId },
    select: { type: true, data: true },
  });

  if (!modelData) {
    throw invalid('Suba o Word do contrato de novo.');
  }

  try {
    return await renderWordDocument({
      docx: new Uint8Array(contract.wordModel.data),
      values: ZValues.parse(values),
      model: await getFileServerSide(modelData),
      boxes: {
        representative: ZSignatureRectSchema.parse(representativeRect),
        collaborator: ZSignatureRectSchema.parse(collaboratorRect),
      },
    });
  } catch (error) {
    throw wordConversionUserError(error);
  }
};

/** Varredura: modelos que nunca viraram contrato saem (com o PDF do modelo, se nenhum documento o usa). */
export const deleteOrphanWordModels = async (now: Date) => {
  const orphans = await prisma.revalleWordModel.findMany({
    where: { contract: null, createdAt: { lt: new Date(now.getTime() - ORPHAN_WORD_MODEL_MS) } },
    select: { id: true, pdfDocumentDataId: true },
    take: 50,
  });

  for (const orphan of orphans) {
    await prisma.revalleWordModel.deleteMany({ where: { id: orphan.id, contract: null } });

    const inUse = await prisma.revalleCollaboratorContract.findFirst({
      where: { sourcePdfDocumentDataId: orphan.pdfDocumentDataId },
      select: { id: true },
    });

    if (!inUse) {
      await prisma.documentData
        .deleteMany({ where: { id: orphan.pdfDocumentDataId, envelopeItem: null } })
        .catch(() => undefined);
    }
  }
};
