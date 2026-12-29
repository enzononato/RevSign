import { useSession } from '@documenso/lib/client-only/providers/session';
import { isDocumentWaitingFor, isSignedDocument } from '@documenso/lib/revalle/document-deletion'; // REVALLE: v.69
import { canManageDocument, hasAllSigningLinks } from '@documenso/lib/revalle/document-permission'; // REVALLE: v.70 e v.71
import type { TDocumentMany as TDocumentRow } from '@documenso/lib/types/document';
import { isDocumentCompleted } from '@documenso/lib/utils/document';
import { getEnvelopeItemPermissions } from '@documenso/lib/utils/envelope';
import { findRecipientByEmail } from '@documenso/lib/utils/recipients';
import { formatDocumentsPath } from '@documenso/lib/utils/teams';
import { ExtendedDocumentStatus } from '@documenso/prisma/types/extended-document-status';
import { trpc as trpcReact } from '@documenso/trpc/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { DocumentStatus, EnvelopeType, RecipientRole } from '@prisma/client';
import {
  CheckCircle,
  Copy,
  Download,
  Edit,
  EyeIcon,
  FolderInput,
  History,
  MoreHorizontal,
  Pencil,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { Link } from 'react-router';

import { EnvelopeCancelDialog } from '~/components/dialogs/envelope-cancel-dialog';
import { EnvelopeDeleteDialog } from '~/components/dialogs/envelope-delete-dialog';
import { EnvelopeDuplicateDialog } from '~/components/dialogs/envelope-duplicate-dialog';
import { EnvelopeRedistributeDialog } from '~/components/dialogs/envelope-redistribute-dialog';
import { DocumentRecipientLinkCopyDialog } from '~/components/general/document/document-recipient-link-copy-dialog';
import { DocumentArchiveMenuItem } from '~/components/revalle/documents/document-archive'; // REVALLE: v.69
import { useCurrentTeam } from '~/providers/team';
import { documentsSearchParams } from '~/utils/documents-search-params';

import { EnvelopeDownloadDialog } from '../dialogs/envelope-download-dialog';
import { EnvelopeRenameDialog } from '../dialogs/envelope-rename-dialog';

export type DocumentsTableActionDropdownProps = {
  row: TDocumentRow;
  onMoveDocument?: () => void;
};

export const DocumentsTableActionDropdown = ({ row, onMoveDocument }: DocumentsTableActionDropdownProps) => {
  const { user } = useSession();
  const team = useCurrentTeam();

  const { _ } = useLingui();
  const trpcUtils = trpcReact.useUtils();

  const [isRenameDialogOpen, setRenameDialogOpen] = useState(false);

  const recipient = findRecipientByEmail({
    recipients: row.recipients,
    userEmail: user.email,
    teamEmail: team.teamEmail?.email,
  });

  const isOwner = row.user.id === user.id;
  // const isRecipient = !!recipient;
  const isDraft = row.status === DocumentStatus.DRAFT;
  const isPending = row.status === DocumentStatus.PENDING;
  const isComplete = isDocumentCompleted(row.status);
  // const isSigned = recipient?.signingStatus === SigningStatus.SIGNED;
  const isCurrentTeamDocument = team && row.team?.url === team.url;
  const canOpenDocument = Boolean(isOwner || isCurrentTeamDocument); // REVALLE: (v.70) só ver: baixar

  // REVALLE: (v.70) alterar, mover, reenviar e cancelar: quem enviou ou Gerente/Administrador do time do documento, a mesma
  // regra do servidor.
  const canChangeDocument = canManageDocument({
    isOwner,
    teamRole: isCurrentTeamDocument ? team.currentTeamRole : null,
  });

  // REVALLE: (v.69) "Excluir" só para quem pode e só sem assinatura; a mesma regra do servidor. O resto arquiva.
  const [statusFilter] = useQueryState('status', documentsSearchParams.status);
  const isSigned = isSignedDocument(row);
  const canDeleteDocument = !isSigned && canChangeDocument;

  const { canTitleBeChanged } = getEnvelopeItemPermissions(
    {
      completedAt: row.completedAt,
      deletedAt: row.deletedAt,
      type: EnvelopeType.DOCUMENT,
      status: row.status,
    },
    [],
  );

  const documentsPath = formatDocumentsPath(team.url);
  const formatPath = `${documentsPath}/${row.envelopeId}/edit`;

  return (
    <DropdownMenu>
      {/* REVALLE v3: alvo de toque de 44px, redondo */}
      <DropdownMenuTrigger
        data-testid="document-table-action-btn"
        aria-label={_(msg`Actions`)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MoreHorizontal className="h-5 w-5" />
      </DropdownMenuTrigger>

      <DropdownMenuContent className="w-52" align="start" forceMount>
        <DropdownMenuLabel>
          <Trans>Action</Trans>
        </DropdownMenuLabel>

        {!isDraft &&
          recipient &&
          recipient?.role !== RecipientRole.CC &&
          recipient?.role !== RecipientRole.ASSISTANT && (
            <DropdownMenuItem disabled={!recipient || isComplete} asChild>
              <a href={`/sign/${recipient?.token}`}>
                {recipient?.role === RecipientRole.VIEWER && (
                  <>
                    <EyeIcon className="mr-2 h-4 w-4" />
                    <Trans>View</Trans>
                  </>
                )}

                {recipient?.role === RecipientRole.SIGNER && (
                  <>
                    <Pencil className="mr-2 h-4 w-4" />
                    <Trans>Sign</Trans>
                  </>
                )}

                {recipient?.role === RecipientRole.APPROVER && (
                  <>
                    <CheckCircle className="mr-2 h-4 w-4" />
                    <Trans>Approve</Trans>
                  </>
                )}
              </a>
            </DropdownMenuItem>
          )}

        {canChangeDocument && (
          <DropdownMenuItem disabled={isComplete} asChild>
            <Link to={formatPath}>
              <Edit className="mr-2 h-4 w-4" />
              <Trans>Edit</Trans>
            </Link>
          </DropdownMenuItem>
        )}

        {canChangeDocument && canTitleBeChanged && (
          <DropdownMenuItem onClick={() => setRenameDialogOpen(true)}>
            <Pencil className="mr-2 h-4 w-4" />
            <Trans>Rename</Trans>
          </DropdownMenuItem>
        )}

        <EnvelopeDownloadDialog
          envelopeId={row.envelopeId}
          envelopeStatus={row.status}
          isLegacy={row.internalVersion === 1}
          token={canOpenDocument ? undefined : recipient?.token}
          trigger={
            <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
              <div>
                <Download className="mr-2 h-4 w-4" />
                <Trans>Download</Trans>
              </div>
            </DropdownMenuItem>
          }
        />

        <EnvelopeDuplicateDialog
          envelopeId={row.envelopeId}
          envelopeType={EnvelopeType.DOCUMENT}
          trigger={
            <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
              <div>
                <Copy className="mr-2 h-4 w-4" />
                <Trans>Duplicate</Trans>
              </div>
            </DropdownMenuItem>
          }
        />

        {/* REVALLE: "Salvar como modelo" saiu (Modelos saem da tela, Fase 7, spec §6). */}

        {onMoveDocument && canChangeDocument && (
          <DropdownMenuItem onClick={onMoveDocument} onSelect={(e) => e.preventDefault()}>
            <FolderInput className="mr-2 h-4 w-4" />
            <Trans>Move to Folder</Trans>
          </DropdownMenuItem>
        )}

        {canChangeDocument && isPending && (
          <EnvelopeCancelDialog
            id={row.envelopeId}
            title={row.title}
            onCancel={async () => {
              await trpcUtils.document.findDocumentsInternal.invalidate();
            }}
            trigger={
              <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
                <div>
                  <XCircle className="mr-2 h-4 w-4" />
                  <Trans>Cancel</Trans>
                </div>
              </DropdownMenuItem>
            }
          />
        )}

        {!isDraft && (
          <DocumentArchiveMenuItem
            envelopeId={row.envelopeId}
            title={row.title}
            isSigned={isSigned}
            isArchived={statusFilter === ExtendedDocumentStatus.ARCHIVED}
            isWaitingForYou={isDocumentWaitingFor(row, user.email)}
          />
        )}

        {canDeleteDocument && (
          <EnvelopeDeleteDialog
            id={row.envelopeId}
            type={EnvelopeType.DOCUMENT}
            status={row.status}
            title={row.title}
            canManageDocument={true}
            trigger={
              <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
                <div>
                  <Trash2 className="mr-2 h-4 w-4" />
                  <Trans>Delete</Trans>
                </div>
              </DropdownMenuItem>
            }
          />
        )}

        <DropdownMenuLabel>
          <Trans>Share</Trans>
        </DropdownMenuLabel>

        {/* REVALLE: (v.71) só para quem o servidor mandou os links: quem enviou e Gerente/Administrador do time. */}
        {hasAllSigningLinks(row.recipients) && (
          <DocumentRecipientLinkCopyDialog
            recipients={row.recipients}
            trigger={
              <DropdownMenuItem disabled={!isPending} asChild onSelect={(e) => e.preventDefault()}>
                <div>
                  <Copy className="mr-2 h-4 w-4" />
                  <Trans>Signing Links</Trans>
                </div>
              </DropdownMenuItem>
            }
          />
        )}

        {canChangeDocument && (
          <EnvelopeRedistributeDialog
            envelope={{
              id: row.envelopeId,
              status: row.status,
              type: EnvelopeType.DOCUMENT,
              recipients: row.recipients,
            }}
            envelopeType={EnvelopeType.DOCUMENT}
            trigger={
              <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
                <div>
                  <History className="mr-2 h-4 w-4" />
                  <Trans>Resend</Trans>
                </div>
              </DropdownMenuItem>
            }
          />
        )}

        {/* REVALLE: sem "Share Signing Card" (link público e cartão para X/Twitter): documento interno não vai para rede social */}
      </DropdownMenuContent>

      <EnvelopeRenameDialog
        id={row.envelopeId}
        initialTitle={row.title}
        open={isRenameDialogOpen}
        onOpenChange={setRenameDialogOpen}
        onSuccess={async () => {
          await trpcUtils.document.findDocumentsInternal.invalidate();
        }}
      />
    </DropdownMenu>
  );
};
