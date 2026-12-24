import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, OrganisationType } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import {
  FORM_SCOPE_ALL,
  type FormRowScope,
  type FormTrackingMembership,
  formTrackingScope,
} from '../../../revalle/forms/tracking';
import { standardTeamKey } from '../../../revalle/standard-teams';
import { isAdmin } from '../../../utils/is-admin';

// REVALLE (v.57): quem usa a aba Formulários. O admin do sistema vê e edita todos; quem tem o perfil "Criador de
// formulários" cria e vê só os dele; os outros não veem a aba (403). Lido do banco a cada pedido, sem cache: quem sai do
// perfil perde a aba na hora.

// v.63: e quem está num time que acompanha um formulário vê esse formulário só para ler (sem o perfil).

/** `active`: a conta existe e não está desativada (v.63: quem acompanha também precisa). */
export type RevalleFormsActor = { userId: number; isAdmin: boolean; isCreator: boolean; active: boolean };

export const getFormsActor = async (userId: number): Promise<RevalleFormsActor> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { roles: true, disabled: true, revalleFormCreator: { select: { userId: true } } },
  });

  if (!user || user.disabled) {
    return { userId, isAdmin: false, isCreator: false, active: false };
  }

  return { userId, isAdmin: isAdmin(user), isCreator: user.revalleFormCreator !== null, active: true };
};

/** Cria formulários: o admin e quem tem o perfil. */
export const canUseForms = async (userId: number): Promise<boolean> => {
  const actor = await getFormsActor(userId);

  return actor.isAdmin || actor.isCreator;
};

/**
 * v.63: os times padrão da pessoa, revenda por revenda. Só quem está no time (grupo INTERNAL_TEAM), como em Pessoas e nos
 * contratos (v.40): o admin e o gerente da organização entram em todos os times pelos grupos da organização, mas não
 * fazem parte deles. O time oculto dos contratos para colaboradores não conta.
 */
export const findFormTrackingMemberships = async (userId: number): Promise<FormTrackingMembership[]> => {
  const teams = await prisma.team.findMany({
    where: {
      organisation: { type: OrganisationType.ORGANISATION, revalleUnit: { isNot: null } },
      teamGroups: {
        some: {
          organisationGroup: {
            type: OrganisationGroupType.INTERNAL_TEAM,
            organisationGroupMembers: { some: { organisationMember: { userId } } },
          },
        },
      },
    },
    select: { name: true, url: true, organisation: { select: { name: true } } },
  });

  const visible = teams.filter((team) => !isCollaboratorContractTeamUrl(team.url));
  const keys = [...new Set(visible.map((team) => standardTeamKey(team.name)))];

  if (keys.length === 0) {
    return [];
  }

  const standardTeams = await prisma.revalleStandardTeam.findMany({
    where: { nameKey: { in: keys } },
    select: { id: true, nameKey: true },
  });
  const idByKey = new Map(standardTeams.map((team) => [team.nameKey, team.id]));

  return visible.flatMap((team) => {
    const standardTeamId = idByKey.get(standardTeamKey(team.name));

    return standardTeamId ? [{ standardTeamId, unitName: team.organisation.name }] : [];
  });
};

/** v.63: a aba Formulários aparece para quem cria e para quem acompanha ao menos um formulário. */
export const canSeeForms = async (userId: number): Promise<boolean> => {
  const actor = await getFormsActor(userId);

  if (actor.isAdmin || actor.isCreator) {
    return true;
  }

  if (!actor.active) {
    return false;
  }

  const memberships = await findFormTrackingMemberships(userId);

  if (memberships.length === 0) {
    return false;
  }

  const tracked = await prisma.revalleFormTeam.findFirst({
    where: { standardTeamId: { in: [...new Set(memberships.map((membership) => membership.standardTeamId))] } },
    select: { formId: true },
  });

  return tracked !== null;
};

const forbidden = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: 'Só quem cria formulários ou o administrador usa esta página.',
    userMessage: 'Só quem cria formulários ou o administrador usa esta página.',
    statusCode: 403,
  });

export const assertCanUseForms = async (userId: number): Promise<RevalleFormsActor> => {
  const actor = await getFormsActor(userId);

  if (!actor.isAdmin && !actor.isCreator) {
    throw forbidden();
  }

  return actor;
};

export const formNotFound = () =>
  new AppError(AppErrorCode.NOT_FOUND, {
    message: 'Formulário não encontrado.',
    userMessage: 'Formulário não encontrado.',
    statusCode: 404,
  });

/** v.63: como a pessoa chega ao formulário. ADMIN e OWNER mudam; TRACKER (time que acompanha) só lê. */
export type RevalleFormAccess = 'ADMIN' | 'OWNER' | 'TRACKER';

const loadFormWithTeams = async (formId: string) =>
  formId.length <= 64
    ? await prisma.revalleForm.findUnique({
        where: { id: formId },
        include: { trackingTeams: { select: { standardTeamId: true } } },
      })
    : null;

/**
 * Para ler (página, respostas, quem falta, planilha, "Ver assinado"): o admin abre todos; o criador, os que ele criou (só
 * enquanto tem o perfil); v.63: quem está num time que acompanha, com o alcance das revendas dele (`scope`). Sem acesso,
 * responde como inexistente (404), sem dizer que existe.
 */
export const assertFormViewAccess = async (userId: number, formId: string) => {
  const actor = await getFormsActor(userId);
  const form = actor.active ? await loadFormWithTeams(formId) : null;

  if (!form) {
    throw formNotFound();
  }

  if (actor.isAdmin) {
    return { actor, form, access: 'ADMIN' as RevalleFormAccess, scope: FORM_SCOPE_ALL };
  }

  if (actor.isCreator && form.createdById === userId) {
    return { actor, form, access: 'OWNER' as RevalleFormAccess, scope: FORM_SCOPE_ALL };
  }

  const teamIds = form.trackingTeams.map((team) => team.standardTeamId);
  const scope: FormRowScope | null =
    teamIds.length > 0 ? formTrackingScope(await findFormTrackingMemberships(userId), teamIds) : null;

  if (!scope) {
    throw formNotFound();
  }

  return { actor, form, access: 'TRACKER' as RevalleFormAccess, scope };
};

export const TRACKER_READ_ONLY_MESSAGE =
  'Seu time acompanha este formulário só para ver. Só quem criou o formulário ou o administrador muda.';

/**
 * Para mudar (editar, encerrar/reabrir, apagar, escolher os times): só o dono (com o perfil) e o admin. Quem acompanha
 * recebe 403; quem não vê o formulário, 404.
 */
export const assertFormAccess = async (userId: number, formId: string) => {
  const view = await assertFormViewAccess(userId, formId);

  if (view.access === 'TRACKER') {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: TRACKER_READ_ONLY_MESSAGE,
      userMessage: TRACKER_READ_ONLY_MESSAGE,
      statusCode: 403,
    });
  }

  return view;
};

/** O admin marca ou desmarca o perfil. Idempotente. */
export const setFormCreator = async ({
  userId,
  isCreator,
  adminId,
}: {
  userId: number;
  isCreator: boolean;
  adminId: number;
}): Promise<void> => {
  const admin = await getFormsActor(adminId);

  if (!admin.isAdmin) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: 'Só o administrador pode fazer isso.',
      userMessage: 'Só o administrador pode fazer isso.',
      statusCode: 403,
    });
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.', statusCode: 404 });
  }

  if (isCreator) {
    await prisma.revalleFormCreator.createMany({ data: [{ userId, addedById: adminId }], skipDuplicates: true });

    return;
  }

  await prisma.revalleFormCreator.deleteMany({ where: { userId } });
};
