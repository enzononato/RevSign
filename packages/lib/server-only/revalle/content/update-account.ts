import { prisma } from '@documenso/prisma';
import { RevalleContentAccessKind, Role } from '@prisma/client';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { type UpdateUserOptions, updateUser } from '../../admin/update-user';
import { hasRevalleEmailChanged } from '../email-change';
import { recordContentEvent } from './log';
import { assertContentAccountChange, isContentControlled, lockAccount } from './permission';

/**
 * REVALLE (v.33): a edição de conta do painel, com as regras da permissão de ver o conteúdo:
 * - só um dono troca o e-mail de um dono ou de quem tem a permissão, dá a uma conta o e-mail de um dono ou tira o papel de
 *   admin de um dono (403);
 * - deixar de ser admin tira a permissão, e isso fica registrado;
 * - a troca do e-mail de uma conta fica registrada: quem controla o e-mail novo pode entrar como a pessoa.
 * Sem a variável, só a primeira e a última não valem; a permissão gravada sai do mesmo jeito.
 */
export const updateUserWithContentRules = async ({
  id,
  name,
  email,
  roles,
  actorId,
  requestMetadata,
}: Omit<UpdateUserOptions, 'revalleTx'> & {
  actorId: number;
  requestMetadata: RequestMetadata | undefined;
}): Promise<void> => {
  const losesAdmin = roles !== undefined && !roles.includes(Role.ADMIN);

  await assertContentAccountChange({ actorId, userId: id, nextEmail: email, losesAccount: losesAdmin });

  await prisma.$transaction(async (tx) => {
    await lockAccount(tx, id);

    const current = await tx.user.findUnique({ where: { id }, select: { email: true } });

    if (current && email !== undefined && isContentControlled() && hasRevalleEmailChanged(current.email, email)) {
      // Antes da troca: a linha guarda o e-mail antigo em `targetEmail` e o novo em `detail`.
      await recordContentEvent({
        tx,
        kind: RevalleContentAccessKind.ACCOUNT_EMAIL_CHANGED,
        actorId,
        targetUserId: id,
        detail: email,
        requestMetadata,
      });
    }

    if (losesAdmin) {
      const { count } = await tx.revalleContentGrant.deleteMany({ where: { userId: id } });

      if (count > 0) {
        await recordContentEvent({
          tx,
          kind: RevalleContentAccessKind.PERMISSION_REVOKED,
          actorId,
          targetUserId: id,
          requestMetadata,
        });
      }
    }

    await updateUser({ id, name, email, roles, revalleTx: tx });
  });
};
