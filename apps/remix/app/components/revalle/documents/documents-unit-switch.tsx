import { useSession } from '@documenso/lib/client-only/providers/session';
import {
  findCurrentUnitChoice,
  findUnitSwitchChoices,
  unitSwitchDocumentsPath,
} from '@documenso/lib/revalle/unit-switch';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { useLocation, useNavigate, useRouteLoaderData } from 'react-router';

import { useOptionalCurrentTeam } from '~/providers/team';

import { FilterSelectBox } from '../invoice/list/invoice-filter-box';

/**
 * REVALLE (v.60): "Revenda" no topo da página Documentos, para quem está em 2 ou mais unidades. Lista as unidades da
 * pessoa (uma vez cada, sem o time) e leva para o time dela na unidade escolhida (a mesma escolha do "Trocar a unidade"
 * da nota fiscal). Não junta as listas das unidades nem muda quem vê o quê: abre a página daquele time, com as regras
 * de sempre (Membro vê só o seu, Gerente vê o time). O último time aberto (cookie) passa a ser o novo.
 */
export const DocumentsUnitSwitch = () => {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { organisations } = useSession();
  const currentTeam = useOptionalCurrentTeam();
  const layoutData = useRouteLoaderData('routes/_authenticated+/_layout') as { unitTeamIds?: number[] } | undefined;

  const choices = useMemo(
    () => findUnitSwitchChoices({ organisations, unitTeamIds: layoutData?.unitTeamIds ?? [], currentTeam }),
    [organisations, layoutData?.unitTeamIds, currentTeam],
  );
  const current = findCurrentUnitChoice(choices, currentTeam?.id);

  // Só num time de unidade e com outra unidade para onde ir.
  if (!current || choices.length < 2) {
    return null;
  }

  return (
    <div className="mt-3 flex" data-testid="documents-unit-switch">
      <FilterSelectBox
        id="documents-unit-switch"
        label={<Trans>Revenda</Trans>}
        ariaLabel={t`Revenda`}
        value={current.organisationId}
        options={choices.map((choice) => ({ value: choice.organisationId, label: choice.label }))}
        isSet={false}
        onChange={(organisationId) => {
          const choice = choices.find((candidate) => candidate.organisationId === organisationId);

          if (choice && choice.teamId !== current.teamId) {
            navigate(unitSwitchDocumentsPath(choice.teamUrl, search));
          }
        }}
      />
    </div>
  );
};
