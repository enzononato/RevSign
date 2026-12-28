import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { DOCUMENT_CHANGE_FORBIDDEN_CODE } from '@documenso/lib/revalle/document-permission';

/**
 * REVALLE (v.70): a recusa de `assertCanChangeDocument` na API v1: 403 para quem vê e não pode alterar, 404 para quem não vê.
 * Sem isto, o que a v1 não prevê saía 401 ("Unauthorized") ou 500. Outros erros: `null` (seguem como sempre).
 */
export const documentChangeRefusal = (err: unknown) => {
  if (!(err instanceof AppError)) {
    return null;
  }

  if (err.code === DOCUMENT_CHANGE_FORBIDDEN_CODE) {
    return { status: 403, body: { message: err.message } } as const;
  }

  if (err.code === AppErrorCode.NOT_FOUND && err.statusCode === 404) {
    return { status: 404, body: { message: err.message } } as const;
  }

  return null;
};
