import { prisma } from '@documenso/prisma';
import { Prisma, type RevalleForm } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { defaultFormEmailCode } from '../../../revalle/forms/email-code';
import { foldFormValue, sameFormJson } from '../../../revalle/forms/rules';
import { formTrackingScope, isInFormScope } from '../../../revalle/forms/tracking';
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
import {
  assertCanUseForms,
  assertFormAccess,
  assertFormViewAccess,
  findFormTrackingMemberships,
  getFormsActor,
  type RevalleFormAccess,
} from './access';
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
  /** v.63: para quem acompanha, só as respostas das revendas dele. */
  responseCount: number;
  /** v.63: ADMIN e OWNER mudam; TRACKER (time que acompanha) só lê. */
  access: RevalleFormAccess;
  canManage: boolean;
};

export type RevalleFormTeamOption = { id: string; name: string };

/** v.63: a página do formulário: os times que acompanham e, para quem acompanha, as revendas que ele vê. */
export type RevalleFormDetail = RevalleFormView & {
  trackingTeams: RevalleFormTeamOption[];
  scopeUnits: string[] | null;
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

// v.63 (LGPD, como na v.58): quem acompanha não recebe a lista de CPFs do público (com o "quem falta" diria a quem é cada
// CPF). Fica só o modo.
const audienceFor = (value: unknown, access: RevalleFormAccess): RevalleFormAudience => {
  const audience = readFormAudience(value);

  return access === 'TRACKER' && audience.mode === 'CPFS' ? { mode: 'CPFS', cpfs: [] } : audience;
};

const toView = (
  form: RevalleForm,
  extra: { responseCount: number; createdByName: string | null; access: RevalleFormAccess },
): RevalleFormView => ({
  id: form.id,
  code: form.code,
  kind: readFormKind(form.kind),
  title: form.title,
  intro: form.intro,
  termText: form.termText,
  questions: readFormQuestions(form.questions),
  audience: audienceFor(form.audience, extra.access),
  closesAt: form.closesAt,
  closedAt: form.closedAt,
  emailCode: form.emailCode,
  createdById: form.createdById,
  createdAt: form.createdAt,
  updatedAt: form.updatedAt,
  canManage: extra.access !== 'TRACKER',
  ...extra,
});

const creatorNames = async (ids: number[]) => {
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  });

  return new Map(users.map((user) => [user.id, user.name]));
};

const formsForbidden = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: 'Só quem cria formulários ou o administrador usa esta página.',
    userMessage: 'Só quem cria formulários ou o administrador usa esta página.',
    statusCode: 403,
  });

/**
 * Admin: todos. Criador: os dele. v.63: mais os que um time da pessoa acompanha (só para ler, com a contagem das revendas
 * dela). Sem perfil e sem time que acompanhe: 403. Mais novos primeiro.
 */
export const listForms = async ({ userId }: { userId: number }): Promise<RevalleFormView[]> => {
  const actor = await getFormsActor(userId);

  if (actor.isAdmin) {
    const forms = await prisma.revalleForm.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: { _count: { select: { responses: true } } },
    });

    const names = await creatorNames(forms.map((form) => form.createdById));

    return forms.map((form) =>
      toView(form, {
        responseCount: form._count.responses,
        createdByName: names.get(form.createdById) ?? null,
        access: 'ADMIN',
      }),
    );
  }

  const memberships = actor.active ? await findFormTrackingMemberships(userId) : [];
  const teamIds = [...new Set(memberships.map((membership) => membership.standardTeamId))];

  if (!actor.isCreator && teamIds.length === 0) {
    throw formsForbidden();
  }

  const forms = await prisma.revalleForm.findMany({
    where: {
      OR: [
        ...(actor.isCreator ? [{ createdById: userId }] : []),
        ...(teamIds.length > 0 ? [{ trackingTeams: { some: { standardTeamId: { in: teamIds } } } }] : []),
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { _count: { select: { responses: true } }, trackingTeams: { select: { standardTeamId: true } } },
  });

  const isOwn = (form: { createdById: number }) => actor.isCreator && form.createdById === userId;
  const trackedIds = forms.filter((form) => !isOwn(form)).map((form) => form.id);

  // Quem acompanha conta só as respostas das revendas dele (por unidade, numa consulta).
  const byUnit = trackedIds.length
    ? await prisma.revalleFormResponse.groupBy({
        by: ['formId', 'unit'],
        where: { formId: { in: trackedIds } },
        _count: { _all: true },
      })
    : [];

  const names = await creatorNames(forms.map((form) => form.createdById));

  return forms.map((form) => {
    const createdByName = names.get(form.createdById) ?? null;

    if (isOwn(form)) {
      return toView(form, { responseCount: form._count.responses, createdByName, access: 'OWNER' });
    }

    const scope = formTrackingScope(
      memberships,
      form.trackingTeams.map((team) => team.standardTeamId),
    );
    const responseCount = scope
      ? byUnit
          .filter((group) => group.formId === form.id && isInFormScope(scope, group.unit))
          .reduce((sum, group) => sum + group._count._all, 0)
      : 0;

    return toView(form, { responseCount, createdByName, access: 'TRACKER' });
  });
};

/** Os times que acompanham o formulário, na ordem da lista central. */
export const findFormTrackingTeams = async (formId: string): Promise<RevalleFormTeamOption[]> => {
  const rows = await prisma.revalleFormTeam.findMany({
    where: { formId },
    select: { standardTeam: { select: { id: true, name: true, position: true } } },
  });

  return rows
    .map((row) => row.standardTeam)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ id, name }) => ({ id, name }));
};

export const getForm = async ({ userId, formId }: { userId: number; formId: string }): Promise<RevalleFormDetail> => {
  const { form, access, scope } = await assertFormViewAccess(userId, formId);

  const [responseCount, names, trackingTeams] = await Promise.all([
    scope.all
      ? prisma.revalleFormResponse.count({ where: { formId } })
      : prisma.revalleFormResponse
          .findMany({ where: { formId }, select: { unit: true } })
          .then((rows) => rows.filter((row) => isInFormScope(scope, row.unit)).length),
    creatorNames([form.createdById]),
    findFormTrackingTeams(formId),
  ]);

  return {
    ...toView(form, { responseCount, createdByName: names.get(form.createdById) ?? null, access }),
    trackingTeams,
    scopeUnits: scope.all ? null : scope.units,
  };
};

/** v.63: os times padrão para escolher (quem cria e o admin). */
export const getFormTeamOptions = async ({ userId }: { userId: number }): Promise<RevalleFormTeamOption[]> => {
  await assertCanUseForms(userId);

  return await prisma.revalleStandardTeam.findMany({
    orderBy: [{ position: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true },
  });
};

/** Os ids sem repetir, todos da lista central (senão 400). */
const checkTeamIds = async (standardTeamIds: string[]): Promise<string[]> => {
  const ids = [...new Set(standardTeamIds)];

  if (ids.length === 0) {
    return ids;
  }

  const found = await prisma.revalleStandardTeam.count({ where: { id: { in: ids } } });

  if (found !== ids.length) {
    const message = 'Escolha times da lista de times padrão.';

    throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
  }

  return ids;
};

const replaceFormTeams = async (formId: string, ids: string[], grantedById: number) => {
  await prisma.$transaction([
    prisma.revalleFormTeam.deleteMany({ where: { formId, standardTeamId: { notIn: ids } } }),
    prisma.revalleFormTeam.createMany({
      data: ids.map((standardTeamId) => ({ formId, standardTeamId, grantedById })),
      skipDuplicates: true,
    }),
  ]);
};

/**
 * v.63: "Times que acompanham" (só o dono e o admin): troca a lista inteira. Desmarcar um time tira o acesso na hora.
 */
export const setFormTrackingTeams = async ({
  userId,
  formId,
  standardTeamIds,
}: {
  userId: number;
  formId: string;
  standardTeamIds: string[];
}): Promise<{ teams: RevalleFormTeamOption[] }> => {
  await assertFormAccess(userId, formId);

  await replaceFormTeams(formId, await checkTeamIds(standardTeamIds), userId);

  return { teams: await findFormTrackingTeams(formId) };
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
  trackingTeamIds,
}: {
  userId: number;
  id?: string | null;
  definition: RevalleFormDefinition;
  /** v.63: os times que acompanham (a lista inteira); sem o campo, ficam como estão. */
  trackingTeamIds?: string[] | null;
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
    const teamIds = trackingTeamIds ? await checkTeamIds(trackingTeamIds) : null;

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

    if (teamIds) {
      await replaceFormTeams(id, teamIds, userId);
    }

    return { id, code: form.code };
  }

  const actor = await assertCanUseForms(userId);

  if (definition.audience.mode === 'CPFS' && !actor.isAdmin) {
    throw cpfsAdminOnly();
  }

  const newTeamIds = await checkTeamIds(trackingTeamIds ?? []);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const created = await prisma.revalleForm.create({
        data: {
          emailCode: defaultFormEmailCode(definition.kind),
          ...data,
          code: makeFormCode(),
          createdById: userId,
          trackingTeams: { create: newTeamIds.map((standardTeamId) => ({ standardTeamId, grantedById: userId })) },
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
