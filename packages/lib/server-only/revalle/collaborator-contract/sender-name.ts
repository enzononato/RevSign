import { prisma } from '@documenso/prisma';

/**
 * REVALLE (v.37): no documento de um contrato para colaboradores, "Documento enviado por" mostra o representante que
 * assinou pela empresa (não o administrador dono do documento). Null nos outros documentos.
 */
export const collaboratorContractSenderName = async (envelopeId: string): Promise<string | null> => {
  const queue = await prisma.revalleBulkSendQueue.findUnique({
    where: { envelopeId },
    select: { contract: { select: { representativeName: true } } },
  });

  return queue?.contract.representativeName?.trim() || null;
};
