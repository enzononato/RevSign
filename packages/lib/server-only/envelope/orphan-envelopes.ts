import { DocumentStatus, EnvelopeType, type Prisma } from '@prisma/client';

import { lockTeamsWithoutSignedDocuments, type SignedDocumentsHolder } from '../revalle/document-deletion/guard'; // REVALLE: v.69
import { deletedAccountServiceAccount } from '../user/service-accounts/deleted-account';

export type OrphanEnvelopesOptions = {
  teamId: number;
  tx: Prisma.TransactionClient; // REVALLE: (v.69) a conferência e a exclusão na mesma transação
  holder: SignedDocumentsHolder; // REVALLE: v.69, para a mensagem
};

// REVALLE: (v.69) documento assinado nunca é apagado nem escondido: com algum no time, recusa (409) e nada muda. O upstream
// escondia o pendente e o concluído (`deletedAt`) na conta de serviço e apagava o cancelado, mesmo com assinaturas.
export const orphanEnvelopes = async ({ teamId, tx, holder }: OrphanEnvelopesOptions) => {
  await lockTeamsWithoutSignedDocuments(tx, [teamId], holder); // REVALLE: v.69

  const serviceAccount = await deletedAccountServiceAccount();

  // Transfer all inflight and completed envelopes to the service account.
  await tx.envelope.updateMany({
    where: {
      teamId,
      type: EnvelopeType.DOCUMENT,
      status: {
        in: [DocumentStatus.PENDING, DocumentStatus.REJECTED, DocumentStatus.COMPLETED],
      },
      deletedAt: null,
    },
    data: {
      userId: serviceAccount.id,
      teamId: serviceAccount.ownedOrganisations[0].teams[0].id,
      deletedAt: new Date(),
    },
  });

  // Transfer any remaining deleted envelopes to the service account.
  await tx.envelope.updateMany({
    where: {
      teamId,
      type: EnvelopeType.DOCUMENT,
      status: {
        in: [DocumentStatus.PENDING, DocumentStatus.REJECTED, DocumentStatus.COMPLETED],
      },
    },
    data: {
      userId: serviceAccount.id,
      teamId: serviceAccount.ownedOrganisations[0].teams[0].id,
    },
  });

  // Then delete anything remaining across documents and templates.
  await tx.envelope.deleteMany({
    where: {
      teamId,
    },
  });
};
