import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { mailer } from '@documenso/email/mailer';
import { RevalleFormNoticeTemplate } from '@documenso/email/templates/revalle-form-notice';
import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';
import { createElement } from 'react';
import { z } from 'zod';

import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { formatRevalleDateTime } from '../../../revalle/date-format';
import {
  checkFormEmailCode,
  decideFormEmail,
  FORM_EMAIL_CODE_LENGTH,
  FORM_EMAIL_CODE_MAX_TRIES,
  FORM_EMAIL_CODE_RESEND_MS,
  FORM_EMAIL_CODE_TTL_MS,
  FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS,
  FORM_EMAIL_SENDS_PER_CPF_LIMITS,
  FORM_EMAIL_WRONG_CODE_LIMITS,
  type FormEmailChoice,
  formEmailResendWait,
  formEmailResendWaitForCpf,
  formSignedNoticeRecipients,
  maskFormEmail,
  normalizeFormEmailAddress,
  normalizeFormEmailCode,
} from '../../../revalle/forms/email-code';
import { FORM_LINK_PER_ADDRESS_LIMITS } from '../../../revalle/forms/link-notice';
import { isFormSignerSyntheticEmail } from '../../../revalle/forms/signer-email';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { env } from '../../../utils/env';
import { logger } from '../../../utils/logger';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { handleCodeEmailFailure } from '../email-health/code-request';
import { revalleErrorCode } from '../error-code';
import { formCpfAttemptKey, reserveFormRollingEvent, tooManyAttempts } from './attempts';

// REVALLE (v.60): o código de 6 dígitos no e-mail pessoal (regras em revalle/forms/email-code.ts). O e-mail do Sólides
// sai de RevalleHrPersonalEmail e só serve para isto. Cada e-mail pedido fica em RevalleFormEmailCheck (a lista do
// admin). O código guardado é um HMAC (com o id da linha), nunca o número. Nada de CPF, e-mail ou código no log.

// Por CPF (a chave é o HMAC do CPF, como a das recusas): 6 códigos por hora. Por IP é largo: a unidade inteira pode
// assinar do mesmo Wi-Fi.
const sendRateLimit = createRateLimit({ action: 'revalle.form-code-send', max: 6, globalMax: 300, window: '1h' });

// REVALLE (v.61): os limites de janela móvel (regras em revalle/forms/email-code.ts). Ações com o prefixo
// `revalle.form` (a limpeza da tabela já apaga o que passou de 24 h).
const WRONG_CODE_ACTION = 'revalle.form-code-wrong';
const CPF_SENDS_ACTION = 'revalle.form-code-send-day';
const ADDRESS_SENDS_ACTION = 'revalle.form-code-address';
// REVALLE (v.64): os links do "Quem falta" contam à parte (3 por dia no mesmo endereço, todos os formulários somados):
// um link nunca gasta o limite do código.
const LINK_ADDRESS_ACTION = 'revalle.form-link-address';

/** A chave do limite por endereço: HMAC do e-mail normalizado (a tabela não guarda o endereço). */
const formEmailAddressKey = (email: string) =>
  `form-email:${createHmac('sha256', secret())
    .update(`revalle-form-email|v1|${normalizeFormEmailAddress(email)}`)
    .digest('hex')
    .slice(0, 40)}`;

const tooManySends = () =>
  fail(AppErrorCode.TOO_MANY_REQUESTS, 'Muitos códigos pedidos. Tente de novo mais tarde.', 429);

const ZEmail = z.string().trim().toLowerCase().email().max(254);

const secret = () => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('NEXT_PRIVATE_ENCRYPTION_KEY is required for form codes');
  }

  return DOCUMENSO_ENCRYPTION_KEY;
};

const hashCode = (checkId: string, code: string) =>
  createHmac('sha256', secret()).update(`revalle-form-code|v1|${checkId}|${code}`).digest('hex');

const codeMatches = (stored: string, checkId: string, code: string) => {
  const expected = Buffer.from(hashCode(checkId, code));
  const received = Buffer.from(stored);

  return expected.length === received.length && timingSafeEqual(expected, received);
};

const fail = (code: AppErrorCode, message: string, statusCode: number) =>
  new AppError(code, { message, userMessage: message, statusCode });

/** O e-mail do Sólides do CPF (cópia da sincronização), ou null. */
export const getSolidesPersonalEmail = async (cpf: string): Promise<string | null> => {
  const row = await prisma.revalleHrPersonalEmail.findUnique({ where: { cpf }, select: { email: true } });
  const parsed = ZEmail.safeParse(row?.email ?? '');

  return parsed.success ? parsed.data : null;
};

/** v.63: os e-mails do Sólides de vários CPFs (numa consulta), só os válidos. */
export const getSolidesPersonalEmails = async (cpfs: string[]): Promise<Map<string, string>> => {
  if (cpfs.length === 0) {
    return new Map();
  }

  const rows = await prisma.revalleHrPersonalEmail.findMany({
    where: { cpf: { in: [...new Set(cpfs)] } },
    select: { cpf: true, email: true },
  });

  return new Map(
    rows.flatMap((row) => {
      const parsed = ZEmail.safeParse(row.email ?? '');

      return parsed.success ? [[row.cpf, parsed.data] as const] : [];
    }),
  );
};

/**
 * v.63/v.64: reserva um link ao endereço (3 por dia no mesmo e-mail, somando os formulários; separado do limite dos
 * códigos da v.61) e devolve a função que o desfaz (quando o e-mail não saiu).
 */
export const reserveFormLinkAddressSend = async (
  email: string,
  limited: () => Error,
  now = new Date(),
): Promise<() => Promise<void>> =>
  await reserveFormRollingEvent({
    key: formEmailAddressKey(email),
    action: LINK_ADDRESS_ACTION,
    limits: FORM_LINK_PER_ADDRESS_LIMITS,
    limited,
    now,
  });

export const sendFormMail = async ({
  to,
  subject,
  heading,
  paragraphs,
  code,
  link,
}: {
  to: string;
  subject: string;
  heading: string;
  paragraphs: string[];
  code?: string;
  /** v.63: o botão com o link do formulário. */
  link?: { href: string; label: string };
}) => {
  const template = createElement(RevalleFormNoticeTemplate, {
    assetBaseUrl: NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000',
    heading,
    paragraphs,
    code: code ?? null,
    link: link ?? null,
  });

  const [html, text] = await Promise.all([
    renderEmailWithI18N(template, { lang: 'pt-BR' }),
    renderEmailWithI18N(template, { lang: 'pt-BR', plainText: true }),
  ]);

  await mailer.sendMail({
    to: { address: to, name: '' },
    from: {
      name: env('NEXT_PRIVATE_SMTP_FROM_NAME') || 'RevSign',
      address: env('NEXT_PRIVATE_SMTP_FROM_ADDRESS') || 'noreply@documenso.com',
    },
    subject,
    html,
    text,
  });
};

/** O último e-mail pedido para este formulário e CPF (o que o código digitado confere). */
const latestCheck = async (formId: string, cpf: string) =>
  await prisma.revalleFormEmailCheck.findFirst({
    where: { formId, cpf, lastSentAt: { not: null } },
    orderBy: { lastSentAt: 'desc' },
  });

/** Os envios do CPF no último minuto, em qualquer formulário (a espera de 60 s é por pessoa, não por termo). */
const recentCpfSends = async (cpf: string, now: Date) =>
  await prisma.revalleFormEmailCheck.findMany({
    where: { cpf, lastSentAt: { gt: new Date(now.getTime() - FORM_EMAIL_CODE_RESEND_MS) } },
    select: { lastSentAt: true },
  });

/**
 * A linha do e-mail pedido. Dois pedidos ao mesmo tempo para a linha nova podem criar os dois: o segundo leva P2002 e,
 * em vez do erro 500, tenta uma vez de novo (agora a linha existe e vira atualização).
 */
const upsertCheck = async (
  key: { formId: string; cpf: string; email: string },
  fields: { formTitle: string; name: string; source: 'SOLIDES' | 'INFORMED'; solidesEmail: string | null },
) => {
  const run = async () =>
    await prisma.revalleFormEmailCheck.upsert({
      where: { formId_cpf_email: key },
      create: { ...key, ...fields },
      update: fields,
      select: { id: true },
    });

  try {
    return await run();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return await run();
    }

    throw error;
  }
};

export type FormEmailCodeSent = { sentTo: string; resendInSeconds: number };

/** Manda (ou reenvia) o código para o e-mail escolhido. Um pedido a cada 60 s por CPF (em qualquer formulário). */
export const sendFormEmailCode = async ({
  form,
  cpf,
  personName,
  choice,
  requestMetadata,
  now = new Date(),
}: {
  form: { id: string; title: string };
  cpf: string;
  personName: string;
  choice: FormEmailChoice;
  requestMetadata: RequestMetadata;
  now?: Date;
}): Promise<FormEmailCodeSent> => {
  const solidesEmail = await getSolidesPersonalEmail(cpf);

  let typed: FormEmailChoice = choice;

  if (choice.target === 'OTHER') {
    const parsed = ZEmail.safeParse(choice.email);

    if (!parsed.success || isFormSignerSyntheticEmail(parsed.data)) {
      throw fail(AppErrorCode.INVALID_BODY, 'Confira o e-mail digitado.', 400);
    }

    typed = { target: 'OTHER', email: parsed.data };
  }

  const decision = decideFormEmail(solidesEmail, typed);

  if (!decision.ok) {
    throw fail(AppErrorCode.INVALID_BODY, 'Informe o seu e-mail pessoal para receber o código.', 400);
  }

  const wait = formEmailResendWaitForCpf(
    (await recentCpfSends(cpf, now)).map((row) => row.lastSentAt),
    now,
  );

  if (wait > 0) {
    throw fail(AppErrorCode.TOO_MANY_REQUESTS, `Espere ${wait} segundos para pedir outro código.`, 429);
  }

  const limit = await sendRateLimit.check({
    ip: requestMetadata.ipAddress ?? 'unknown',
    identifier: formCpfAttemptKey(cpf),
  });

  if (limit.isLimited) {
    throw fail(AppErrorCode.TOO_MANY_REQUESTS, 'Muitos códigos pedidos. Tente de novo mais tarde.', 429);
  }

  // v.61: 15 códigos por CPF em 24 h e 5 por hora / 10 por dia no mesmo endereço (o "não é meu" aceita qualquer um).
  const releaseCpfSend = await reserveFormRollingEvent({
    key: formCpfAttemptKey(cpf),
    action: CPF_SENDS_ACTION,
    limits: FORM_EMAIL_SENDS_PER_CPF_LIMITS,
    limited: tooManySends,
    now,
  });

  let releaseAddressSend: () => Promise<void>;

  try {
    releaseAddressSend = await reserveFormRollingEvent({
      key: formEmailAddressKey(decision.email),
      action: ADDRESS_SENDS_ACTION,
      limits: FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS,
      limited: tooManySends,
      now,
    });
  } catch (error) {
    // Recusado pelo endereço, nada saiu: o envio não conta para o CPF.
    await releaseCpfSend();

    throw error;
  }

  const releaseSends = async () => {
    await Promise.all([releaseCpfSend(), releaseAddressSend()]);
  };

  const check = await upsertCheck(
    { formId: form.id, cpf, email: decision.email },
    { formTitle: form.title, name: personName, source: decision.source, solidesEmail },
  ).catch(async (error: unknown) => {
    await releaseSends();

    throw error;
  });

  const code = String(randomInt(0, 10 ** FORM_EMAIL_CODE_LENGTH)).padStart(FORM_EMAIL_CODE_LENGTH, '0');

  await prisma.revalleFormEmailCheck.update({
    where: { id: check.id },
    data: {
      codeHash: hashCode(check.id, code),
      expiresAt: new Date(now.getTime() + FORM_EMAIL_CODE_TTL_MS),
      attempts: 0,
      sentCount: { increment: 1 },
      lastSentAt: now,
    },
  });

  try {
    await sendFormMail({
      to: decision.email,
      subject: 'Seu código do RevSign',
      heading: `Código para "${form.title}"`,
      code,
      paragraphs: [
        'Digite este código na página do RevSign para confirmar que é você. Ele vale por 10 minutos.',
        'Se você não pediu este código, ignore este e-mail.',
      ],
    });
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: código não enviado', code: revalleErrorCode(error) });

    // Sem e-mail, o código não vale e a pessoa pode pedir de novo na hora (o envio não conta nos limites).
    await prisma.revalleFormEmailCheck.update({
      where: { id: check.id },
      data: { codeHash: null, expiresAt: null, lastSentAt: null },
    });
    await releaseSends();

    // v.71: com o e-mail fora do ar, o texto diz isso e o limite por hora também não conta (até um teto).
    const emailDown = await handleCodeEmailFailure(error, {
      limiter: sendRateLimit,
      ip: requestMetadata.ipAddress ?? 'unknown',
      identifier: formCpfAttemptKey(cpf),
      reset: limit.reset,
    });

    if (emailDown) {
      throw emailDown;
    }

    throw fail(AppErrorCode.NOT_SETUP, 'Não foi possível enviar o código agora. Tente de novo em instantes.', 503);
  }

  return { sentTo: maskFormEmail(decision.email) ?? '', resendInSeconds: formEmailResendWait(now, now) };
};

/**
 * Confere o código do último e-mail pedido. Certo: marca o e-mail como conferido, avisa o do Sólides quando a pessoa
 * informou outro e devolve o id da linha (vai no passe de responder).
 */
export const confirmFormEmailCode = async ({
  form,
  cpf,
  code: input,
  now = new Date(),
}: {
  form: { id: string; title: string };
  cpf: string;
  code: string;
  now?: Date;
}): Promise<string> => {
  const code = normalizeFormEmailCode(input);

  if (!code) {
    throw fail(AppErrorCode.INVALID_BODY, `O código tem ${FORM_EMAIL_CODE_LENGTH} números.`, 400);
  }

  const check = await latestCheck(form.id, cpf);

  const state = { expiresAt: check?.expiresAt ?? null, attempts: check?.attempts ?? 0, hasCode: !!check?.codeHash };
  const before = checkFormEmailCode(state, () => true, now);

  if (!check?.codeHash || before !== 'OK') {
    throw fail(
      AppErrorCode.INVALID_REQUEST,
      before === 'TOO_MANY' ? 'Muitas tentativas com este código. Peça um novo.' : 'O código venceu. Peça um novo.',
      400,
    );
  }

  // A tentativa conta antes de comparar, e só se ninguém contou outra no meio (pedidos em paralelo).
  const { count } = await prisma.revalleFormEmailCheck.updateMany({
    where: { id: check.id, attempts: check.attempts, codeHash: check.codeHash },
    data: { attempts: { increment: 1 } },
  });

  if (count !== 1) {
    throw fail(AppErrorCode.INVALID_REQUEST, 'Não foi possível conferir o código. Tente de novo.', 400);
  }

  const codeHash = check.codeHash;

  // v.61: cada envio zera as 5 tentativas do código; o teto de 10 erros por CPF em 24 h vale para todos os envios e
  // formulários. A tentativa é reservada antes de comparar e desfeita se o código estiver certo (só erro conta).
  const releaseWrong = await reserveFormRollingEvent({
    key: formCpfAttemptKey(cpf),
    action: WRONG_CODE_ACTION,
    limits: FORM_EMAIL_WRONG_CODE_LIMITS,
    limited: tooManyAttempts,
    now,
  });

  if (checkFormEmailCode(state, () => codeMatches(codeHash, check.id, code), now) !== 'OK') {
    const left = FORM_EMAIL_CODE_MAX_TRIES - check.attempts - 1;

    throw fail(
      AppErrorCode.INVALID_REQUEST,
      left > 0
        ? `Código errado. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`}.`
        : 'Código errado. Peça um novo.',
      400,
    );
  }

  await releaseWrong();

  const first = await prisma.revalleFormEmailCheck.updateMany({
    where: { id: check.id, confirmedAt: null },
    data: { confirmedAt: now, codeHash: null, expiresAt: null },
  });

  if (first.count === 0) {
    await prisma.revalleFormEmailCheck.update({
      where: { id: check.id },
      data: { codeHash: null, expiresAt: null },
    });
  }

  // O aviso ao e-mail do Sólides sai uma vez por e-mail informado (na primeira confirmação).
  if (first.count === 1 && check.source === 'INFORMED' && check.solidesEmail) {
    await sendFormMail({
      to: check.solidesEmail,
      subject: 'Informaram um novo e-mail no seu CPF',
      heading: 'Informaram um novo e-mail no seu CPF',
      paragraphs: [
        `Em ${formatRevalleDateTime(now)}, na página "${form.title}" do RevSign, alguém confirmou seus dados (CPF e data de nascimento) e informou outro e-mail: ${maskFormEmail(check.email)}.`,
        'Se foi você, não precisa fazer nada. Se não foi você, avise o DP da Revalle o quanto antes.',
      ],
    }).catch((error) => {
      logger.error({
        msg: '[RevSign] Formulários: aviso ao e-mail do Sólides não enviado',
        code: revalleErrorCode(error),
      });
    });
  }

  return check.id;
};

/** A linha conferida que o passe de responder carrega (do mesmo formulário e CPF, já confirmada), ou null. */
export const findConfirmedFormEmail = async ({
  formId,
  cpf,
  checkId,
}: {
  formId: string;
  cpf: string;
  checkId: string;
}) =>
  await prisma.revalleFormEmailCheck.findFirst({
    where: { id: checkId, formId, cpf, confirmedAt: { not: null } },
    select: { id: true, email: true, source: true, solidesEmail: true },
  });

const NOTICE_VERB: Record<string, string> = {
  TERM_SIGN: 'assinou o termo',
  TERM_ACCEPT: 'aceitou o termo',
  FORM: 'respondeu o formulário',
};

/**
 * "Você assinou o termo X em …. Não foi você? Avise o DP" (v.63: o DP, não o RH): ao e-mail que recebeu o código e ao do
 * Sólides, quando é outro. Uma vez por resposta (`signedNoticeAt`). Nunca lança.
 */
export const notifyFormResponse = async (responseId: string, now = new Date()) => {
  try {
    const response = await prisma.revalleFormResponse.findUnique({
      where: { id: responseId },
      select: {
        cpf: true,
        protocol: true,
        codeEmail: true,
        emailCheckId: true,
        signedNoticeAt: true,
        form: { select: { kind: true, title: true } },
      },
    });

    if (!response?.codeEmail || response.signedNoticeAt) {
      return;
    }

    const { count } = await prisma.revalleFormResponse.updateMany({
      where: { id: responseId, signedNoticeAt: null },
      data: { signedNoticeAt: now },
    });

    if (count !== 1) {
      return;
    }

    const solidesEmail = await getSolidesPersonalEmail(response.cpf);
    const verb = NOTICE_VERB[response.form.kind] ?? NOTICE_VERB.FORM;

    for (const to of formSignedNoticeRecipients(response.codeEmail, solidesEmail)) {
      await sendFormMail({
        to,
        subject: `Você ${verb} "${response.form.title}"`,
        heading: `Você ${verb} "${response.form.title}"`,
        paragraphs: [
          `Em ${formatRevalleDateTime(now)}, pelo RevSign. Protocolo ${response.protocol}.`,
          'Não foi você? Avise o DP da Revalle o quanto antes.',
        ],
      });
    }
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: aviso da resposta não enviado', code: revalleErrorCode(error) });
  }
};

/** Termo com assinatura selado (seal-document): concluído, sai o aviso. Nunca lança. */
export const onFormTermSealed = async ({ envelopeId, isRejected }: { envelopeId: string; isRejected: boolean }) => {
  if (isRejected) {
    return;
  }

  try {
    const response = await prisma.revalleFormResponse.findUnique({ where: { envelopeId }, select: { id: true } });

    if (response) {
      await notifyFormResponse(response.id);
    }
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: aviso do termo assinado falhou', code: revalleErrorCode(error) });
  }
};
