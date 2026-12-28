/**
 * REVALLE (v.70): quem manda num documento e numa pasta. Regra pura, a mesma na tela e no servidor
 * (`server-only/revalle/document-permission`): alterar, enviar, reenviar, cancelar e excluir são de quem enviou o documento ou
 * do Gerente/Administrador do time DELE. Quem só recebeu continua vendo, assinando, baixando e arquivando.
 */

export const DOCUMENT_CHANGE_FORBIDDEN_CODE = 'REVALLE_DOCUMENT_CHANGE_FORBIDDEN';
export const FOLDER_CHANGE_FORBIDDEN_CODE = 'REVALLE_FOLDER_CHANGE_FORBIDDEN';
export const UNIT_LEAVE_FORBIDDEN_CODE = 'REVALLE_UNIT_LEAVE_FORBIDDEN';

export const DOCUMENT_CHANGE_FORBIDDEN_MESSAGE =
  'Só quem enviou o documento, ou um Gerente ou Administrador do time dele, pode alterar. Peça a essa pessoa.';

export const FOLDER_CHANGE_FORBIDDEN_MESSAGE =
  'Só quem criou a pasta, ou um Gerente ou Administrador do time, pode alterar ou apagar. Você pode guardar nela os seus documentos.';

export const UNIT_LEAVE_FORBIDDEN_MESSAGE =
  'Ninguém sai sozinho de uma unidade da Revalle. Se você mudou de unidade ou de time, fale com o TI.';

/** Excluir a própria conta também tira a pessoa da unidade. */
export const UNIT_ACCOUNT_DELETE_FORBIDDEN_MESSAGE =
  'A conta de quem está numa unidade da Revalle só é excluída pelo TI. Fale com o TI.';

type Standing = {
  /** Quem enviou o documento, ou quem criou a pasta. */
  isOwner: boolean;
  /** O papel no time DO documento ou da pasta; `null` para quem não é do time. */
  teamRole: string | null | undefined;
};

const isOwnerOrManager = ({ isOwner, teamRole }: Standing): boolean =>
  isOwner || teamRole === 'MANAGER' || teamRole === 'ADMIN';

export const canManageDocument = isOwnerOrManager;

export const canManageFolder = isOwnerOrManager;

/** "2 ficaram onde estavam (…)." para o lote de mover. Vazio quando todos foram. */
export const describeNotMoved = (count: number): string => {
  if (count === 0) {
    return '';
  }

  const kept = count === 1 ? '1 ficou onde estava' : `${count} ficaram onde estavam`;

  return `${kept}: só quem enviou, ou Gerente ou Administrador do time, pode mover.`;
};
