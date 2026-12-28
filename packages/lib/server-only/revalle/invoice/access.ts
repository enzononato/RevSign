import { prisma } from '@documenso/prisma';
import { RevalleInvoiceStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';
import { getEnvelopeWhereInput } from '../../envelope/get-envelope-by-id';
import { isContentControlled } from '../content/permission';
import { assertCanChangeDocument } from '../document-permission/guard';
import { isFinanceMember } from '../finance/members';
import { isInvoiceInUserScope } from './unit-scope';

/**
 * Quem pode ver e mexer na classificação: o dono do documento, quem é do time com acesso a ele (mesma regra do
 * editor, `getEnvelopeWhereInput`, com o time do próprio documento) e o admin do sistema. Signatário não tem sessão
 * de editor e nunca passa. Sem acesso = 404 (não revela que o documento existe).
 * v.33: com a variável dos donos preenchida, o admin (com a permissão de ver o conteúdo ou sem ela) só passa direto no que já
 * é nota fiscal e no que ele enviou. Num documento comum, marcar como nota abriria o PDF, sem registro, para ele e para todo
 * admin: vale o papel dele no time (a permissão é só leitura).
 */
export const assertInvoiceEnvelopeAccess = async ({ envelopeId, userId }: { envelopeId: string; userId: number }) => {
  const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Documento não encontrado.' });

  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: { id: true, teamId: true, userId: true, revalleInvoice: { select: { isInvoice: true } } },
  });

  if (!envelope) {
    throw notFound();
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (!user) {
    throw notFound();
  }

  const isInvoice = envelope.revalleInvoice?.isInvoice === RevalleInvoiceStatus.YES;

  if (isAdmin(user) && (isInvoice || envelope.userId === userId || !isContentControlled())) {
    return;
  }

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id: { type: 'envelopeId', id: envelopeId },
    userId,
    teamId: envelope.teamId,
    type: null,
  }).catch(() => {
    throw notFound();
  });

  const allowed = await prisma.envelope.findFirst({ where: envelopeWhereInput, select: { id: true } });

  if (!allowed) {
    throw notFound();
  }
};

/**
 * v.70: quem ALTERA a nota no documento (é nota ou não, tipo do arquivo, conta, centro, descrição, pagamento, sugestão da
 * IA): a mesma regra de alterar o documento. O admin segue como estava, e o Financeiro que alcança o documento continua
 * mexendo nas notas das unidades que cobre. Antes, bastava ter recebido o rascunho no mesmo time.
 */
export const assertInvoiceEnvelopeWritable = async ({ envelopeId, userId }: { envelopeId: string; userId: number }) => {
  await assertInvoiceEnvelopeAccess({ envelopeId, userId });

  const [envelope, user] = await Promise.all([
    prisma.envelope.findUniqueOrThrow({
      where: { id: envelopeId },
      select: { teamId: true, revalleInvoice: { select: { isInvoice: true } } },
    }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { roles: true } }),
  ]);

  if (isAdmin(user)) {
    return;
  }

  if (
    envelope.revalleInvoice?.isInvoice === RevalleInvoiceStatus.YES &&
    (await isFinanceMember(userId)) &&
    (await isInvoiceInUserScope({ envelopeId, userId }))
  ) {
    return;
  }

  await assertCanChangeDocument({ id: { type: 'envelopeId', id: envelopeId }, userId, teamId: envelope.teamId });
};
