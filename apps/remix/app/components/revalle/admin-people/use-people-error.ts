import { AppError } from '@documenso/lib/errors/app-error';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { useLingui } from '@lingui/react/macro';

import { useUnitsErrorToast } from '../admin-units/use-units-error';

/** REVALLE (v.27, Task 5): toast de erro da página Pessoas. Os códigos daqui primeiro; o resto, os do painel de unidades. */
export const usePeopleErrorToast = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showUnitsError = useUnitsErrorToast();

  return (error: unknown, fallback?: string) => {
    const { code } = AppError.parseError(error);

    const messages: Record<string, string> = {
      REVALLE_PEOPLE_PRIMARY_REQUIRED: t`Escolha a unidade principal entre as unidades marcadas.`,
      REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED: t`Marque um time na unidade principal: é por ele que a pessoa envia e para onde vão os documentos.`,
      REVALLE_HR_UNAVAILABLE: t`A base do RH não respondeu. Tente de novo mais tarde.`,
      REVALLE_HR_NOT_APPLICABLE: t`O RH não tem unidade e setor que existam no RevSign para esta pessoa.`,
    };

    const title = messages[code];

    if (title) {
      toast({ title, variant: 'destructive' });

      return;
    }

    showUnitsError(error, fallback);
  };
};

/** Dia no fuso da Revalle (30/11/2026). */
export const formatPeopleDay = (value: Date | string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Bahia',
  }).format(new Date(value));
