import { createHash } from 'node:crypto';
import { prisma } from '@documenso/prisma';
import { DocumentStatus, Prisma, RecipientRole, SigningStatus } from '@prisma/client';
import { z } from 'zod';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { parseBirthDateInput } from '../../../revalle/birth-date';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { isValidCpf, normalizeCpf } from '../../../revalle/cpf';
import { isEmailDomainAllowed } from '../../../revalle/email-domain';
import { type FormEmailChoice, type FormEmailSource, maskFormEmail } from '../../../revalle/forms/email-code';
import { buildFormSnapshot, formIsOpen, isInAudience, validateAnswers } from '../../../revalle/forms/rules';
import {
  REVALLE_FORM_IDENTITY_ERROR,
  type RevalleFormKind,
  type RevalleFormQuestion,
} from '../../../revalle/forms/types';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { logger } from '../../../utils/logger';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { assertRateLimit } from '../../rate-limit/rate-limit-middleware';
import { colaboradorBirthDateMatches } from '../colaboradores/birth-date-key';
import { type Colaborador, getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { reserveFormCpfAttempt } from './attempts';
import { makeFormProtocol } from './codes';
import {
  confirmFormEmailCode,
  type FormEmailCodeSent,
  findConfirmedFormEmail,
  getSolidesPersonalEmail,
  notifyFormResponse,
  sendFormEmailCode,
} from './email-code';
import { readFormAudience, readFormKind, readFormQuestions } from './forms';
import { type FormHrLabels, formHrLabels, loadFormUnitLinks } from './hr-labels';
import { createFormTermEnvelope } from './sign';
import {
  createFormDownloadPass,
  createFormIdentityPass,
  createFormPass,
  readFormAnswerPass,
  readFormDownloadPass,
  readFormIdentityPass,
} from './token';

// REVALLE (v.57): a página pública `/f/<código>` (sem login). Conferência de CPF + data de nascimento na base do RH, com
// mensagem única para qualquer recusa; o envio só com o passe da conferência; uma resposta por CPF.

// Uma unidade inteira pode sair por um IP só: o limite por IP é largo; o por CPF (v.58: só as recusas, em 24 horas
// móveis, ./attempts) segura quem tenta adivinhar a data.
const ipRateLimit = createRateLimit({ action: 'revalle.form-ip', max: 600, window: '15m' });

const ip = (requestMetadata: RequestMetadata) => requestMetadata.ipAddress ?? 'unknown';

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
  /** SHA-256 do texto mostrado (v.58): o envio o devolve e é recusado se o formulário mudou no meio. */
  version: string;
  /** v.60: depois do CPF e da data, o código no e-mail pessoal. */
  emailCode: boolean;
};

type StoredForm = Awaited<ReturnType<typeof loadByCode>>;

/** O registro do que a pessoa viu (título, introdução, termo e perguntas) e o SHA-256 dele. */
const formSnapshotOf = (form: StoredForm) => {
  const kind = readFormKind(form.kind);
  const questions = kind === 'TERM_SIGN' ? [] : readFormQuestions(form.questions);
  const snapshot = buildFormSnapshot({
    kind,
    title: form.title,
    intro: form.intro,
    termText: form.termText,
    questions,
  });

  return { kind, questions, snapshot, sha256: createHash('sha256').update(snapshot, 'utf8').digest('hex') };
};

/** O que a página pública mostra antes da conferência (nada de quem respondeu). */
export const getPublicForm = async (code: string): Promise<RevallePublicForm> => {
  const form = await loadByCode(code);
  const { kind, questions, sha256 } = formSnapshotOf(form);

  return {
    code: form.code,
    kind,
    title: form.title,
    intro: form.intro,
    termText: form.termText,
    questions,
    isOpen: formIsOpen(form),
    closesAt: form.closesAt,
    version: sha256,
    emailCode: form.emailCode,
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
};

const personView = (person: Colaborador, labels: FormHrLabels): RevalleFormPersonView => ({
  name: person.nome,
  position: person.cargo,
  sector: labels.sector,
  unit: labels.unit,
});

/** O e-mail da empresa que está no RH (domínio da empresa), ou null: o destinatário do termo com assinatura. */
const companyEmailOf = (person: Colaborador): string | null => {
  const parsed = ZEmail.safeParse(person.email ?? '');

  return parsed.success && isEmailDomainAllowed(parsed.data, getAllowedSignupDomains()) ? parsed.data : null;
};

/** Termo com assinatura que ficou sem documento (criação interrompida) há mais que isto: a resposta é refeita. */
const STALE_UNLINKED_MS = 10 * 60 * 1000;

/** A resposta gravada e, no termo com assinatura, o destinatário e o documento dela. */
const loadExistingResponse = async (formId: string, cpf: string) => {
  const response = await prisma.revalleFormResponse.findUnique({
    where: { formId_cpf: { formId, cpf } },
    select: { id: true, protocol: true, createdAt: true, recipientId: true },
  });

  const recipient =
    response?.recipientId != null
      ? await prisma.recipient.findUnique({
          where: { id: response.recipientId },
          select: {
            token: true,
            signingStatus: true,
            role: true,
            envelope: { select: { status: true, deletedAt: true } },
          },
        })
      : null;

  return response ? { response, recipient } : null;
};

type ExistingResponse = NonNullable<Awaited<ReturnType<typeof loadExistingResponse>>>;

/**
 * A resposta de termo com assinatura cujo documento foi recusado, apagado ou nunca chegou a existir não prende a pessoa
 * (v.58): ela responde de novo. Qualquer outra resposta continua valendo (uma por CPF).
 */
const isStaleTermResponse = (kind: RevalleFormKind, { response, recipient }: ExistingResponse, now = Date.now()) => {
  if (kind !== 'TERM_SIGN') {
    return false;
  }

  if (response.recipientId === null) {
    return now - response.createdAt.getTime() > STALE_UNLINKED_MS;
  }

  return (
    !recipient ||
    recipient.envelope.deletedAt !== null ||
    recipient.signingStatus === SigningStatus.REJECTED ||
    (recipient.envelope.status !== DocumentStatus.PENDING && recipient.envelope.status !== DocumentStatus.COMPLETED)
  );
};

const signedDownloadUrl = (form: { id: string; code: string }, responseId: string) =>
  `/f/${form.code}/assinado?t=${encodeURIComponent(createFormDownloadPass({ formId: form.id, responseId }))}`;

/** Protocolo, data e, no termo com assinatura, o endereço para continuar (pendente) ou para baixar (assinado). */
const existingView = (form: { id: string; code: string }, { response, recipient }: ExistingResponse) => {
  const signed = recipient?.signingStatus === SigningStatus.SIGNED;
  const pending =
    !!recipient &&
    recipient.role === RecipientRole.SIGNER &&
    recipient.signingStatus === SigningStatus.NOT_SIGNED &&
    recipient.envelope.status === DocumentStatus.PENDING &&
    !recipient.envelope.deletedAt;

  return {
    protocol: response.protocol,
    respondedAt: response.createdAt,
    signUrl: pending ? `/sign/${recipient.token}` : null,
    signed,
    downloadUrl: signed ? signedDownloadUrl(form, response.id) : null,
  };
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
      downloadUrl: string | null;
    }
  /** v.60: falta o código no e-mail. `pass` só serve para pedir e conferir o código. */
  | { status: 'EMAIL'; pass: string; person: RevalleFormPersonView; maskedEmail: string | null };

type IdentityOutcome = Exclude<RevalleFormVerifyResult, { status: 'EMAIL' }>;

/**
 * Depois da identidade conferida: a resposta presa sai (com o formulário aberto), a existente vira ALREADY, e o resto
 * ganha o passe de responder (formulário encerrado: recusa).
 */
const outcomeFor = async ({
  form,
  cpf,
  person,
  existing,
  checkId,
}: {
  form: StoredForm;
  cpf: string;
  person: RevalleFormPersonView;
  existing: ExistingResponse | null;
  checkId?: string;
}): Promise<IdentityOutcome> => {
  // A resposta presa só sai com o formulário aberto (encerrado, ela fica no histórico e a pessoa vê o protocolo).
  if (existing && formIsOpen(form) && isStaleTermResponse(readFormKind(form.kind), existing)) {
    await prisma.revalleFormResponse.deleteMany({
      where: { id: existing.response.id, recipientId: existing.response.recipientId },
    });
  } else if (existing) {
    return { status: 'ALREADY', person, ...existingView(form, existing) };
  }

  if (!formIsOpen(form)) {
    throw closedError();
  }

  return { status: 'OK', pass: createFormPass({ formId: form.id, cpf, checkId }), person };
};

/**
 * Confere CPF e data de nascimento: pessoa ativa no RH, data certa e no público do formulário. Qualquer recusa tem a
 * mesma mensagem. Já respondeu: devolve o protocolo (e, no termo com assinatura pendente, o endereço para terminar).
 */
export const verifyFormIdentity = async ({
  code,
  cpf: cpfInput,
  birthDate,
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

  // Só a recusa conta no limite do CPF: a reserva é desfeita em qualquer outro desfecho.
  const releaseAttempt = await reserveFormCpfAttempt(cpf);
  let refused = false;

  try {
    // As mesmas consultas para quem existe e para quem não existe (o tempo de resposta não diz se o CPF está no RH).
    const [person, units, existing] = await Promise.all([
      findPerson(cpf),
      loadFormUnitLinks(),
      loadExistingResponse(form.id, cpf),
    ]);
    const labels = person ? formHrLabels(person, units) : formHrLabels(NO_PERSON_LABELS, units);

    if (
      !person ||
      isInactiveSituacao(person.situacao) ||
      !colaboradorBirthDateMatches(person, isoDate) ||
      !isInAudience(readFormAudience(form.audience), { cpf, ...labels })
    ) {
      refused = true;

      throw identityError();
    }

    const view = personView(person, labels);

    if (!form.emailCode) {
      return await outcomeFor({ form, cpf, person: view, existing });
    }

    // v.60: com o código, nem o protocolo nem o endereço de assinar saem antes dele. Encerrado e sem resposta: a recusa
    // de sempre, sem mandar código.
    if (!existing && !formIsOpen(form)) {
      throw closedError();
    }

    return {
      status: 'EMAIL',
      pass: createFormIdentityPass({ formId: form.id, cpf }),
      person: view,
      maskedEmail: maskFormEmail(await getSolidesPersonalEmail(cpf)),
    };
  } finally {
    if (!refused) {
      await releaseAttempt();
    }
  }
};

const passExpired = () =>
  new AppError(AppErrorCode.UNAUTHORIZED, {
    message: 'Passe inválido ou vencido.',
    userMessage: 'Sua conferência venceu. Informe o CPF e a data de nascimento de novo.',
    statusCode: 401,
  });

/** v.60: o formulário com código e a pessoa do passe entre a conferência e o código, ainda ativa e no público. */
const loadIdentityStep = async (code: string, pass: string) => {
  const form = await loadByCode(code);
  const cpf = readFormIdentityPass({ pass, formId: form.id });

  if (!cpf || !form.emailCode) {
    throw passExpired();
  }

  const [person, units] = await Promise.all([findPerson(cpf), loadFormUnitLinks()]);
  const labels = person ? formHrLabels(person, units) : null;

  if (
    !person ||
    !labels ||
    isInactiveSituacao(person.situacao) ||
    !isInAudience(readFormAudience(form.audience), { cpf, ...labels })
  ) {
    throw identityError();
  }

  return { form, cpf, person, labels };
};

/** v.60: manda o código para o e-mail do Sólides ("é meu") ou para o digitado ("não é meu"). */
export const sendFormCode = async ({
  code,
  pass,
  choice,
  requestMetadata,
}: {
  code: string;
  pass: string;
  choice: FormEmailChoice;
  requestMetadata: RequestMetadata;
}): Promise<FormEmailCodeSent> => {
  const { form, cpf, person } = await loadIdentityStep(code, pass);

  return await sendFormEmailCode({ form, cpf, personName: person.nome, choice, requestMetadata });
};

/** v.60: confere o código e segue como a conferência sem código (passe de responder ou "já respondeu"). */
export const confirmFormCode = async ({
  code,
  pass,
  otp,
}: {
  code: string;
  pass: string;
  otp: string;
}): Promise<IdentityOutcome> => {
  const { form, cpf, person, labels } = await loadIdentityStep(code, pass);
  const checkId = await confirmFormEmailCode({ form, cpf, code: otp });
  const existing = await loadExistingResponse(form.id, cpf);

  return await outcomeFor({ form, cpf, person: personView(person, labels), existing, checkId });
};

/** Para o caminho de quem não está no RH fazer o mesmo trabalho que o de quem está. */
const NO_PERSON_LABELS = { unidade: null, setor: null };

const ZEmail = z.string().trim().toLowerCase().email().max(254);

const isUniqueViolation = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Os campos da restrição única que falhou (`meta.target` do Prisma). */
const uniqueTarget = (error: Prisma.PrismaClientKnownRequestError): string => {
  const target = error.meta?.target;

  return Array.isArray(target) ? target.join(',') : String(target ?? '');
};

const formChanged = () =>
  new AppError(AppErrorCode.INVALID_REQUEST, {
    message: 'O formulário mudou.',
    userMessage: 'O texto deste formulário mudou depois que você abriu a página. Recarregue a página e confira.',
    statusCode: 409,
  });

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
  version,
  requestMetadata,
}: {
  code: string;
  pass: string;
  answers?: Record<string, unknown> | null;
  accepted?: boolean;
  /** O SHA-256 do texto que a página mostrou (getPublicForm.version). */
  version?: string | null;
  requestMetadata: RequestMetadata;
}): Promise<RevalleFormSubmitResult> => {
  const form = await loadByCode(code);
  const read = readFormAnswerPass({ pass, formId: form.id });

  if (!read) {
    throw passExpired();
  }

  const { cpf } = read;

  // v.60: com o código ligado, o passe precisa trazer o e-mail conferido (o código foi ligado no meio: confere de novo).
  const emailCheck =
    form.emailCode && read.checkId
      ? await findConfirmedFormEmail({ formId: form.id, cpf, checkId: read.checkId })
      : null;

  if (form.emailCode && !emailCheck) {
    throw passExpired();
  }

  if (!formIsOpen(form)) {
    throw closedError();
  }

  const { kind, questions, snapshot, sha256 } = formSnapshotOf(form);

  // O registro é do texto que a pessoa leu: se o criador mudou o formulário depois que a página abriu, ela recarrega.
  if (version !== sha256) {
    throw formChanged();
  }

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

  // Os dados do RH na hora do envio (o passe garante que a conferência foi feita há menos de 2 horas).
  const [person, units] = await Promise.all([findPerson(cpf), loadFormUnitLinks()]);

  // O público pode ter mudado depois da conferência (o criador editou): confere de novo.
  const labels = person ? formHrLabels(person, units) : null;

  if (
    !person ||
    !labels ||
    isInactiveSituacao(person.situacao) ||
    !isInAudience(readFormAudience(form.audience), { cpf, ...labels })
  ) {
    throw identityError();
  }

  const signEmail = kind === 'TERM_SIGN' ? companyEmailOf(person) : null;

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
          snapshotSha256: sha256,
          email: signEmail,
          emailCheckId: emailCheck?.id ?? null,
          codeEmail: emailCheck?.email ?? null,
          codeEmailSource: emailCheck?.source ?? null,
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

  // Edição no meio do envio: a gravação do criador que muda o texto só passa sem respostas (saveForm). Se ela gravou
  // antes desta resposta, o texto daqui já é outro: a resposta sai e a pessoa recarrega.
  const current = await prisma.revalleForm.findUnique({ where: { id: form.id } });

  if (!current || formSnapshotOf(current).sha256 !== sha256) {
    await prisma.revalleFormResponse.deleteMany({ where: { id: response.id } });

    throw formChanged();
  }

  if (kind !== 'TERM_SIGN') {
    // v.60: o aviso "você respondeu" (o do termo com assinatura sai quando o documento é selado).
    void notifyFormResponse(response.id);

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
      hrEmail: signEmail,
      codeEvidence: emailCheck
        ? { maskedEmail: maskFormEmail(emailCheck.email) ?? '', source: emailCheck.source as FormEmailSource }
        : null,
      downloadPass: createFormDownloadPass({ formId: form.id, responseId: response.id }),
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

export type RevalleFormSignedFile =
  | { status: 'READY'; fileName: string; bytes: Uint8Array }
  | { status: 'PROCESSING' }
  | { status: 'NOT_FOUND' };

/**
 * REVALLE (v.58): o PDF assinado do termo, baixado na própria página do formulário com o passe de baixar (depois de
 * assinar, ou de conferir de novo os dados). Logo depois da assinatura o documento ainda está sendo selado: PROCESSING.
 */
export const openSignedTermByPass = async ({
  code,
  pass,
}: {
  code: string;
  pass: string;
}): Promise<RevalleFormSignedFile> => {
  const form = await loadByCode(code);
  const responseId = readFormDownloadPass({ pass, formId: form.id });

  if (!responseId) {
    return { status: 'NOT_FOUND' };
  }

  const response = await prisma.revalleFormResponse.findFirst({
    where: { id: responseId, formId: form.id },
    select: { name: true, protocol: true, envelopeId: true },
  });

  const envelope = response?.envelopeId
    ? await prisma.envelope.findFirst({
        where: { id: response.envelopeId, deletedAt: null },
        select: {
          status: true,
          envelopeItems: { orderBy: { order: 'asc' }, take: 1, select: { documentDataId: true } },
        },
      })
    : null;

  if (!response || !envelope) {
    return { status: 'NOT_FOUND' };
  }

  if (envelope.status === DocumentStatus.PENDING) {
    return { status: 'PROCESSING' };
  }

  const item = envelope.envelopeItems[0];

  if (envelope.status !== DocumentStatus.COMPLETED || !item) {
    return { status: 'NOT_FOUND' };
  }

  const documentData = await prisma.documentData.findUnique({
    where: { id: item.documentDataId },
    select: { type: true, data: true },
  });

  if (!documentData) {
    return { status: 'NOT_FOUND' };
  }

  const baseName = response.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'assinado';

  return {
    status: 'READY',
    fileName: `${baseName} - ${response.protocol}.pdf`,
    bytes: await getFileServerSide(documentData),
  };
};
