import { createHmac } from 'node:crypto';
import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';

import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { maskFormEmail } from '../../../revalle/forms/email-code';
import {
  FORM_LINK_NO_EMAIL_HINT,
  FORM_LINK_PER_PERSON_LIMITS,
  formLinkNoticeMessage,
  planFormLinkBulk,
} from '../../../revalle/forms/link-notice';
import {
  bulkResendPlan,
  REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT,
  REVALLE_BULK_RESEND_PER_MINUTE_MAX,
} from '../../../revalle/signup-confirmation';
import { capBatchByAllowance } from '../../../revalle/smtp-budget';
import { logger } from '../../../utils/logger';
import { revalleErrorCode } from '../error-code';
import { getBulkEmailAllowance, getSmtpPerHour } from '../smtp-budget';
import { assertFormViewAccess } from './access';
import { reserveFormRollingEvent } from './attempts';
import { getSolidesPersonalEmails, reserveFormAddressSend, sendFormMail } from './email-code';
import { findMissingPeople, type RevalleFormFilters } from './missing';

// REVALLE (v.63): "Reenviar o link" (uma pessoa, na hora) e "Avisar quem falta" (em lote, aos poucos, como o "Reenviar
// para todos" da v.56: 1 por minuto sem NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR, até 5 por minuto com ele, só com o que sobra).
// Manda o link do formulário (nunca o código) ao e-mail pessoal do Sólides de quem está no "Quem falta". Pode o dono, o
// admin e quem acompanha (só para as pessoas das revendas dele: a pessoa fora do alcance responde 404). Limites: uma vez
// por pessoa em 24 h em cada formulário (venha de quem vier), o limite por endereço da v.61 (códigos e links somados) e
// um lote por vez em cada formulário. O e-mail nunca vai inteiro para a tela. Nada de CPF ou e-mail no log.

const PERSON_ACTION = 'revalle.form-link-person';

/** Um envio preso em SENDING há mais que isto (o servidor caiu no meio) vira FAILED. */
const STALE_SENDING_MS = 10 * 60 * 1000;

export type FormLinkNoticeStatus = 'QUEUED' | 'SENDING' | 'SENT' | 'SKIPPED' | 'FAILED';

const secret = () => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('NEXT_PRIVATE_ENCRYPTION_KEY is required for form links');
  }

  return DOCUMENSO_ENCRYPTION_KEY;
};

const hmac = (value: string) => createHmac('sha256', secret()).update(value).digest('hex');

/** Identifica a pessoa do "Quem falta" para a tela sem o CPF (vale só para este formulário). */
export const formMissingRef = (formId: string, cpf: string) =>
  hmac(`revalle-form-missing|v1|${formId}|${cpf}`).slice(0, 32);

const personKey = (formId: string, cpf: string) =>
  `form-link:${hmac(`revalle-form-link|v1|${formId}|${cpf}`).slice(0, 40)}`;

const fail = (code: AppErrorCode, message: string, statusCode: number) =>
  new AppError(code, { message, userMessage: message, statusCode });

const recentError = () =>
  fail(AppErrorCode.TOO_MANY_REQUESTS, 'Esta pessoa já recebeu o link deste formulário nas últimas 24 horas.', 429);

const addressLimitError = () =>
  fail(AppErrorCode.TOO_MANY_REQUESTS, 'Este e-mail já recebeu muitos envios hoje. Tente de novo mais tarde.', 429);

const noEmailError = () => fail(AppErrorCode.INVALID_BODY, `Esta pessoa está ${FORM_LINK_NO_EMAIL_HINT}.`, 400);

const personNotFound = () =>
  fail(AppErrorCode.NOT_FOUND, 'Esta pessoa não está no "Quem falta" deste formulário.', 404);

const assertFormOpen = (form: { closedAt: Date | null; closesAt: Date | null }, now: Date) => {
  if (form.closedAt !== null || (form.closesAt !== null && form.closesAt.getTime() <= now.getTime())) {
    throw fail(AppErrorCode.INVALID_REQUEST, 'O formulário não está recebendo respostas: o link não serviria.', 400);
  }
};

const formUrl = (code: string) =>
  `${(NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000').replace(/\/+$/, '')}/f/${encodeURIComponent(code)}`;

export type FormLinkState = { ref: string; emailMasked: string | null; lastSentAt: Date | null; queued: boolean };

/** Para as linhas do "Quem falta": a referência, o e-mail mascarado, o último link que saiu e se está na fila. */
export const loadFormLinkState = async (formId: string, cpfs: string[]): Promise<Map<string, FormLinkState>> => {
  if (cpfs.length === 0) {
    return new Map();
  }

  const [emails, notices] = await Promise.all([
    getSolidesPersonalEmails(cpfs),
    prisma.revalleFormLinkNotice.findMany({
      where: { formId, cpf: { in: [...new Set(cpfs)] }, status: { in: ['SENT', 'QUEUED', 'SENDING'] } },
      select: { cpf: true, status: true, sentAt: true },
    }),
  ]);

  const state = new Map<string, FormLinkState>();

  for (const cpf of cpfs) {
    const email = emails.get(cpf) ?? null;

    state.set(cpf, {
      ref: formMissingRef(formId, cpf),
      emailMasked: maskFormEmail(email),
      lastSentAt: null,
      queued: false,
    });
  }

  for (const notice of notices) {
    const row = state.get(notice.cpf);

    if (!row) {
      continue;
    }

    if (notice.status === 'SENT' && notice.sentAt && (!row.lastSentAt || notice.sentAt > row.lastSentAt)) {
      row.lastSentAt = notice.sentAt;
    } else if (notice.status !== 'SENT') {
      row.queued = true;
    }
  }

  return state;
};

type DeliverOutcome = { ok: true } | { ok: false; reason: 'RECENT' | 'ADDRESS_LIMIT' | 'FAILED' };

/** Reserva os limites e manda. Recusado ou falhou: nada fica contado. Nunca lança. */
const deliverLink = async ({
  form,
  cpf,
  email,
  now,
}: {
  form: { id: string; code: string; title: string; closesAt: Date | null };
  cpf: string;
  email: string;
  now: Date;
}): Promise<DeliverOutcome> => {
  let releasePerson: () => Promise<void>;

  try {
    releasePerson = await reserveFormRollingEvent({
      key: personKey(form.id, cpf),
      action: PERSON_ACTION,
      limits: FORM_LINK_PER_PERSON_LIMITS,
      limited: recentError,
      now,
    });
  } catch {
    return { ok: false, reason: 'RECENT' };
  }

  let releaseAddress: () => Promise<void>;

  try {
    releaseAddress = await reserveFormAddressSend(email, addressLimitError, now);
  } catch {
    await releasePerson();

    return { ok: false, reason: 'ADDRESS_LIMIT' };
  }

  try {
    const message = formLinkNoticeMessage({ title: form.title, url: formUrl(form.code), closesAt: form.closesAt });

    await sendFormMail({ to: email, ...message });

    return { ok: true };
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: link não enviado', code: revalleErrorCode(error) });
    await Promise.all([releasePerson(), releaseAddress()]).catch(() => undefined);

    return { ok: false, reason: 'FAILED' };
  }
};

/** "Reenviar o link" de uma pessoa do "Quem falta", na hora. */
export const sendFormLinkToPerson = async ({
  userId,
  formId,
  ref,
  now = new Date(),
}: {
  userId: number;
  formId: string;
  ref: string;
  now?: Date;
}): Promise<{ sentTo: string; sentAt: Date }> => {
  const { form, scope } = await assertFormViewAccess(userId, formId);

  assertFormOpen(form, now);

  const { people } = await findMissingPeople({ form, scope });
  const person = people.find((candidate) => formMissingRef(form.id, candidate.cpf) === ref);

  if (!person) {
    throw personNotFound();
  }

  const email = (await getSolidesPersonalEmails([person.cpf])).get(person.cpf);

  if (!email) {
    throw noEmailError();
  }

  const notice = await prisma.revalleFormLinkNotice.create({
    data: { formId, cpf: person.cpf, status: 'SENDING', sentById: userId },
    select: { id: true },
  });

  const outcome = await deliverLink({ form, cpf: person.cpf, email, now });

  await prisma.revalleFormLinkNotice.update({
    where: { id: notice.id },
    data: outcome.ok
      ? { status: 'SENT', sentAt: now }
      : { status: outcome.reason === 'FAILED' ? 'FAILED' : 'SKIPPED', reason: outcome.reason },
  });

  if (!outcome.ok) {
    if (outcome.reason === 'RECENT') {
      throw recentError();
    }

    if (outcome.reason === 'ADDRESS_LIMIT') {
      throw addressLimitError();
    }

    throw fail(AppErrorCode.NOT_SETUP, 'Não foi possível enviar o e-mail agora. Tente de novo em instantes.', 503);
  }

  return { sentTo: maskFormEmail(email) ?? '', sentAt: now };
};

const planFor = async ({
  form,
  scope,
  filters,
  now,
}: {
  form: Parameters<typeof findMissingPeople>[0]['form'];
  scope: Parameters<typeof findMissingPeople>[0]['scope'];
  filters: RevalleFormFilters;
  now: Date;
}) => {
  const { people } = await findMissingPeople({ form, scope, filters });
  const state = await loadFormLinkState(
    form.id,
    people.map((person) => person.cpf),
  );
  const emails = await getSolidesPersonalEmails(people.map((person) => person.cpf));

  return planFormLinkBulk(
    people.map((person) => ({
      cpf: person.cpf,
      email: emails.get(person.cpf) ?? null,
      lastSentAt: state.get(person.cpf)?.lastSentAt ?? null,
      queued: state.get(person.cpf)?.queued ?? false,
    })),
    now,
  );
};

export type FormLinkBulkStatus = {
  running: boolean;
  total: number;
  sent: number;
  skipped: number;
  failed: number;
  queued: number;
  skippedNoEmail: number;
  skippedRecent: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  secondsBetween: number;
};

const secondsBetween = () => bulkResendPlan(1, getSmtpPerHour()).secondsBetween;

const runStatus = async (formId: string): Promise<FormLinkBulkStatus> => {
  const run = await prisma.revalleFormLinkRun.findFirst({
    where: { formId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      activeFormId: true,
      total: true,
      skippedNoEmail: true,
      skippedRecent: true,
      createdAt: true,
      finishedAt: true,
    },
  });

  const empty = {
    running: false,
    total: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    queued: 0,
    skippedNoEmail: 0,
    skippedRecent: 0,
    startedAt: null,
    finishedAt: null,
    secondsBetween: secondsBetween(),
  };

  if (!run) {
    return empty;
  }

  const groups = await prisma.revalleFormLinkNotice.groupBy({
    by: ['status'],
    where: { runId: run.id },
    _count: { _all: true },
  });
  const count = (...statuses: FormLinkNoticeStatus[]) =>
    groups
      .filter((group) => statuses.includes(group.status as FormLinkNoticeStatus))
      .reduce((sum, group) => sum + group._count._all, 0);

  return {
    ...empty,
    running: run.activeFormId !== null,
    total: run.total,
    sent: count('SENT'),
    skipped: count('SKIPPED'),
    failed: count('FAILED'),
    queued: count('QUEUED', 'SENDING'),
    skippedNoEmail: run.skippedNoEmail,
    skippedRecent: run.skippedRecent,
    startedAt: run.createdAt,
    finishedAt: run.finishedAt,
  };
};

/** O que o "Avisar quem falta" faria agora (para a tela confirmar): quantos, o ritmo e quem fica de fora. */
export const getFormLinkBulkPlan = async ({
  userId,
  formId,
  filters = {},
  now = new Date(),
}: {
  userId: number;
  formId: string;
  filters?: RevalleFormFilters;
  now?: Date;
}) => {
  const { form, scope } = await assertFormViewAccess(userId, formId);
  const plan = await planFor({ form, scope, filters, now });
  const pace = bulkResendPlan(plan.toSend.length, getSmtpPerHour());
  const status = await runStatus(formId);

  return {
    count: plan.toSend.length,
    withoutEmail: plan.withoutEmail,
    recent: plan.recent,
    secondsBetween: pace.secondsBetween,
    minutes: pace.minutes,
    running: status.running,
  };
};

/** Como anda o último "Avisar quem falta" do formulário (de quem quer que tenha começado). */
export const getFormLinkBulkStatus = async ({ userId, formId }: { userId: number; formId: string }) => {
  await assertFormViewAccess(userId, formId);

  return await runStatus(formId);
};

/** Põe na fila quem falta (com os filtros da tela). Um lote por vez em cada formulário (409). */
export const startFormLinkBulk = async ({
  userId,
  formId,
  filters = {},
  now = new Date(),
}: {
  userId: number;
  formId: string;
  filters?: RevalleFormFilters;
  now?: Date;
}): Promise<FormLinkBulkStatus> => {
  const { form, scope } = await assertFormViewAccess(userId, formId);

  assertFormOpen(form, now);

  const alreadyRunning = () =>
    fail(AppErrorCode.ALREADY_EXISTS, 'Já há um "Avisar quem falta" em andamento neste formulário.', 409);

  // Antes do plano: com um lote andando, quem está na fila conta como "avisado há pouco" e o plano viria vazio.
  if (await prisma.revalleFormLinkRun.findUnique({ where: { activeFormId: formId }, select: { id: true } })) {
    throw alreadyRunning();
  }

  const plan = await planFor({ form, scope, filters, now });

  if (plan.toSend.length === 0) {
    throw fail(
      AppErrorCode.INVALID_REQUEST,
      'Ninguém para avisar agora: quem falta está sem e-mail no Sólides ou já recebeu o link nas últimas 24 horas.',
      400,
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      const run = await tx.revalleFormLinkRun.create({
        data: {
          formId,
          activeFormId: formId,
          startedById: userId,
          total: plan.toSend.length,
          skippedNoEmail: plan.withoutEmail,
          skippedRecent: plan.recent,
        },
        select: { id: true },
      });

      await tx.revalleFormLinkNotice.createMany({
        data: plan.toSend.map((cpf) => ({ formId, cpf, status: 'QUEUED', runId: run.id, sentById: userId })),
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw alreadyRunning();
    }

    throw error;
  }

  return await runStatus(formId);
};

/**
 * A varredura de cada minuto (junto da fila da confirmação de conta, v.56). `alreadyUsed`: os e-mails em massa que a
 * fila da confirmação acabou de pôr para sair neste minuto (ainda não contados no SMTP). Quem respondeu, saiu do ar ou
 * ficou sem e-mail no meio do caminho sai sem e-mail e sem gastar o lote.
 */
export const sweepFormLinkQueue = async ({ now = new Date(), alreadyUsed = 0 } = {}) => {
  const result = { sent: 0, skipped: 0, failed: 0 };

  await prisma.revalleFormLinkNotice.updateMany({
    where: { status: 'SENDING', createdAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    data: { status: 'FAILED', reason: 'FAILED' },
  });

  const allowance = await getBulkEmailAllowance(now);
  const batchSize = capBatchByAllowance(
    allowance === null ? REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT : REVALLE_BULK_RESEND_PER_MINUTE_MAX,
    allowance === null ? null : allowance - alreadyUsed,
  );

  if (batchSize > 0) {
    const rows = await prisma.revalleFormLinkNotice.findMany({
      where: { status: 'QUEUED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: batchSize + 20,
      select: {
        id: true,
        cpf: true,
        form: { select: { id: true, code: true, title: true, closesAt: true, closedAt: true } },
      },
    });

    const emails = await getSolidesPersonalEmails(rows.map((row) => row.cpf));

    for (const row of rows) {
      if (result.sent >= batchSize) {
        break;
      }

      // Só quem mudar a linha manda (duas varreduras ao mesmo tempo não mandam duas vezes).
      const { count } = await prisma.revalleFormLinkNotice.updateMany({
        where: { id: row.id, status: 'QUEUED' },
        data: { status: 'SENDING' },
      });

      if (count === 0) {
        continue;
      }

      const skip = async (reason: string) => {
        result.skipped += 1;
        await prisma.revalleFormLinkNotice.update({ where: { id: row.id }, data: { status: 'SKIPPED', reason } });
      };

      const answered = await prisma.revalleFormResponse.count({ where: { formId: row.form.id, cpf: row.cpf } });

      if (answered > 0) {
        await skip('ANSWERED');
        continue;
      }

      const isOpen =
        row.form.closedAt === null && (row.form.closesAt === null || row.form.closesAt.getTime() > now.getTime());

      if (!isOpen) {
        await skip('CLOSED');
        continue;
      }

      const email = emails.get(row.cpf);

      if (!email) {
        await skip('NO_EMAIL');
        continue;
      }

      const outcome = await deliverLink({ form: row.form, cpf: row.cpf, email, now });

      if (outcome.ok) {
        result.sent += 1;
        await prisma.revalleFormLinkNotice.update({ where: { id: row.id }, data: { status: 'SENT', sentAt: now } });
      } else if (outcome.reason === 'FAILED') {
        result.failed += 1;
        await prisma.revalleFormLinkNotice.update({
          where: { id: row.id },
          data: { status: 'FAILED', reason: 'FAILED' },
        });
      } else {
        await skip(outcome.reason);
      }
    }
  }

  // Lote sem ninguém na fila terminou: libera o formulário para outro lote.
  const active = await prisma.revalleFormLinkRun.findMany({
    where: { activeFormId: { not: null } },
    select: { id: true, _count: { select: { notices: { where: { status: { in: ['QUEUED', 'SENDING'] } } } } } },
  });

  for (const run of active) {
    if (run._count.notices === 0) {
      await prisma.revalleFormLinkRun.update({ where: { id: run.id }, data: { activeFormId: null, finishedAt: now } });
    }
  }

  return result;
};
