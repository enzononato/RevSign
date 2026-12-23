import { createHash } from 'node:crypto';
import { prisma } from '@documenso/prisma';
import { Prisma, RecipientRole, SigningStatus } from '@prisma/client';
import { z } from 'zod';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { parseBirthDateInput } from '../../../revalle/birth-date';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { isValidCpf, normalizeCpf } from '../../../revalle/cpf';
import { buildFormSnapshot, formIsOpen, isInAudience, validateAnswers } from '../../../revalle/forms/rules';
import {
  REVALLE_FORM_IDENTITY_ERROR,
  type RevalleFormKind,
  type RevalleFormQuestion,
} from '../../../revalle/forms/types';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { logger } from '../../../utils/logger';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { assertRateLimit } from '../../rate-limit/rate-limit-middleware';
import { colaboradorBirthDateMatches } from '../colaboradores/birth-date-key';
import { type Colaborador, getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { makeFormProtocol } from './codes';
import { readFormAudience, readFormKind, readFormQuestions } from './forms';
import { type FormHrLabels, formHrLabels, loadFormUnitLinks } from './hr-labels';
import { createFormTermEnvelope } from './sign';
import { createFormPass, readFormPass } from './token';

// REVALLE (v.57): a página pública `/f/<código>` (sem login). Conferência de CPF + data de nascimento na base do RH, com
// mensagem única para qualquer recusa; o envio só com o passe da conferência; uma resposta por CPF.

// Uma unidade inteira pode sair por um IP só: o limite por IP é largo; o por CPF segura quem tenta adivinhar a data.
const ipRateLimit = createRateLimit({ action: 'revalle.form-ip', max: 600, window: '15m' });
const cpfRateLimit = createRateLimit({ action: 'revalle.form-cpf', max: 10, window: '24h' });

const ip = (requestMetadata: RequestMetadata) => requestMetadata.ipAddress ?? 'unknown';

/** O limite por CPF guarda só um hash (a tabela de limites não leva CPF). */
const cpfKey = (cpf: string) =>
  `form-cpf:${createHash('sha256').update(`revalle-form|${cpf}`).digest('hex').slice(0, 32)}`;

export const assertFormIpRateLimit = async (requestMetadata: RequestMetadata) => {
  assertRateLimit(await ipRateLimit.check({ ip: ip(requestMetadata) }));
};

const notFound = () =>
  new AppError(AppErrorCode.NOT_FOUND, {
    message: 'Formulário não encontrado.',
    userMessage: 'Formulário não encontrado. Confira o link.',
    statusCode: 404,
  });

const identityError = () =>
  new AppError(AppErrorCode.UNAUTHORIZED, {
    message: REVALLE_FORM_IDENTITY_ERROR,
    userMessage: REVALLE_FORM_IDENTITY_ERROR,
    statusCode: 400,
  });

const closedError = () =>
  new AppError(AppErrorCode.INVALID_REQUEST, {
    message: 'Este formulário está encerrado.',
    userMessage: 'Este formulário está encerrado e não aceita mais respostas.',
    statusCode: 400,
  });

const baseDown = () =>
  new AppError(AppErrorCode.NOT_SETUP, {
    message: 'Base do RH indisponível.',
    userMessage: 'Não foi possível consultar a base do RH agora. Tente de novo em instantes.',
    statusCode: 503,
  });

const loadByCode = async (code: string) => {
  const normalized = code.trim().toLowerCase();

  if (!/^[a-z0-9]{4,32}$/.test(normalized)) {
    throw notFound();
  }

  const form = await prisma.revalleForm.findUnique({ where: { code: normalized } });

  if (!form) {
    throw notFound();
  }

  return form;
};

export type RevallePublicForm = {
  code: string;
  kind: RevalleFormKind;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
  isOpen: boolean;
  closesAt: Date | null;
};

/** O que a página pública mostra antes da conferência (nada de quem respondeu). */
export const getPublicForm = async (code: string): Promise<RevallePublicForm> => {
  const form = await loadByCode(code);

  return {
    code: form.code,
    kind: readFormKind(form.kind),
    title: form.title,
    intro: form.intro,
    termText: form.termText,
    questions: readFormQuestions(form.questions),
    isOpen: formIsOpen(form),
    closesAt: form.closesAt,
  };
};

const findPerson = async (cpf: string): Promise<Colaborador | null> => {
  const repository = getColaboradoresRepository();

  if (!repository) {
    throw baseDown();
  }

  try {
    return await repository.findByCpf(cpf);
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: base do RH indisponível', code: revalleErrorCode(error) });

    throw baseDown();
  }
};

export type RevalleFormPersonView = {
  name: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
  /** Só o e-mail da empresa que está no RH (sugestão para o termo com assinatura). */
  email: string | null;
};

const personView = (person: Colaborador, labels: FormHrLabels): RevalleFormPersonView => ({
  name: person.nome,
  position: person.cargo,
  sector: labels.sector,
  unit: labels.unit,
  email: person.email,
});

/** Unidade e setor com os nomes dos formulários (os mesmos da escolha do público). */
const labelsOf = async (person: Colaborador): Promise<FormHrLabels> => formHrLabels(person, await loadFormUnitLinks());

/** A resposta já gravada: protocolo, data e, no termo com assinatura ainda não assinado, o endereço para continuar. */
const existingResponse = async (formId: string, cpf: string) => {
  const response = await prisma.revalleFormResponse.findUnique({
    where: { formId_cpf: { formId, cpf } },
    select: { protocol: true, createdAt: true, recipientId: true },
  });

  if (!response) {
    return null;
  }

  let signUrl: string | null = null;
  let signed = false;

  if (response.recipientId !== null) {
    const recipient = await prisma.recipient.findUnique({
      where: { id: response.recipientId },
      select: { token: true, signingStatus: true, role: true, envelope: { select: { status: true, deletedAt: true } } },
    });

    signed = recipient?.signingStatus === SigningStatus.SIGNED;

    if (
      recipient &&
      recipient.role === RecipientRole.SIGNER &&
      recipient.signingStatus === SigningStatus.NOT_SIGNED &&
      recipient.envelope.status === 'PENDING' &&
      !recipient.envelope.deletedAt
    ) {
      signUrl = `/sign/${recipient.token}`;
    }
  }

  return { protocol: response.protocol, respondedAt: response.createdAt, signUrl, signed };
};

export type RevalleFormVerifyResult =
  | { status: 'OK'; pass: string; person: RevalleFormPersonView }
  | {
      status: 'ALREADY';
      person: RevalleFormPersonView;
      protocol: string;
      respondedAt: Date;
      signUrl: string | null;
      signed: boolean;
    };

/**
 * Confere CPF e data de nascimento: pessoa ativa no RH, data certa e no público do formulário. Qualquer recusa tem a
 * mesma mensagem. Já respondeu: devolve o protocolo (e, no termo com assinatura pendente, o endereço para terminar).
 */
export const verifyFormIdentity = async ({
  code,
  cpf: cpfInput,
  birthDate,
  requestMetadata,
}: {
  code: string;
  cpf: string;
  birthDate: string;
  requestMetadata: RequestMetadata;
}): Promise<RevalleFormVerifyResult> => {
  const form = await loadByCode(code);
  const cpf = normalizeCpf(cpfInput);
  const isoDate = parseBirthDateInput(birthDate);

  if (!isValidCpf(cpf) || !isoDate) {
    throw identityError();
  }

  assertRateLimit(await cpfRateLimit.check({ ip: ip(requestMetadata), identifier: cpfKey(cpf) }));

  const person = await findPerson(cpf);
  const labels = person ? await labelsOf(person) : null;

  if (
    !person ||
    !labels ||
    isInactiveSituacao(person.situacao) ||
    !colaboradorBirthDateMatches(person, isoDate) ||
    !isInAudience(readFormAudience(form.audience), { cpf, ...labels })
  ) {
    throw identityError();
  }

  const existing = await existingResponse(form.id, cpf);

  if (existing) {
    return { status: 'ALREADY', person: personView(person, labels), ...existing };
  }

  if (!formIsOpen(form)) {
    throw closedError();
  }

  return { status: 'OK', pass: createFormPass({ formId: form.id, cpf }), person: personView(person, labels) };
};

const ZEmail = z.string().trim().toLowerCase().email().max(254);

const isUniqueViolation = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Os campos da restrição única que falhou (`meta.target` do Prisma). */
const uniqueTarget = (error: Prisma.PrismaClientKnownRequestError): string => {
  const target = error.meta?.target;

  return Array.isArray(target) ? target.join(',') : String(target ?? '');
};

const alreadyAnswered = () =>
  new AppError(AppErrorCode.ALREADY_EXISTS, {
    message: 'Este CPF já respondeu.',
    userMessage: 'Você já respondeu este formulário.',
    statusCode: 409,
  });

const invalidAnswers = (errors: Array<{ questionId: string; message: string }>) =>
  new AppError(AppErrorCode.INVALID_BODY, {
    message: 'Respostas inválidas.',
    // O front confere as mesmas regras antes de enviar (validateAnswers): aqui só chega o que passou por fora dele.
    userMessage: errors.length === 1 ? errors[0].message : 'Confira as respostas e tente de novo.',
    statusCode: 400,
  });

export type RevalleFormSubmitResult = { protocol: string; signUrl: string | null };

/** Grava a resposta (uma por CPF). No termo com assinatura, cria o documento e devolve o endereço de assinar. */
export const submitForm = async ({
  code,
  pass,
  answers,
  accepted,
  email,
  requestMetadata,
}: {
  code: string;
  pass: string;
  answers?: Record<string, unknown> | null;
  accepted?: boolean;
  email?: string | null;
  requestMetadata: RequestMetadata;
}): Promise<RevalleFormSubmitResult> => {
  const form = await loadByCode(code);
  const cpf = readFormPass({ pass, formId: form.id });

  if (!cpf) {
    throw new AppError(AppErrorCode.UNAUTHORIZED, {
      message: 'Passe inválido ou vencido.',
      userMessage: 'Sua conferência venceu. Informe o CPF e a data de nascimento de novo.',
      statusCode: 401,
    });
  }

  if (!formIsOpen(form)) {
    throw closedError();
  }

  const kind = readFormKind(form.kind);
  const questions = kind === 'TERM_SIGN' ? [] : readFormQuestions(form.questions);
  const checked = validateAnswers(questions, answers);

  if (!checked.ok) {
    throw invalidAnswers(checked.errors);
  }

  if (kind !== 'FORM' && accepted !== true) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Aceite obrigatório.',
      userMessage: 'Marque "Li e concordo" para continuar.',
      statusCode: 400,
    });
  }

  let signEmail: string | null = null;

  if (kind === 'TERM_SIGN') {
    const parsed = ZEmail.safeParse(email ?? '');

    if (!parsed.success) {
      throw new AppError(AppErrorCode.INVALID_BODY, {
        message: 'E-mail inválido.',
        userMessage: 'Informe um e-mail válido: o código para assinar e a cópia assinada vão para ele.',
        statusCode: 400,
      });
    }

    signEmail = parsed.data;
  }

  // Os dados do RH na hora do envio (o passe garante que a conferência foi feita há menos de 2 horas).
  const person = await findPerson(cpf);

  // O público pode ter mudado depois da conferência (o criador editou): confere de novo.
  const labels = person ? await labelsOf(person) : null;

  if (
    !person ||
    !labels ||
    isInactiveSituacao(person.situacao) ||
    !isInAudience(readFormAudience(form.audience), { cpf, ...labels })
  ) {
    throw identityError();
  }

  const snapshot = buildFormSnapshot({
    kind,
    title: form.title,
    intro: form.intro,
    termText: form.termText,
    questions,
  });

  let response: { id: string; protocol: string } | null = null;

  // O protocolo é sorteado: numa colisão (rara), sorteia de novo; a colisão de CPF é "já respondeu".
  for (let attempt = 0; attempt < 3 && !response; attempt += 1) {
    try {
      response = await prisma.revalleFormResponse.create({
        data: {
          formId: form.id,
          cpf,
          protocol: makeFormProtocol(),
          name: person.nome,
          position: person.cargo,
          sector: labels.sector,
          unit: labels.unit,
          answers: questions.length > 0 ? (checked.answers as Prisma.InputJsonValue) : Prisma.JsonNull,
          snapshot,
          snapshotSha256: createHash('sha256').update(snapshot, 'utf8').digest('hex'),
          email: signEmail,
          ipAddress: requestMetadata.ipAddress ?? null,
          userAgent: requestMetadata.userAgent?.slice(0, 500) ?? null,
        },
        select: { id: true, protocol: true },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }

      if (!uniqueTarget(error).includes('protocol')) {
        throw alreadyAnswered();
      }
    }
  }

  if (!response) {
    throw new AppError(AppErrorCode.UNKNOWN_ERROR, { message: 'Protocolo não gerado.', statusCode: 500 });
  }

  if (kind !== 'TERM_SIGN' || !signEmail) {
    return { protocol: response.protocol, signUrl: null };
  }

  try {
    const { signUrl } = await createFormTermEnvelope({
      form: {
        id: form.id,
        code: form.code,
        title: form.title,
        termText: form.termText ?? '',
        createdById: form.createdById,
      },
      responseId: response.id,
      protocol: response.protocol,
      signer: { name: person.nome, cpf, position: person.cargo, sector: labels.sector, unit: labels.unit },
      email: signEmail,
      requestMetadata,
    });

    return { protocol: response.protocol, signUrl };
  } catch (error) {
    // Sem documento, a resposta não fica presa: a pessoa pode tentar de novo.
    logger.error({ msg: '[RevSign] Formulários: termo com assinatura não criado', code: revalleErrorCode(error) });

    await prisma.revalleFormResponse.deleteMany({ where: { id: response.id } });

    throw new AppError(AppErrorCode.UNKNOWN_ERROR, {
      message: 'Termo não criado.',
      userMessage: 'Não foi possível preparar o documento para assinar. Tente de novo em instantes.',
      statusCode: 500,
    });
  }
};
