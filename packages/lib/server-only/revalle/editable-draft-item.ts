import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';
import { DocumentStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { getEnvelopeWhereInput } from '../envelope/get-envelope-by-id';
import { assertCanChangeDocument } from './document-permission/guard'; // REVALLE: v.70

/** O arquivo de um envelope que a pessoa quer mudar no editor (time da sessão). */
export type EditableDraftItemTarget = { userId: number; teamId: number; envelopeId: string; envelopeItemId: string };

export const draftItemNotFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Documento não encontrado.' });

/**
 * Mesma regra de edição dos campos do editor: o envelope que a pessoa pode abrir (`getEnvelopeWhereInput`, com o time
 * da sessão), o arquivo é dele e ele ainda é rascunho. Sem acesso, ou arquivo de outro envelope: 404. Já enviado: 400
 * com `notDraftMessage`. Na transação, trava a linha do envelope (`FOR UPDATE`) e confere o rascunho de novo: um envio ao
 * mesmo tempo espera. Usado pelo bloco "Conta e centro de custo" e pela caixa de texto.
 */
export const withEditableDraftItem = async <T>(
  { userId, teamId, envelopeId, envelopeItemId }: EditableDraftItemTarget,
  notDraftMessage: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> => {
  const notDraft = () => new AppError(AppErrorCode.INVALID_REQUEST, { message: notDraftMessage });

  await assertCanChangeDocument({ id: { type: 'envelopeId', id: envelopeId }, userId, teamId });

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id: { type: 'envelopeId', id: envelopeId },
    type: null,
    userId,
    teamId,
  }).catch(() => {
    throw draftItemNotFound();
  });

  const envelope = await prisma.envelope.findFirst({
    where: envelopeWhereInput,
    select: { id: true, status: true, envelopeItems: { where: { id: envelopeItemId }, select: { id: true } } },
  });

  if (!envelope || envelope.envelopeItems.length === 0) {
    throw draftItemNotFound();
  }

  if (envelope.status !== DocumentStatus.DRAFT) {
    throw notDraft();
  }

  return await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT "status"::text AS "status" FROM "Envelope" WHERE "id" = ${envelopeId} FOR UPDATE`;

    if (locked[0]?.status !== DocumentStatus.DRAFT) {
      throw notDraft();
    }

    return await write(tx);
  });
};

/**
 * Leitura no editor e no visualizador do dono: a mesma regra de acesso de leitura (o envelope que a pessoa abre com o
 * time da sessão), em qualquer situação do envelope. Sem acesso: 404.
 */
export const assertEnvelopeReadable = async ({
  userId,
  teamId,
  envelopeId,
}: {
  userId: number;
  teamId: number;
  envelopeId: string;
}): Promise<void> => {
  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id: { type: 'envelopeId', id: envelopeId },
    type: null,
    userId,
    teamId,
  }).catch(() => {
    throw draftItemNotFound();
  });

  const envelope = await prisma.envelope.findFirst({ where: envelopeWhereInput, select: { id: true } });

  if (!envelope) {
    throw draftItemNotFound();
  }
};
