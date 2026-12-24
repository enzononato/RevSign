import { prisma } from '@documenso/prisma';
import { Prisma, type RevalleForm } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { defaultFormEmailCode } from '../../../revalle/forms/email-code';
import { foldFormValue, sameFormJson } from '../../../revalle/forms/rules';
import {
  type RevalleFormAudience,
  type RevalleFormDefinition,
  type RevalleFormKind,
  type RevalleFormQuestion,
  ZRevalleFormAudience,
  ZRevalleFormQuestion,
} from '../../../revalle/forms/types';
import { logger } from '../../../utils/logger';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { assertCanUseForms, assertFormAccess } from './access';
import { makeFormCode } from './codes';
import { formHrLabels, loadFormUnitLinks } from './hr-labels';

// REVALLE (v.57): criar, listar, editar, fechar e apagar formulários (aba Formulários).

export type RevalleFormView = {
  id: string;
  code: string;
  kind: RevalleFormKind;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
  audience: RevalleFormAudience;
  closesAt: Date | null;
  closedAt: Date | null;
  emailCode: boolean;
  createdById: number;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  responseCount: number;
};

/** O JSON guardado, lido com a mesma validação da gravação (linha estragada vira lista vazia / público "todos"). */
export const readFormQuestions = (value: unknown): RevalleFormQuestion[] => {
  const parsed = ZRevalleFormQuestion.array().safeParse(value);

  return parsed.success ? parsed.data : [];
};

export const readFormAudience = (value: unknown): RevalleFormAudience => {
  const parsed = ZRevalleFormAudience.safeParse(value);

  return parsed.success ? parsed.data : { mode: 'CPFS', cpfs: ['00000000000'] };
};

export const readFormKind = (value: string): RevalleFormKind =>
  value === 'TERM_ACCEPT' || value === 'TERM_SIGN' ? value : 'FORM';

const toView = (
  form: RevalleForm,
  extra: { responseCount: number; createdByName: string | null },
): RevalleFormView => ({
  id: form.id,
  code: form.code,
  kind: readFormKind(form.kind),
  title: form.title,
  intro: form.intro,
  termText: form.termText,
  questions: readFormQuestions(form.questions),
  audience: readFormAudience(form.audience),
  closesAt: form.closesAt,
  closedAt: form.closedAt,
  emailCode: form.emailCode,
  createdById: form.createdById,
  createdAt: form.createdAt,
  updatedAt: form.updatedAt,
  ...extra,
});

const creatorNames = async (ids: number[]) => {
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  });

  return new Map(users.map((user) => [user.id, user.name]));
};

/** Admin: todos. Criador: só os dele. Mais novos primeiro. */
export const listForms = async ({ userId }: { userId: number }): Promise<RevalleFormView[]> => {
  const actor = await assertCanUseForms(userId);

  const forms = await prisma.revalleForm.findMany({
    where: actor.isAdmin ? {} : { createdById: userId },
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { _count: { select: { responses: true } } },
  });

  const names = await creatorNames(forms.map((form) => form.createdById));

  return forms.map((form) =>
    toView(form, { responseCount: form._count.responses, createdByName: names.get(form.createdById) ?? null }),
  );
};

export const getForm = async ({ userId, formId }: { userId: number; formId: string }): Promise<RevalleFormView> => {
  const { form } = await assertFormAccess(userId, formId);

  const [responseCount, names] = await Promise.all([
    prisma.revalleFormResponse.count({ where: { formId } }),
    creatorNames([form.createdById]),
  ]);

  return toView(form, { responseCount, createdByName: names.get(form.createdById) ?? null });
};

const invalid = (message: string) =>
  new AppError(AppErrorCode.INVALID_BODY, { message, userMessage: message, statusCode: 400 });

const sameJson = sameFormJson;

// v.58 (LGPD): a lista de CPFs colada, junto do "quem falta", diria a quem é cada CPF. Só o admin usa.
const cpfsAdminOnly = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: 'Público por lista de CPFs: só o administrador.',
    userMessage: 'O público por lista de CPFs é só do administrador. Escolha todos, unidades ou setores.',
    statusCode: 403,
  });

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Cria (sem `id`) ou edita. Com respostas, o tipo, o texto do termo e as perguntas não mudam (cada resposta guarda o que a
 * pessoa viu, mas o resultado ficaria misturado); título, apresentação, público e prazo mudam.
 */
export const saveForm = async ({
  userId,
  id,
  definition,
}: {
  userId: number;
  id?: string | null;
  definition: RevalleFormDefinition;
}): Promise<{ id: string; code: string }> => {
  const data = {
    kind: definition.kind,
    title: definition.title,
    intro: definition.intro ?? '',
    termText: definition.kind === 'FORM' ? null : (definition.termText ?? '').trim(),
    // O termo com assinatura não tem perguntas (o documento é o termo).
    questions: (definition.kind === 'TERM_SIGN' ? [] : definition.questions) as Prisma.InputJsonValue,
    audience: definition.audience as Prisma.InputJsonValue,
    closesAt: definition.closesAt ?? null,
    // O código não entra no que fica travado: ligar ou desligar vale para as próximas respostas.
    ...(definition.emailCode === undefined ? {} : { emailCode: definition.emailCode }),
  };

  if (id) {
    const { actor, form } = await assertFormAccess(userId, id);

    // A lista de CPFs que um admin pôs continua; só não muda nas mãos de quem não é admin.
    if (definition.audience.mode === 'CPFS' && !actor.isAdmin && !sameJson(form.audience, data.audience)) {
      throw cpfsAdminOnly();
    }

    const locked =
      form.kind !== data.kind || (form.termText ?? null) !== data.termText || !sameJson(form.questions, data.questions);

    // Mudança no que fica travado só grava sem nenhuma resposta, na mesma escrita (uma resposta que chega no meio não
    // fica com um texto diferente do registrado).
    const { count } = await prisma.revalleForm.updateMany({
      where: locked ? { id, responses: { none: {} } } : { id },
      data,
    });

    if (count === 0) {
      throw invalid('Este formulário já tem respostas: o tipo, o texto do termo e as perguntas não mudam mais.');
    }

    return { id, code: form.code };
  }

  const actor = await assertCanUseForms(userId);

  if (definition.audience.mode === 'CPFS' && !actor.isAdmin) {
    throw cpfsAdminOnly();
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const created = await prisma.revalleForm.create({
        data: {
          emailCode: defaultFormEmailCode(definition.kind),
          ...data,
          code: makeFormCode(),
          createdById: userId,
        },
        select: { id: true, code: true },
      });

      return created;
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }
  }

  throw new AppError(AppErrorCode.UNKNOWN_ERROR, { message: 'Não foi possível gerar o endereço do formulário.' });
};

/** Fecha (não aceita mais respostas) ou reabre. */
export const setFormClosed = async ({
  userId,
  formId,
  closed,
}: {
  userId: number;
  formId: string;
  closed: boolean;
}) => {
  await assertFormAccess(userId, formId);

  await prisma.revalleForm.update({ where: { id: formId }, data: { closedAt: closed ? new Date() : null } });
};

/** Só sem respostas (com respostas, feche). */
export const deleteForm = async ({ userId, formId }: { userId: number; formId: string }) => {
  await assertFormAccess(userId, formId);

  const { count } = await prisma.revalleForm.deleteMany({ where: { id: formId, responses: { none: {} } } });

  if (count === 0) {
    throw invalid('Este formulário já tem respostas e não pode ser apagado. Use "Fechar".');
  }
};

export type RevalleFormHrPerson = {
  cpf: string;
  name: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
};

/** As pessoas ativas da base do RH (para o público e o "quem falta"). Base fora do ar: erro claro. */
export const listActiveHrPeople = async (): Promise<RevalleFormHrPerson[]> => {
  const repository = getColaboradoresRepository();

  if (!repository) {
    throw new AppError(AppErrorCode.NOT_SETUP, {
      message: 'Base do RH não configurada.',
      userMessage: 'A base do RH não está disponível agora.',
      statusCode: 503,
    });
  }

  try {
    const [people, units] = await Promise.all([repository.listAll(), loadFormUnitLinks()]);

    // Unidade e setor com os nomes dos formulários (a mesma regra da conferência na página pública).
    return people
      .filter((person) => person.cpf.length === 11 && !isInactiveSituacao(person.situacao))
      .map((person) => ({
        cpf: person.cpf,
        name: person.nome,
        position: person.cargo,
        ...formHrLabels(person, units),
      }));
  } catch (error) {
    logger.error({ msg: '[RevSign] Formulários: base do RH indisponível', code: revalleErrorCode(error) });

    throw new AppError(AppErrorCode.NOT_SETUP, {
      message: 'Base do RH indisponível.',
      userMessage: 'A base do RH não está disponível agora. Tente de novo em instantes.',
      statusCode: 503,
    });
  }
};

const distinctSorted = (values: Array<string | null>) => {
  const byKey = new Map<string, string>();

  for (const value of values) {
    const trimmed = value?.trim();

    if (trimmed && !byKey.has(foldFormValue(trimmed))) {
      byKey.set(foldFormValue(trimmed), trimmed);
    }
  }

  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

/** Unidades e setores do RH (pessoas ativas), para escolher o público. */
export const getFormAudienceOptions = async ({ userId }: { userId: number }) => {
  await assertCanUseForms(userId);

  const people = await listActiveHrPeople();

  return {
    units: distinctSorted(people.map((person) => person.unit)),
    sectors: distinctSorted(people.map((person) => person.sector)),
    activeCount: people.length,
  };
};
