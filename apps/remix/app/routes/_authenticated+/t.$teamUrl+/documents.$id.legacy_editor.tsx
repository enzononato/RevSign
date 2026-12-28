import { getSession } from '@documenso/auth/server/lib/utils/get-session';
import { getDocumentWithDetailsById } from '@documenso/lib/server-only/document/get-document-with-details-by-id';
import { assertCanChangeDocument } from '@documenso/lib/server-only/revalle/document-permission/guard'; // REVALLE: v.70
import { getTeamByUrl } from '@documenso/lib/server-only/team/get-team';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata'; // REVALLE: v.33
import { isDocumentCompleted } from '@documenso/lib/utils/document';
import { logDocumentAccess } from '@documenso/lib/utils/logger';
import { canAccessTeamDocument, formatDocumentsPath } from '@documenso/lib/utils/teams';
import { Plural, Trans } from '@lingui/react/macro';
import { DocumentStatus as DocumentStatusEnum } from '@prisma/client'; // REVALLE:
import { ChevronLeft, Users2 } from 'lucide-react';
import { Link, redirect } from 'react-router';

import { DocumentAttachmentsPopover } from '~/components/general/document/document-attachments-popover';
import { DocumentEditForm } from '~/components/general/document/document-edit-form';
import { DocumentStatus } from '~/components/general/document/document-status';
import { LegacyFieldWarningPopover } from '~/components/general/legacy-field-warning-popover';
import { StackAvatarsWithTooltip } from '~/components/general/stack-avatars-with-tooltip';
import { InvoiceAccountPanel } from '~/components/revalle/invoice/invoice-account-panel'; // REVALLE:
import { superLoaderJson, useSuperLoaderData } from '~/utils/super-json-loader';

import type { Route } from './+types/documents.$id.edit';

export async function loader({ params, request }: Route.LoaderArgs) {
  const { id, teamUrl } = params;

  if (!id || !teamUrl) {
    throw new Response('Not Found', { status: 404 });
  }

  const { user } = await getSession(request);

  const team = await getTeamByUrl({ userId: user.id, teamUrl });

  const documentRootPath = formatDocumentsPath(team.url);

  const document = await getDocumentWithDetailsById({
    id: {
      type: 'envelopeId',
      id,
    },
    userId: user.id,
    teamId: team.id,
    revalleRequestMetadata: extractRequestMetadata(request), // REVALLE: v.33
  }).catch(() => null);

  if (!document) {
    throw new Response('Not Found', { status: 404 });
  }

  if (document.internalVersion !== 1) {
    throw redirect(`${documentRootPath}/${document.envelopeId}/edit`);
  }

  const documentVisibility = document.visibility;
  const currentTeamMemberRole = team.currentTeamRole;
  const isRecipient = document.recipients.find((recipient) => recipient.email === user.email);

  let canAccessDocument = true;

  if (!isRecipient && document.userId !== user.id) {
    canAccessDocument = canAccessTeamDocument(currentTeamMemberRole, documentVisibility);
  }

  if (!canAccessDocument) {
    throw new Response('Not Found', { status: 404 });
  }

  if (isDocumentCompleted(document.status)) {
    throw redirect(`${documentRootPath}/${id}`);
  }

  // REVALLE: (v.70) quem vê e não pode alterar vai para `/edit`, que mostra o aviso.
  const canChange = await assertCanChangeDocument({
    id: { type: 'envelopeId', id: document.envelopeId },
    userId: user.id,
    teamId: team.id,
  })
    .then(() => true)
    .catch(() => false);

  if (!canChange) {
    throw redirect(`${documentRootPath}/${document.envelopeId}/edit`);
  }

  logDocumentAccess({
    request,
    documentId: document.id,
    userId: user.id,
  });

  return superLoaderJson({
    document: {
      ...document,
      folder: null,
    },
    documentRootPath,
  });
}

export default function DocumentEditPage() {
  const { document, documentRootPath } = useSuperLoaderData<typeof loader>();

  const { recipients } = document;

  return (
    <div className="mx-auto -mt-4 w-full max-w-screen-xl px-4 md:px-8">
      <Link to={documentRootPath} className="flex items-center text-brand-text hover:opacity-80">
        <ChevronLeft className="mr-2 inline-block h-5 w-5" />
        <Trans>Documents</Trans>
      </Link>

      <div className="mt-4 flex w-full items-end justify-between">
        <div className="flex-1">
          <h1
            className="block max-w-[20rem] truncate font-semibold text-2xl md:max-w-[30rem] md:text-3xl"
            title={document.title}
          >
            {document.title}
          </h1>

          <div className="mt-2.5 flex items-center gap-x-6">
            <DocumentStatus inheritColor status={document.status} className="text-muted-foreground" />

            {recipients.length > 0 && (
              <div className="flex items-center text-muted-foreground">
                <Users2 className="mr-2 h-5 w-5" />

                <StackAvatarsWithTooltip recipients={recipients} documentStatus={document.status} position="bottom">
                  <span>
                    {/* REVALLE: no pt-BR o plural "one" pega o 0 ("1 destinatário" com zero). */}
                    {recipients.length === 0 ? (
                      <Trans>No recipients</Trans>
                    ) : (
                      <Plural one="1 Recipient" other="# Recipients" value={recipients.length} />
                    )}
                  </span>
                </StackAvatarsWithTooltip>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-x-4">
          <DocumentAttachmentsPopover envelopeId={document.envelopeId} />

          {document.useLegacyFieldInsertion && <LegacyFieldWarningPopover type="document" documentId={document.id} />}
        </div>
      </div>

      {/* REVALLE: nota fiscal · conta contábil. Documento v1 (ex.: criado pela API) abre neste editor, que não tem o
          diálogo de envio novo: o bloco fica aqui, no rascunho. O servidor recusa o envio da NF sem conta
          (INVOICE_ACCOUNT_REQUIRED), então o botão de enviar deste editor não precisa ser bloqueado. O aviso de nota duplicada
          aparece sem a caixa de confirmação: o botão daqui não espera por ela (e o `DocumentEditForm` é do upstream). */}
      {document.status === DocumentStatusEnum.DRAFT && (
        <div className="mt-6 max-w-2xl empty:hidden">
          <InvoiceAccountPanel
            envelopeId={document.envelopeId}
            onReadyChange={() => undefined}
            hasDuplicateAcknowledgement={false}
            hasAnnotationBox={false} // REVALLE: o editor antigo não tem o bloco de conta e centro
            recipientEmails={recipients.map((recipient) => recipient.email)}
          />
        </div>
      )}

      <DocumentEditForm className="mt-6" initialDocument={document} documentRootPath={documentRootPath} />
    </div>
  );
}
