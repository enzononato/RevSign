import type { TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import { Trans } from '@lingui/react/macro';
import { AlertTriangleIcon } from 'lucide-react';

/** REVALLE (v.73): por que a conta está em "Conferir identidade" e o que fazer. */
export const PersonIdentityAlert = ({ person }: { person: TPerson }) => {
  if (!person.identityAlert || !person.flags.checkIdentity) {
    return null;
  }

  const { hrName, otherEmails } = person.identityAlert;
  const others = otherEmails.join(', ');

  return (
    <div
      className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning-bg/60 p-3 text-sm"
      data-testid="person-identity-alert"
    >
      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden />
      <div className="space-y-1.5">
        <p className="font-semibold">
          <Trans>Confira de quem é esta conta</Trans>
        </p>
        {hrName && (
          <p>
            <Trans>
              No RH, este e-mail ou CPF é de {hrName}. Se a caixa passou para outra pessoa, use "E-mail mudou de dono" e
              escolha quem usa agora. Peça também ao DP para corrigir o e-mail no Sólides.
            </Trans>
          </p>
        )}
        {others && (
          <p>
            <Trans>
              Há outra conta com o mesmo nome ou CPF: {others}. Se for a mesma pessoa, fique com uma só e desative a
              outra em Admin → Usuários.
            </Trans>
          </p>
        )}
      </div>
    </div>
  );
};
