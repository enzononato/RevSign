/**
 * REVALLE (v.69): documento assinado nunca é excluído, nem pelo admin; quem só recebeu não exclui para os outros. Regra pura,
 * a mesma na tela e no servidor (`server-only/revalle/document-deletion`). O gatilho do banco (migração v69) repete a parte
 * "tem assinatura?".
 */

type RuleRecipient = { role: string; signingStatus: string; email?: string };

type RuleDocument = { status: string; recipients: RuleRecipient[] };

export const DOCUMENT_SIGNED_CODE = 'REVALLE_DOCUMENT_SIGNED';
export const DOCUMENT_DELETE_FORBIDDEN_CODE = 'REVALLE_DOCUMENT_DELETE_FORBIDDEN';
export const DOCUMENT_CHANGED_CODE = 'REVALLE_DOCUMENT_CHANGED';
export const DOCUMENT_WAITING_FOR_YOU_CODE = 'REVALLE_DOCUMENT_WAITING_FOR_YOU';
export const DOCUMENT_DRAFT_ARCHIVE_CODE = 'REVALLE_DOCUMENT_DRAFT_ARCHIVE';
export const SIGNED_DOCUMENTS_KEPT_CODE = 'REVALLE_SIGNED_DOCUMENTS_KEPT';

export const DOCUMENT_SIGNED_MESSAGE =
  'Documento com assinatura não pode ser excluído, nem pelo administrador. Você pode arquivar: ele sai só da sua lista.';

export const DOCUMENT_DELETE_FORBIDDEN_MESSAGE =
  'Só quem enviou o documento, ou um Gerente ou Administrador do time, pode excluir. Você pode arquivar para tirar da sua lista.';

export const DOCUMENT_CHANGED_MESSAGE = 'O documento mudou enquanto era excluído. Atualize a página e tente de novo.';

export const DOCUMENT_WAITING_FOR_YOU_MESSAGE =
  'Este documento espera a sua assinatura. Assine ou recuse antes de arquivar.';

export const DOCUMENT_DRAFT_ARCHIVE_MESSAGE = 'Rascunho não é arquivado: exclua ou envie o documento.';

/**
 * Concluído, ou com alguém que já concluiu a parte dele (assinou, aprovou ou marcou como visto), em qualquer situação. Quem
 * só recebe cópia (CC) nasce "assinado" no Documenso e não conta.
 */
export const isSignedDocument = ({ status, recipients }: RuleDocument): boolean =>
  status === 'COMPLETED' ||
  recipients.some((recipient) => recipient.role !== 'CC' && recipient.signingStatus === 'SIGNED');

/** Quem manda no documento: dono, ou Gerente/Administrador do time dele (a mesma regra do cancelamento). */
export const canManageDocumentDeletion = ({
  isOwner,
  teamRole,
}: {
  isOwner: boolean;
  /** O papel no time DO documento; `null` para quem não é do time. */
  teamRole: string | null | undefined;
}): boolean => isOwner || teamRole === 'MANAGER' || teamRole === 'ADMIN';

/** O documento enviado ainda espera esta pessoa (assinar, aprovar ou ver)? */
export const isDocumentWaitingFor = ({ status, recipients }: RuleDocument, email: string): boolean =>
  status === 'PENDING' &&
  recipients.some(
    (recipient) =>
      recipient.role !== 'CC' &&
      recipient.signingStatus === 'NOT_SIGNED' &&
      recipient.email?.toLowerCase() === email.toLowerCase(),
  );

/** Por que um documento do lote não foi excluído ou arquivado. */
export const BULK_FAILURE_REASONS = ['SIGNED', 'FORBIDDEN', 'WAITING_FOR_YOU', 'DRAFT', 'PATRIMONIO', 'OTHER'] as const;

export type BulkFailureReason = (typeof BULK_FAILURE_REASONS)[number];

export const bulkFailureReasonOf = (code: string | undefined): BulkFailureReason => {
  switch (code) {
    case DOCUMENT_SIGNED_CODE:
      return 'SIGNED';
    case DOCUMENT_DELETE_FORBIDDEN_CODE:
    case 'NOT_FOUND':
      return 'FORBIDDEN';
    case DOCUMENT_WAITING_FOR_YOU_CODE:
      return 'WAITING_FOR_YOU';
    case DOCUMENT_DRAFT_ARCHIVE_CODE:
      return 'DRAFT';
    case 'PATRIMONIO_TERMO_LOCKED':
      return 'PATRIMONIO';
    default:
      return 'OTHER';
  }
};

const failureText = (reason: BulkFailureReason, count: number): string => {
  const one = count === 1;

  switch (reason) {
    case 'SIGNED':
      return one ? '1 já tem assinatura (dá para arquivar)' : `${count} já têm assinatura (dá para arquivar)`;
    case 'FORBIDDEN':
      return `${count} você não pode excluir (só quem enviou, ou Gerente ou Administrador do time)`;
    case 'WAITING_FOR_YOU':
      return one ? '1 espera a sua assinatura' : `${count} esperam a sua assinatura`;
    case 'DRAFT':
      return one ? '1 é rascunho' : `${count} são rascunhos`;
    case 'PATRIMONIO':
      return one ? '1 é termo do Patrimônio' : `${count} são termos do Patrimônio`;
    default:
      return one ? '1 falhou, tente de novo' : `${count} falharam, tente de novo`;
  }
};

/** "2 já têm assinatura (dá para arquivar); 1 espera a sua assinatura." Vazio sem falhas. */
export const describeBulkFailures = (failures: { reason: BulkFailureReason }[]): string => {
  const parts = BULK_FAILURE_REASONS.flatMap((reason) => {
    const count = failures.filter((failure) => failure.reason === reason).length;

    return count > 0 ? [failureText(reason, count)] : [];
  });

  return parts.length > 0 ? `${parts.join('; ')}.` : '';
};
