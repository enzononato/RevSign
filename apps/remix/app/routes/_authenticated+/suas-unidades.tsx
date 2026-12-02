import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { getAllowedSignupDomains } from '@documenso/lib/constants/auth';
import { isRevalleCompanyEmail } from '@documenso/lib/revalle/account-required/rule';
import { UNIT_CHOICE_EXTERNAL_PATH } from '@documenso/lib/revalle/unit-choice';
import { mustConfirmUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/gate';
import { getPrimaryUnitTeamUrl } from '@documenso/lib/server-only/revalle/visibility/unit-team';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Skeleton } from '@documenso/ui/primitives/skeleton';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect, redirectDocument } from 'react-router';

import { UnitChoiceForm } from '~/components/revalle/unit-choice/unit-choice-form';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/suas-unidades';

/**
 * REVALLE (v.27, Task 3): tela obrigatória "Suas unidades" (o portão está no layout logado, `unit-choice.ts`). Conta de
 * fora da empresa nunca fica aqui (vai para a Caixa de entrada). Quem já confirmou vai para o time da unidade principal
 * (sem time, a Caixa de entrada): depois de salva, a tela não volta. v.32: volta uma vez, para escolher o time padrão,
 * depois que o admin os criou em todas as unidades.
 */
export function meta() {
  return appMetaTags(msg`Suas unidades`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    throw redirect('/signin');
  }

  if (!isRevalleCompanyEmail(user.email, getAllowedSignupDomains())) {
    throw redirect(UNIT_CHOICE_EXTERNAL_PATH);
  }

  if (!(await mustConfirmUnitChoice({ userId: user.id, email: user.email }))) {
    const teamUrl = await getPrimaryUnitTeamUrl(user.id).catch(() => null);

    // Carga inteira, não `redirect`: uma aba antiga (salvou em outra) ainda tem no layout `mustChoose: true`, que não
    // se revalida; numa navegação pelo navegador o `<Navigate>` do layout a traria de volta para cá, sem fim. A carga
    // inteira relê o portão.
    throw redirectDocument(teamUrl ? `/t/${teamUrl}/documents` : UNIT_CHOICE_EXTERNAL_PATH);
  }

  return null;
}

export default function SuasUnidadesPage() {
  const { data, isLoading, isError, refetch } = trpc.revalle.unitChoice.get.useQuery(undefined, {
    retry: 1,
    refetchOnWindowFocus: false,
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-10 md:px-8">
      <div className="mb-6">
        <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
          <Trans>Suas unidades</Trans>
        </h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          <Trans>Diga de qual unidade e de qual time você é. Depois de salvar, só o TI muda.</Trans>
        </p>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-72 w-full rounded-card" />
        </div>
      ) : isError || !data ? (
        <div className="flex flex-col items-start gap-3 rounded-card bg-card p-5 shadow-card md:p-6">
          <p className="text-[14.5px]">
            <Trans>Não foi possível carregar as unidades. Tente de novo.</Trans>
          </p>
          <Button variant="outline" onClick={() => void refetch()}>
            <Trans>Tentar de novo</Trans>
          </Button>
        </div>
      ) : data.units.length === 0 ? (
        <div className="rounded-card bg-card p-5 text-[14.5px] shadow-card md:p-6">
          <Trans>Ainda não há unidades cadastradas. Fale com o TI.</Trans>
        </div>
      ) : (
        <UnitChoiceForm key={data.primaryOrganisationId ?? 'empty'} data={data} onRefetch={refetch} />
      )}
    </div>
  );
}
