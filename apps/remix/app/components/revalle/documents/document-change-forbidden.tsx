import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from 'react-router';

import { GenericErrorLayout } from '~/components/general/generic-error-layout';

/** REVALLE (v.70): quem abre pelo endereço o editor de um documento que não pode alterar. O texto é o da regra do servidor. */
export const DocumentChangeForbidden = ({ documentPath }: { documentPath: string }) => (
  <GenericErrorLayout
    errorCode={403}
    errorCodeMap={{
      403: {
        subHeading: msg`Só para ver`,
        heading: msg`Você não pode alterar este documento`,
        message: msg`Só quem enviou o documento, ou um Gerente ou Administrador do time dele, pode alterar. Peça a essa pessoa.`,
      },
    }}
    primaryButton={
      <Button asChild>
        <Link to={documentPath}>
          <Trans>Ver o documento</Trans>
        </Link>
      </Button>
    }
  />
);
