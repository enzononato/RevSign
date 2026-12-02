import type { ContentOwnersProblem } from '@documenso/lib/revalle/content-access/rules';
import { Trans } from '@lingui/react/macro';
import { AlertTriangleIcon } from 'lucide-react';

/**
 * REVALLE (v.33): a variável dos donos da permissão de ver o conteúdo está mal escrita. A proteção continua valendo. Nunca
 * mostra o que está na variável.
 */
export const ContentOwnersWarning = ({ problem }: { problem: ContentOwnersProblem }) => {
  if (!problem) {
    return null;
  }

  return (
    <div
      className="mb-6 flex items-start gap-2.5 rounded-lg bg-warning-bg p-4 text-sm text-warning-text"
      role="alert"
      data-testid="content-owners-warning"
    >
      <AlertTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <p>
        {problem === 'NO_OWNER' ? (
          <Trans>
            Ninguém é dono da permissão Ver o conteúdo de todos os documentos: a variável
            NEXT_PRIVATE_REVALLE_CONTENT_OWNERS está preenchida, mas sem o e-mail de um administrador ativo. O conteúdo
            continua protegido. Corrija no servidor.
          </Trans>
        ) : (
          <Trans>
            A variável NEXT_PRIVATE_REVALLE_CONTENT_OWNERS tem um valor que não é um e-mail, e ele foi ignorado. Corrija
            no servidor: separe os e-mails por vírgula.
          </Trans>
        )}
      </p>
    </div>
  );
};
