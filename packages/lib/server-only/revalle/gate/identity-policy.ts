import type { RevalleIdentityPolicy } from '../../../revalle/identity-policy';
import { resolveRevalleIdentityPolicy } from '../../../revalle/identity-policy';
import { isRevalleExternalEmail } from '../assert-recipient-domains';
import { findCollaboratorContractRecipientCpf, isCollaboratorContractRecipient } from '../collaborator-contract/marker';
import { findFormSignerCpf } from '../forms/signer';
import { findPatrimonioSignerCpf } from '../patrimonio/gate';

export type { RevalleIdentityPolicy };

/** Regra de identidade do destinatário no portão (ver `revalle/identity-policy.ts`). */
export const getRevalleIdentityPolicy = async (recipient: {
  id: number;
  email: string;
}): Promise<RevalleIdentityPolicy> =>
  resolveRevalleIdentityPolicy({
    isExternalEmail: isRevalleExternalEmail(recipient.email),
    termoCpf: await findPatrimonioSignerCpf(recipient.id),
    isCollaboratorContract: await isCollaboratorContractRecipient(recipient.id),
    // v.57: o termo com assinatura de um formulário fica amarrado ao CPF de quem respondeu, como o contrato.
    collaboratorCpf:
      (await findCollaboratorContractRecipientCpf(recipient.id)) ?? (await findFormSignerCpf(recipient.id)),
  });
