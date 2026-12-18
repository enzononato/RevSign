import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  clampTextBox,
  sanitizeTextBoxText,
  TEXT_BOX_MAX_LENGTH,
  TEXT_BOX_MAX_PER_ITEM,
  type TextBoxRect,
} from '../../../revalle/text-box/text-box';
import {
  assertEnvelopeReadable,
  draftItemNotFound,
  type EditableDraftItemTarget,
  withEditableDraftItem,
} from '../editable-draft-item';

/**
 * A caixa de texto de quem envia (v.50): várias por arquivo, em qualquer documento. Não é campo do Documenso (sem
 * destinatário). Só muda enquanto o envelope é rascunho, por quem pode editar os campos (`withEditableDraftItem`, a
 * mesma trava do bloco "Conta e centro de custo").
 */
export type RevalleTextBoxData = TextBoxRect & { id: string; envelopeItemId: string; text: string };

const NOT_DRAFT_MESSAGE = 'A caixa de texto só muda enquanto o documento é rascunho.';

const tooLong = () =>
  new AppError(AppErrorCode.INVALID_BODY, {
    message: `O texto da caixa pode ter até ${TEXT_BOX_MAX_LENGTH} letras.`,
  });

const tooMany = () =>
  new AppError(AppErrorCode.INVALID_REQUEST, {
    message: `Cada arquivo pode ter até ${TEXT_BOX_MAX_PER_ITEM} caixas de texto.`,
  });

const boxNotFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Caixa de texto não encontrada.' });

/** Limpa o texto (um parágrafo, sem caracteres de controle, aparado) e recusa mais de 96 letras. */
export const validateTextBoxText = (text: string): string => {
  const clean = sanitizeTextBoxText(text);

  if (clean.length > TEXT_BOX_MAX_LENGTH) {
    throw tooLong();
  }

  return clean;
};

const ROW_SELECT = {
  id: true,
  envelopeItemId: true,
  page: true,
  positionX: true,
  positionY: true,
  width: true,
  height: true,
  text: true,
} as const;

const toData = (row: Prisma.RevalleTextBoxGetPayload<{ select: typeof ROW_SELECT }>): RevalleTextBoxData => ({
  id: row.id,
  envelopeItemId: row.envelopeItemId,
  page: row.page,
  positionX: row.positionX,
  positionY: row.positionY,
  width: row.width,
  height: row.height,
  text: row.text,
});

// O arquivo tirado do envio entre a conferência e a gravação (chave estrangeira): 404. Id repetido: 400.
const mapWriteError = (error: unknown): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    throw draftItemNotFound();
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new AppError(AppErrorCode.ALREADY_EXISTS, { message: 'Esta caixa de texto já existe.' });
  }

  throw error;
};

/** Cria a caixa no arquivo (o id vem do editor, para a tela não esperar a gravação). Até 20 por arquivo. */
export const createRevalleTextBox = async ({
  id,
  rect,
  text = '',
  ...target
}: EditableDraftItemTarget & { id: string; rect: TextBoxRect; text?: string }): Promise<RevalleTextBoxData> => {
  const clamped = clampTextBox(rect);
  const clean = validateTextBoxText(text);

  return await withEditableDraftItem(target, NOT_DRAFT_MESSAGE, async (tx) => {
    const count = await tx.revalleTextBox.count({ where: { envelopeItemId: target.envelopeItemId } });

    if (count >= TEXT_BOX_MAX_PER_ITEM) {
      throw tooMany();
    }

    const row = await tx.revalleTextBox
      .create({
        data: {
          id,
          envelopeId: target.envelopeId,
          envelopeItemId: target.envelopeItemId,
          ...clamped,
          text: clean,
        },
        select: ROW_SELECT,
      })
      .catch(mapWriteError);

    return toData(row);
  });
};

/** Move, redimensiona e/ou troca o texto da caixa (só a do arquivo e do envelope informados). */
export const updateRevalleTextBox = async ({
  id,
  rect,
  text,
  ...target
}: EditableDraftItemTarget & { id: string; rect?: TextBoxRect; text?: string }): Promise<RevalleTextBoxData> => {
  const clamped = rect ? clampTextBox(rect) : undefined;
  const clean = text === undefined ? undefined : validateTextBoxText(text);

  return await withEditableDraftItem(target, NOT_DRAFT_MESSAGE, async (tx) => {
    const where = { id, envelopeId: target.envelopeId, envelopeItemId: target.envelopeItemId };
    const updated = await tx.revalleTextBox.updateMany({
      where,
      data: { ...(clamped ?? {}), ...(clean === undefined ? {} : { text: clean }) },
    });

    if (updated.count === 0) {
      throw boxNotFound();
    }

    return toData(await tx.revalleTextBox.findFirstOrThrow({ where, select: ROW_SELECT }));
  });
};

/** Tira a caixa (já tirada: nada a fazer). */
export const deleteRevalleTextBox = async ({ id, ...target }: EditableDraftItemTarget & { id: string }) => {
  await withEditableDraftItem(target, NOT_DRAFT_MESSAGE, async (tx) => {
    await tx.revalleTextBox.deleteMany({
      where: { id, envelopeId: target.envelopeId, envelopeItemId: target.envelopeItemId },
    });
  });
};

/** As caixas do envelope, na ordem dos arquivos e de criação. Sem conferir acesso: quem chama confere. */
export const findRevalleTextBoxes = async (envelopeId: string): Promise<RevalleTextBoxData[]> => {
  const rows = await prisma.revalleTextBox.findMany({
    where: { envelopeId },
    select: ROW_SELECT,
    orderBy: [{ envelopeItem: { order: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
  });

  return rows.map(toData);
};

/** Para a rota `find` (editor e visualizador do dono): o envelope que a pessoa abre no time da sessão. Sem acesso: 404. */
export const findRevalleTextBoxesForUser = async ({
  userId,
  teamId,
  envelopeId,
}: {
  userId: number;
  teamId: number;
  envelopeId: string;
}): Promise<RevalleTextBoxData[]> => {
  await assertEnvelopeReadable({ userId, teamId, envelopeId });

  return await findRevalleTextBoxes(envelopeId);
};

/**
 * Leva as caixas de cada arquivo copiado (modelo → documento, duplicar, nova versão do Financeiro e o "Enviar de novo"
 * dela): mesma página, posição e texto, com id novo. `itemMap`: arquivo de origem → arquivo copiado. Os mesmos lugares
 * que copiam o bloco "Conta e centro de custo".
 */
export const copyRevalleTextBoxes = async ({
  itemMap,
  envelopeId,
  tx = prisma,
}: {
  itemMap: Record<string, string>;
  envelopeId: string;
  tx?: Prisma.TransactionClient;
}): Promise<void> => {
  const sourceIds = Object.keys(itemMap);

  if (sourceIds.length === 0) {
    return;
  }

  const boxes = await tx.revalleTextBox.findMany({
    where: { envelopeItemId: { in: sourceIds } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const data = boxes.flatMap((box) => {
    const envelopeItemId = itemMap[box.envelopeItemId];

    return envelopeItemId
      ? [
          {
            envelopeId,
            envelopeItemId,
            page: box.page,
            positionX: box.positionX,
            positionY: box.positionY,
            width: box.width,
            height: box.height,
            text: box.text,
          },
        ]
      : [];
  });

  if (data.length > 0) {
    await tx.revalleTextBox.createMany({ data });
  }
};
