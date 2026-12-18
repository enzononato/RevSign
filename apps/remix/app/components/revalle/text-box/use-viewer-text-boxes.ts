import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { trpc } from '@documenso/trpc/react';
import type { TTextBox } from '@documenso/trpc/server/revalle-router/text-box/text-box.types';
import { DocumentStatus } from '@prisma/client';
import { useEffect, useState } from 'react';

import { flushTextBoxSaves } from './use-text-boxes';

const EMPTY: TTextBox[] = [];

/**
 * As caixas de texto para o visualizador do dono (página do documento, do modelo e a prévia do editor): só em rascunho
 * e pendente (o PDF concluído ou recusado já sai da selagem com o texto) e só com sessão (a mesma regra de leitura do
 * editor, no servidor). Antes de ler, termina as gravações do editor que ainda esperavam.
 */
export const useViewerTextBoxes = ({
  envelopeId,
  envelopeStatus,
}: {
  envelopeId: string | null;
  envelopeStatus: DocumentStatus;
}): TTextBox[] => {
  const { sessionData } = useOptionalSession();
  const [isFlushed, setIsFlushed] = useState(false);

  const isWanted =
    Boolean(sessionData) &&
    envelopeId !== null &&
    (envelopeStatus === DocumentStatus.DRAFT || envelopeStatus === DocumentStatus.PENDING);

  useEffect(() => {
    void flushTextBoxSaves().finally(() => setIsFlushed(true));
  }, []);

  const { data } = trpc.revalle.textBox.find.useQuery(
    { envelopeId: envelopeId ?? '' },
    {
      ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
      enabled: isWanted && isFlushed,
      refetchOnWindowFocus: false,
      retry: false,
    },
  );

  return isWanted ? (data?.boxes ?? EMPTY) : EMPTY;
};
