import { prisma } from '@documenso/prisma';
import { DocumentStatus, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { maskCpf } from '../../../revalle/cpf';
import { formatRevalleDateTime } from '../../../revalle/date-format';
import { formCsvCell } from '../../../revalle/forms/csv';
import { FORM_EMAIL_SOURCE_LABELS, maskFormEmail } from '../../../revalle/forms/email-code';
import { foldFormValue, formatAnswer } from '../../../revalle/forms/rules';
import { isInFormScope } from '../../../revalle/forms/tracking';
import type { RevalleFormQuestion } from '../../../revalle/forms/types';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { getFileServerSide } from '../../../universal/upload/get-file.server';
import { recordContentEvent } from '../content/log';
import { assertFormViewAccess } from './access';
import { readFormKind, readFormQuestions } from './forms';
import { loadFormLinkState } from './link-notice';
import { findMissingPeople, matchesFormFilters, type RevalleFormFilters } from './missing';

// REVALLE (v.57): respostas de um formulário (só o criador e o admin): tabela com filtros, "quem falta", CSV e o PDF
// assinado do termo com assinatura (registrado em "Acessos ao conteúdo", como o "Ver assinado" dos contratos).
// v.63: também quem está num time que acompanha, só para ler e só com as pessoas das revendas dele (`scope`, opção B em
// revalle/forms/tracking.ts). Dono e admin veem tudo.

export type RevalleFormSignState = 'PENDING' | 'SIGNED' | 'REJECTED' | 'CANCELLED';

export type RevalleFormResponseRow = {
  id: string;
  protocol: string;
  name: string;
  cpfMasked: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
  createdAt: Date;
  answers: Record<string, string>;
  sign: { state: RevalleFormSignState; signedAt: Date | null } | null;
  /** v.60: o e-mail que recebeu o código (mascarado) e se foi a pessoa que o informou (não o do Sólides). */
  codeEmail: { masked: string; informed: boolean } | null;
};

export type { RevalleFormFilters } from './missing';

const signStateOf = (recipient: {
  signingStatus: SigningStatus;
  signedAt: Date | null;
  envelope: { status: DocumentStatus; deletedAt: Date | null };
}): { state: RevalleFormSignState; signedAt: Date | null } => {
  if (recipient.signingStatus === SigningStatus.SIGNED) {
    return { state: 'SIGNED', signedAt: recipient.signedAt };
  }

  if (recipient.signingStatus === SigningStatus.REJECTED) {
    return { state: 'REJECTED', signedAt: null };
  }

  if (recipient.envelope.deletedAt || recipient.envelope.status === DocumentStatus.REJECTED) {
    return { state: 'CANCELLED', signedAt: null };
  }

  return { state: 'PENDING', signedAt: null };
};

const loadResponses = async (formId: string, questions: RevalleFormQuestion[]): Promise<RevalleFormResponseRow[]> => {
  const responses = await prisma.revalleFormResponse.findMany({
    where: { formId },
    orderBy: { createdAt: 'desc' },
    take: 20000,
  });

  const recipientIds = responses.flatMap((response) => (response.recipientId === null ? [] : [response.recipientId]));
  const recipients = recipientIds.length
    ? await prisma.recipient.findMany({
        where: { id: { in: recipientIds } },
        select: {
          id: true,
          signingStatus: true,
          signedAt: true,
          envelope: { select: { status: true, deletedAt: true } },
        },
      })
    : [];
  const byRecipient = new Map(recipients.map((recipient) => [recipient.id, recipient]));

  return responses.map((response) => {
    const raw = (response.answers ?? {}) as Record<string, unknown>;
    const recipient = response.recipientId === null ? undefined : byRecipient.get(response.recipientId);

    return {
      id: response.id,
      protocol: response.protocol,
      name: response.name,
      cpfMasked: maskCpf(response.cpf),
      position: response.position,
      sector: response.sector,
      unit: response.unit,
      createdAt: response.createdAt,
      answers: Object.fromEntries(questions.map((question) => [question.id, formatAnswer(raw[question.id])])),
      sign: recipient ? signStateOf(recipient) : null,
      codeEmail: response.codeEmail
        ? { masked: maskFormEmail(response.codeEmail) ?? '', informed: response.codeEmailSource === 'INFORMED' }
        : null,
    };
  });
};

export const getFormResults = async ({
  userId,
  formId,
  filters = {},
}: {
  userId: number;
  formId: string;
  filters?: RevalleFormFilters;
}) => {
  const { form, scope } = await assertFormViewAccess(userId, formId);
  const questions = readFormKind(form.kind) === 'TERM_SIGN' ? [] : readFormQuestions(form.questions);
  const all = (await loadResponses(formId, questions)).filter((row) => isInFormScope(scope, row.unit));

  const facet = (pick: (row: RevalleFormResponseRow) => string | null) =>
    [...new Set(all.map(pick).filter((value): value is string => Boolean(value?.trim())))].sort((a, b) =>
      a.localeCompare(b, 'pt-BR'),
    );

  return {
    total: all.length,
    rows: all.filter((row) => matchesFormFilters(row, filters)),
    facets: {
      units: facet((row) => row.unit),
      sectors: facet((row) => row.sector),
      positions: facet((row) => row.position),
    },
  };
};

/**
 * v.58 (LGPD): sem CPF (nem mascarado): nome, cargo, setor e unidade bastam para cobrar quem falta.
 * v.63: `ref` identifica a pessoa para o "Reenviar o link" sem levar o CPF (HMAC do formulário e do CPF); o e-mail do
 * Sólides só mascarado; `notifiedAt` é o último link que saiu ("Avisado em").
 */
export type RevalleFormMissingRow = {
  ref: string;
  name: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
  emailMasked: string | null;
  notifiedAt: Date | null;
  queued: boolean;
};

/** Quem está no público (ativo no RH hoje) e ainda não respondeu. */
export const getFormMissing = async ({
  userId,
  formId,
  filters = {},
}: {
  userId: number;
  formId: string;
  filters?: RevalleFormFilters;
}) => {
  const { form, scope } = await assertFormViewAccess(userId, formId);
  const { people, total, answeredInScope } = await findMissingPeople({ form, scope, filters });
  const state = await loadFormLinkState(
    formId,
    people.map((person) => person.cpf),
  );

  const rows: RevalleFormMissingRow[] = people.map((person) => {
    const link = state.get(person.cpf);

    return {
      ref: link?.ref ?? '',
      name: person.name,
      position: person.position,
      sector: person.sector,
      unit: person.unit,
      emailMasked: link?.emailMasked ?? null,
      notifiedAt: link?.lastSentAt ?? null,
      queued: link?.queued ?? false,
    };
  });

  return { total, audienceTotal: total + answeredInScope, rows };
};

const SIGN_STATE_LABELS: Record<RevalleFormSignState, string> = {
  PENDING: 'Aguardando assinatura',
  SIGNED: 'Assinado',
  REJECTED: 'Recusado',
  CANCELLED: 'Cancelado',
};

const csvCell = formCsvCell;

/** O CSV das respostas (separador ";", como os outros CSV do RevSign, com BOM para o Excel abrir os acentos). */
export const buildFormResultsCsv = async ({
  userId,
  formId,
  filters = {},
}: {
  userId: number;
  formId: string;
  filters?: RevalleFormFilters;
}): Promise<{ fileName: string; csv: string }> => {
  const { form } = await assertFormViewAccess(userId, formId);
  const kind = readFormKind(form.kind);
  const questions = kind === 'TERM_SIGN' ? [] : readFormQuestions(form.questions);
  const { rows } = await getFormResults({ userId, formId, filters });
  const withCode = form.emailCode || rows.some((row) => row.codeEmail);

  const header = [
    'Protocolo',
    'Nome',
    'CPF',
    'Cargo',
    'Setor',
    'Unidade',
    'Respondido em',
    ...(kind === 'TERM_SIGN' ? ['Assinatura', 'Assinado em'] : []),
    ...(kind === 'TERM_ACCEPT' ? ['Li e concordo'] : []),
    ...(withCode ? ['Código enviado a', 'Origem do e-mail'] : []),
    ...questions.map((question) => question.label),
  ];

  const lines = rows.map((row) =>
    [
      row.protocol,
      row.name,
      row.cpfMasked,
      row.position ?? '',
      row.sector ?? '',
      row.unit ?? '',
      formatRevalleDateTime(row.createdAt),
      ...(kind === 'TERM_SIGN'
        ? [
            row.sign ? SIGN_STATE_LABELS[row.sign.state] : '',
            row.sign?.signedAt ? formatRevalleDateTime(row.sign.signedAt) : '',
          ]
        : []),
      ...(kind === 'TERM_ACCEPT' ? ['Sim'] : []),
      ...(withCode
        ? [
            row.codeEmail?.masked ?? '',
            row.codeEmail ? FORM_EMAIL_SOURCE_LABELS[row.codeEmail.informed ? 'INFORMED' : 'SOLIDES'] : '',
          ]
        : []),
      ...questions.map((question) => row.answers[question.id] ?? ''),
    ]
      .map(csvCell)
      .join(';'),
  );

  const safeTitle =
    foldFormValue(form.title)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'formulario';

  return {
    fileName: `${safeTitle}-respostas.csv`,
    csv: `\uFEFF${[header.map(csvCell).join(';'), ...lines].join('\r\n')}\r\n`,
  };
};

/** O PDF assinado (selado) do termo de uma resposta. Registrado em "Acessos ao conteúdo" antes de ler o arquivo. */
export const openFormSignedDocument = async ({
  userId,
  formId,
  responseId,
  requestMetadata,
}: {
  userId: number;
  formId: string;
  responseId: string;
  requestMetadata: RequestMetadata;
}): Promise<{ fileName: string; bytes: Uint8Array }> => {
  const { form, scope, access } = await assertFormViewAccess(userId, formId);

  const notFound = () =>
    new AppError(AppErrorCode.NOT_FOUND, { message: 'Documento assinado não encontrado.', statusCode: 404 });

  const response = await prisma.revalleFormResponse.findFirst({
    where: { id: responseId, formId },
    select: { name: true, protocol: true, envelopeId: true, unit: true },
  });

  // v.63: quem acompanha só abre o de uma pessoa das revendas dele.
  if (!response?.envelopeId || !isInFormScope(scope, response.unit)) {
    throw notFound();
  }

  const envelope = await prisma.envelope.findFirst({
    where: { id: response.envelopeId, status: DocumentStatus.COMPLETED, deletedAt: null },
    select: { envelopeItems: { orderBy: { order: 'asc' }, take: 1, select: { id: true, documentDataId: true } } },
  });

  const item = envelope?.envelopeItems[0];

  if (!item) {
    throw notFound();
  }

  await recordContentEvent({
    kind: 'VIEW',
    actorId: userId,
    envelopeId: response.envelopeId,
    envelopeItemId: item.id,
    requestMetadata,
    detail: `Formulário "${form.title}" (${form.id}): Ver assinado ${response.protocol}${access === 'TRACKER' ? ' (time que acompanha)' : ''}`,
  });

  const documentData = await prisma.documentData.findUnique({
    where: { id: item.documentDataId },
    select: { type: true, data: true },
  });

  if (!documentData) {
    throw notFound();
  }

  const baseName = response.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'assinado';

  return { fileName: `${baseName} - ${response.protocol}.pdf`, bytes: await getFileServerSide(documentData) };
};
