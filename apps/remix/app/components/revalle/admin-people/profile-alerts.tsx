import { Trans } from '@lingui/react/macro';
import { AlertTriangleIcon } from 'lucide-react';

export type ProfileAlertCounts = {
  financeMemberCount: number;
  accountingMemberCount: number;
  awaitingApprovalCount: number;
  accountingPendingCount: number;
};

/**
 * REVALLE (v.27, Task 5): os avisos que eram da tela Perfis. Ninguém no Financeiro com nota esperando a aprovação, ou
 * ninguém na Contabilidade com centro de custo esperando. Os mesmos `data-testid` da v.26.
 */
export const ProfileAlerts = ({ counts }: { counts: ProfileAlertCounts | undefined }) => {
  if (!counts) {
    return null;
  }

  const approvalCount = counts.awaitingApprovalCount;
  const accountingPendingCount = counts.accountingPendingCount;
  const showFinance = counts.financeMemberCount === 0 && approvalCount > 0;
  const showAccounting = counts.accountingMemberCount === 0 && accountingPendingCount > 0;

  if (!showFinance && !showAccounting) {
    return null;
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      {showFinance && (
        <div
          role="alert"
          className="flex max-w-3xl items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-4 text-sm text-warning-text"
          data-testid="finance-admin-alert"
        >
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <Trans>
              Notas fiscais assinadas aguardando a aprovação do Financeiro: {approvalCount}. Ninguém está marcado como
              Financeiro: abra "Editar" de quem aprova e ligue o perfil. As notas esperam na página Notas fiscais até
              alguém do Financeiro aprovar.
            </Trans>
          </p>
        </div>
      )}

      {showAccounting && (
        <div
          role="alert"
          className="flex max-w-3xl items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-4 text-sm text-warning-text"
          data-testid="accounting-admin-alert"
        >
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <Trans>
              Notas fiscais com o centro de custo aguardando a Contabilidade: {accountingPendingCount}. Ninguém está
              marcado como Contabilidade: abra "Editar" de quem valida e ligue o perfil. As notas seguem o fluxo normal
              enquanto isso.
            </Trans>
          </p>
        </div>
      )}
    </div>
  );
};
