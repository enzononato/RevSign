import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { findTrackableContractIds } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';
import { msg } from '@lingui/core/macro';
import { redirect } from 'react-router';

import { ContractStatus } from '~/components/revalle/collaborator-contract-page/contract-status';
import { newContractPath } from '~/components/revalle/collaborator-contract-page/contract-ui';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/contratos-colaboradores.$id';

// REVALLE (v.22): página do contrato (acompanhamento), administrador. Rascunho abre no assistente. v.40: também quem
// está num time que acompanha o contrato.

export function meta() {
  return appMetaTags(msg`Contratos para colaboradores`);
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    throw redirect('/');
  }

  // v.40: quem não é admin entra só num contrato enviado liberado a um time dele; nos outros, volta para a lista.
  if (!isAdmin(user)) {
    const scope = await findTrackableContractIds(user.id);

    if (scope !== 'ALL' && !scope.includes(params.id)) {
      throw redirect(scope.length > 0 ? '/contratos-colaboradores' : '/');
    }

    return { contractId: params.id };
  }

  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: params.id },
    select: { status: true },
  });

  if (contract?.status === 'DRAFT') {
    throw redirect(newContractPath(params.id));
  }

  return { contractId: params.id };
}

export default function CollaboratorContractStatusPage({ loaderData }: Route.ComponentProps) {
  return <ContractStatus key={loaderData.contractId} contractId={loaderData.contractId} />;
}
