import { FieldType, type Prisma } from '@prisma/client';

/**
 * Na conclusão, todo campo SIGNATURE do destinatário fica com uma Signature vazia: a marca dele no PDF é só o carimbo
 * padrão, com a logo (v.74). Vale também para o que veio preenchido: um desenho feito antes da v.74 e ainda não
 * concluído, ou enviado direto pela API. Único caminho que cria Signature vazia (as rotas de assinatura do cliente
 * recusam valor vazio). Roda na transação que marca o destinatário como assinado, antes da prova.
 */
export const insertRevalleStampOnlySignatures = async (tx: Prisma.TransactionClient, recipientId: number) => {
  const fields = await tx.field.findMany({
    where: { recipientId, type: FieldType.SIGNATURE },
    select: { id: true },
  });

  for (const { id } of fields) {
    await tx.field.update({ where: { id }, data: { inserted: true, customText: '' } });

    await tx.signature.upsert({
      where: { fieldId: id },
      create: { fieldId: id, recipientId, signatureImageAsBase64: null, typedSignature: null },
      update: { signatureImageAsBase64: null, typedSignature: null },
    });
  }
};
