import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  Prisma,
  RevalleUserStatusAction,
  RevalleUserStatusSource,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { parseBirthDateInput } from '../../../revalle/birth-date';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { isValidCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { OWNER_CHECK_ERRORS, OWNER_FLAG_ERRORS } from '../../../revalle/owner-check';
import { logger } from '../../../utils/logger';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { colaboradorBirthDateMatches } from '../colaboradores/birth-date-key';
import type { Colaborador } from '../colaboradores/repository';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { isRevalleIdentityCheckDisabled, logRevalleBaseUnavailable } from '../gate/get-gate-state';
import { findIdentityConflict } from '../gate/identity-conflict';
import { revokeUserHelpAiConnections } from '../help-ai/connections';
import { ownerFlagBlock } from './eligibility';
import { type ExpectedOwnerInput, findExpectedOwner } from './expected-owner';
import { notifyOwnerCheck } from './notify';
import { moveLinkToExpectedOwner, ownerCpfKey, ownerCpfVerdict } from './state';

/**
 * REVALLE (v.52): "E-mail mudou de dono". O admin marca a conta; enquanto a marca existir, a conta só abre a tela
 * "Confirme seus dados", e quem entrar confirma CPF e data de nascimento (conferidos no RH). Nada de CPF, data ou e-mail
 * nos logs: só o `userId`.
 */

/** A conta precisa confirmar os dados? Verificação de identidade desligada ou banco fora do ar: não prende ninguém. */
export const mustConfirmOwner = async (userId: number): Promise<boolean> => {
  if (isRevalleIdentityCheckDisabled()) {
    return false;
  }

  try {
    return (await prisma.revalleOwnerCheck.count({ where: { userId } })) > 0;
  } catch (error) {
    console.error(`[revalle] Confirme seus dados: marca não lida (${revalleErrorCode(error)}).`);

    return false;
  }
};

const flagError = (error: (typeof OWNER_FLAG_ERRORS)[keyof typeof OWNER_FLAG_ERRORS]) =>
  new AppError(error.code, { message: error.message, userMessage: error.message, statusCode: 400 });

export type OwnerCheckView = { pending: boolean; flaggedAt: Date | null };

/**
 * O admin marca a conta. Numa transação:
 * - o vínculo e-mail ↔ CPF sai; o CPF dele fica só como HMAC na marca, recusado na confirmação e no portão;
 * - a senha, o autenticador, as chaves de acesso e os tokens de API da conta deixam de valer: só quem tem a caixa de
 *   e-mail entra de novo ("Esqueci minha senha"), e não a pessoa anterior que ainda sabe a senha;
 * - os documentos ainda pendentes para esse e-mail voltam a pedir a identidade (quem já assinou não muda).
 * Depois, as sessões caem e sai o e-mail de aviso. Marcar de novo refaz tudo sem repetir o histórico. Um vínculo nascido
 * depois da marca é de quem tem a conta agora (o portão exige a sessão dela): sai, mas não vira chave recusada.
 * As pessoas do RH com o e-mail não viram chave: o RH pode já ter posto o e-mail na pessoa nova.
 *
 * v.73: com `person`, o admin diz de quem a conta passa a ser. Só essa pessoa confirma, e o vínculo dela com o e-mail
 * antigo passa para este (senão seria conflito). Ela ainda prova quem é, com CPF e data de nascimento.
 */
export const flagOwnerChange = async ({
  userId,
  actorId,
  person = null,
}: {
  userId: number;
  actorId: number;
  person?: ExpectedOwnerInput | null;
}): Promise<OwnerCheckView> => {
  if (isRevalleIdentityCheckDisabled()) {
    throw flagError(OWNER_FLAG_ERRORS.IDENTITY_OFF);
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, roles: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Conta não encontrada.', statusCode: 404 });
  }

  const email = normalizeEmail(user.email);
  const block = ownerFlagBlock({ email, roles: user.roles });

  if (block) {
    throw flagError(block);
  }

  const expected = person ? await findExpectedOwner(person) : null;

  if (person && !expected) {
    throw flagError(OWNER_FLAG_ERRORS.PERSON_NOT_FOUND);
  }

  const expectedData = { expectedCpfKey: expected?.key ?? null, expectedName: expected?.name ?? null };

  const flagOnce = () =>
    prisma.$transaction(async (tx) => {
      const link = await tx.revalleEmailLink.findUnique({ where: { email } });

      if (link && expected && ownerCpfKey(link.cpf) === expected.key) {
        throw flagError(OWNER_FLAG_ERRORS.ALREADY_OWNER);
      }

      if (link) {
        await tx.revalleEmailLink.deleteMany({ where: { id: link.id } });
      }

      const existing = await tx.revalleOwnerCheck.findUnique({ where: { userId } });
      const check = existing
        ? await tx.revalleOwnerCheck.update({ where: { userId }, data: expectedData })
        : await tx.revalleOwnerCheck.create({
            data: {
              userId,
              flaggedById: actorId,
              previousCpfKeys: link ? [ownerCpfKey(link.cpf)] : [],
              ...expectedData,
            },
          });

      await tx.user.update({
        where: { id: userId },
        data: { password: null, twoFactorEnabled: false, twoFactorSecret: null, twoFactorBackupCodes: null },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.passkey.deleteMany({ where: { userId } });
      await tx.apiToken.deleteMany({ where: { userId } });
      // v.67: a pessoa nova não herda o Claude ou o ChatGPT ligados à Ajuda, nem o perfil que deixava ligar.
      await tx.revalleHelpAiUser.deleteMany({ where: { userId } });
      await revokeUserHelpAiConnections(tx, userId, 'ACCESS');

      // O termo aceito fica. Linha antiga, de antes de o portão gravar o e-mail, é achada pelo e-mail do destinatário.
      const reset = await tx.revalleRecipientGate.updateMany({
        where: {
          OR: [{ email }, { email: null, recipient: { email: insensitiveEquals(email) } }],
          identityStatus: { in: ['LINKED', 'CONFIRMED', 'VERIFIED'] },
          recipient: { signingStatus: SigningStatus.NOT_SIGNED, envelope: { status: DocumentStatus.PENDING } },
        },
        data: { identityStatus: 'PENDING', cpf: null, pendingCpf: null, identityConfirmedAt: null },
      });

      if (!existing) {
        await tx.revalleUserStatusEvent.create({
          data: {
            userId,
            action: RevalleUserStatusAction.OWNER_CHANGE_FLAGGED,
            source: RevalleUserStatusSource.ADMIN,
            actorId,
          },
        });
      }

      return { check, resetCount: reset.count, hadLink: !!link };
    });

  let flagged: Awaited<ReturnType<typeof flagOnce>>;

  try {
    flagged = await flagOnce();
  } catch (error) {
    // Dois cliques ao mesmo tempo: a outra transação criou a marca; esta refaz em cima dela.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
      throw error;
    }

    flagged = await flagOnce();
  }

  logger.info({
    msg: '[RevSign] e-mail marcado como de outro dono',
    userId,
    hadLink: flagged.hadLink,
    pendingDocumentsReset: flagged.resetCount,
    hasExpectedPerson: expected !== null,
  });

  await prisma.session.deleteMany({ where: { userId } }).catch((error: unknown) => {
    logger.error({ msg: '[RevSign] sessões não encerradas na troca de dono', userId, code: revalleErrorCode(error) });
  });

  await notifyOwnerCheck({ userId }).catch((error: unknown) => {
    logger.error({ msg: '[RevSign] aviso da troca de dono não enviado', userId, code: revalleErrorCode(error) });
  });

  return { pending: true, flaggedAt: flagged.check.createdAt };
};

/** Desfazer (marcada por engano): a marca sai. O vínculo removido não volta; o próximo documento pede o CPF. */
export const cancelOwnerChange = async ({ userId, actorId }: { userId: number; actorId: number }) => {
  const removed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.revalleOwnerCheck.deleteMany({ where: { userId } });

    if (count > 0) {
      await tx.revalleUserStatusEvent.create({
        data: {
          userId,
          action: RevalleUserStatusAction.OWNER_CHANGE_CANCELLED,
          source: RevalleUserStatusSource.ADMIN,
          actorId,
        },
      });
    }

    return count > 0;
  });

  if (removed) {
    logger.info({ msg: '[RevSign] marca de troca de dono desfeita', userId });
  }

  return { pending: false, flaggedAt: null } satisfies OwnerCheckView;
};

// 10 conferências por conta a cada 24 horas, ajustável em NEXT_PRIVATE_REVALLE_RATE_LIMITS (`revalle.owner-check`).
const ownerCheckRateLimit = createRateLimit({ action: 'revalle.owner-check', max: 10, window: '24h' });

const checkError = (error: (typeof OWNER_CHECK_ERRORS)[keyof typeof OWNER_CHECK_ERRORS]) => {
  if (error.code !== OWNER_CHECK_ERRORS.UNAVAILABLE.code) {
    logger.warn({ msg: '[RevSign] confirmação de dados recusada', code: error.code });
  }

  return new AppError(error.code, { message: error.message, userMessage: error.message, statusCode: error.statusCode });
};

class ConflictError extends Error {}
class StaleCheckError extends Error {}

/**
 * A pessoa da conta marcada confirma CPF e data de nascimento. Confere no RH (pessoa ativa, data certa), recusa o CPF do
 * dono anterior e o CPF já ligado a outro e-mail (ou com outro e-mail no RH, como no cadastro). Deu certo: o vínculo novo
 * nasce, o nome da conta vira o do RH, a marca sai e a tela "Suas unidades" volta a aparecer (a pessoa escolhe o time
 * dela). Sem marca: não faz nada.
 */
export const confirmOwnerIdentity = async ({
  userId,
  cpf,
  birthDate,
}: {
  userId: number;
  cpf: string;
  birthDate: string;
}): Promise<{ confirmed: boolean }> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, revalleOwnerCheck: { select: { previousCpfKeys: true, expectedCpfKey: true } } },
  });

  if (!user?.revalleOwnerCheck) {
    return { confirmed: false };
  }

  const typedCpf = cpf.trim();
  const isoBirthDate = parseBirthDateInput(birthDate.trim());

  if (!isValidCpf(typedCpf) || !isoBirthDate) {
    throw checkError(OWNER_CHECK_ERRORS.INVALID);
  }

  const attempts = await ownerCheckRateLimit.check({ ip: 'owner-check', identifier: `user:${userId}` });

  if (attempts.isLimited) {
    throw checkError(OWNER_CHECK_ERRORS.LIMITED);
  }

  const repository = getColaboradoresRepository();

  if (!repository) {
    logRevalleBaseUnavailable();

    throw checkError(OWNER_CHECK_ERRORS.UNAVAILABLE);
  }

  let colaborador: Colaborador | null;

  try {
    colaborador = await repository.findByCpf(typedCpf);
  } catch (error) {
    logRevalleBaseUnavailable(error);

    throw checkError(OWNER_CHECK_ERRORS.UNAVAILABLE);
  }

  if (
    !colaborador ||
    !colaboradorBirthDateMatches(colaborador, isoBirthDate) ||
    isInactiveSituacao(colaborador.situacao)
  ) {
    throw checkError(OWNER_CHECK_ERRORS.INVALID);
  }

  const { expectedCpfKey } = user.revalleOwnerCheck;
  const verdict = ownerCpfVerdict(user.revalleOwnerCheck, colaborador.cpf);

  if (verdict === 'PREVIOUS') {
    throw checkError(OWNER_CHECK_ERRORS.PREVIOUS_OWNER);
  }

  if (verdict === 'OTHER') {
    throw checkError(OWNER_CHECK_ERRORS.NOT_EXPECTED);
  }

  const email = normalizeEmail(user.email);

  const hrName = colaborador.nome.trim();

  try {
    await prisma.$transaction(async (tx) => {
      // Primeiro a marca, a mesma que foi lida: se o admin a desfez ou indicou outra pessoa enquanto o RH respondia, nada
      // muda (a tela recarrega e pergunta de novo, se for o caso).
      const { count } = await tx.revalleOwnerCheck.deleteMany({
        where: { userId, expectedCpfKey: expectedCpfKey ?? null },
      });

      if (count === 0) {
        throw new StaleCheckError();
      }

      // Um vínculo pode ter nascido depois da marca (a pessoa confirmou o CPF num documento): só vale se é o mesmo CPF.
      const { cpf: hrCpf } = colaborador;

      if (verdict === 'EXPECTED') {
        // v.73: indicada pelo admin: o vínculo sai do e-mail antigo dela e vem para este.
        await moveLinkToExpectedOwner(tx, email, hrCpf);
      } else if (await findIdentityConflict(tx, { cpf: hrCpf, email, hrEmail: colaborador.email })) {
        throw new ConflictError();
      }

      const existing = await tx.revalleEmailLink.findUnique({ where: { email } });

      if (!existing) {
        await tx.revalleEmailLink.create({ data: { email, cpf: colaborador.cpf } });
      }

      if (hrName) {
        await tx.user.update({ where: { id: userId }, data: { name: hrName.slice(0, 255) } });
      }

      // A pessoa nova escolhe o time dela na tela "Suas unidades".
      await tx.revalleUnitChoice.updateMany({
        where: { userId },
        data: { confirmedAt: null, standardTeamChosenAt: null },
      });

      await tx.revalleUserStatusEvent.create({
        data: {
          userId,
          action: RevalleUserStatusAction.OWNER_CONFIRMED,
          source: RevalleUserStatusSource.SELF,
          actorId: userId,
        },
      });
    });
  } catch (error) {
    if (error instanceof StaleCheckError) {
      return { confirmed: false };
    }

    if (
      error instanceof ConflictError ||
      (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    ) {
      throw checkError(OWNER_CHECK_ERRORS.CONFLICT);
    }

    throw error;
  }

  logger.info({ msg: '[RevSign] dados confirmados depois da troca de dono', userId });

  return { confirmed: true };
};

/** Para a página Pessoas: as contas marcadas, com a data. */
export const findOwnerChecks = async (userIds: number[]) =>
  await prisma.revalleOwnerCheck.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, createdAt: true, expectedName: true },
  });
