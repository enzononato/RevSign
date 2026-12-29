import { prisma } from '@documenso/prisma';
import type { EnvelopeType, Prisma } from '@prisma/client';

import { TEAM_DOCUMENT_VISIBILITY_MAP } from '../../constants/teams';
import { AppError, AppErrorCode } from '../../errors/app-error';
import type { EnvelopeIdOptions } from '../../utils/envelope';
import { unsafeBuildEnvelopeIdQuery } from '../../utils/envelope';
import { hidePermissionSecrets } from '../revalle/content/team-access'; // REVALLE: v.33
import { hideOthersSigningLinks } from '../revalle/document-permission/signing-links'; // REVALLE: v.71
import { getRevalleOwnOnlyScopeForRole, revalleOwnOnlyAccessWhere } from '../revalle/visibility/own-only'; // REVALLE:
import { getTeamById } from '../team/get-team';

export type GetEnvelopeByIdOptions = {
  id: EnvelopeIdOptions;

  /**
   * The validated team ID.
   */
  userId: number;

  /**
   * The unvalidated team ID.
   */
  teamId: number;

  /**
   * The type of envelope to get.
   *
   * Set to null to bypass check.
   */
  type: EnvelopeType | null;

  /** REVALLE: (v.33) ver `GetEnvelopeWhereInputOptions`. Sem tokens nem valores para quem só tem a permissão. */
  revalleReadOnly?: boolean;
};

export const getEnvelopeById = async ({ id, userId, teamId, type, revalleReadOnly }: GetEnvelopeByIdOptions) => {
  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id,
    userId,
    teamId,
    type,
    revalleReadOnly, // REVALLE: v.33
  });

  const envelope = await prisma.envelope.findFirst({
    where: envelopeWhereInput,
    include: {
      envelopeItems: {
        include: {
          documentData: true,
        },
        orderBy: {
          order: 'asc',
        },
      },
      folder: true,
      documentMeta: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      recipients: {
        orderBy: {
          id: 'asc',
        },
      },
      fields: true,
      team: {
        select: {
          id: true,
          url: true,
        },
      },
      directLink: {
        select: {
          directTemplateRecipientId: true,
          enabled: true,
          id: true,
          token: true,
        },
      },
    },
  });

  if (!envelope) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Envelope could not be found',
    });
  }

  // REVALLE: (v.33) quem só alcança o documento pela permissão não recebe o link de assinatura de ninguém, o token do QR
  // nem o que foi escrito nos campos.
  const readableEnvelope = revalleReadOnly ? await hidePermissionSecrets({ userId, envelope }) : envelope;

  // REVALLE: (v.71) o link de assinatura dos outros só para quem manda no documento.
  const [visibleEnvelope] = await hideOthersSigningLinks({ userId, teamId, envelopes: [readableEnvelope] });

  return {
    ...visibleEnvelope,
    user: {
      id: envelope.user.id,
      name: envelope.user.name || '',
      email: envelope.user.email,
    },
  };
};

export type GetEnvelopeByIdResponse = Awaited<ReturnType<typeof getEnvelopeById>>;

export type GetEnvelopeWhereInputOptions = {
  id: EnvelopeIdOptions;

  /**
   * The user ID who has been authenticated.
   */
  userId: number;

  /**
   * The unknown teamId from the request.
   */
  teamId: number;

  /**
   * The type of envelope to get.
   *
   * Set to null to bypass check.
   */
  type: EnvelopeType | null;

  /**
   * REVALLE: (v.33) a rota só lê. Só então vale a permissão "Ver o conteúdo de todos os documentos" (que é só leitura). O
   * padrão é falso: rota de gravação, ou nova do upstream, segue o papel no time. Quem liga isto precisa registrar a
   * abertura (`recordPermissionAccess`) se a resposta leva conteúdo, e nunca devolver token de assinatura.
   */
  revalleReadOnly?: boolean;
};

/**
 * Generate the where input for a given Prisma envelope query.
 *
 * This will return a query that allows a user to get a document if they have valid access to it.
 *
 * NOTE: Be extremely careful when modifying this function. Needs at minimum two reviewers to approve any changes.
 */
export const getEnvelopeWhereInput = async ({
  id,
  userId,
  teamId,
  type,
  revalleReadOnly = false, // REVALLE: v.33
}: GetEnvelopeWhereInputOptions) => {
  // Backup validation incase something goes wrong.
  if (!id.id || !userId || !teamId || type === undefined) {
    console.error(`[CRTICAL ERROR]: MUST NEVER HAPPEN`);

    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Envelope ID not found',
    });
  }

  // Validate that the user belongs to the team provided.
  const team = await getTeamById({ teamId, userId });

  const envelopeOrInput: Prisma.EnvelopeWhereInput[] = [
    // Allow access if they own the document.
    {
      userId,
    },
    // Or, if they belong to the team that the document is associated with.
    {
      visibility: {
        in: TEAM_DOCUMENT_VISIBILITY_MAP[team.currentTeamRole],
      },
      teamId: team.id,
    },
  ];

  // Allow access to documents sent from the team email.
  if (team.teamEmail) {
    envelopeOrInput.push({
      user: {
        email: team.teamEmail.email,
      },
    });
  }

  // REVALLE: "ver só o que enviou ou recebeu" (v.27, pelo papel no time): para quem é só Membro deste time, os acessos
  // pelo time passam a exigir dono ou destinatário (o 1º ramo, dono, já é isso). Gerente e Administrador do time e o
  // admin do sistema (v.33: com a permissão de ver o conteúdo) não são limitados; modelos seguem só a regra do time. Financeiro e Contabilidade continuam abrindo
  // as notas fiscais das unidades que cobrem (R1).
  const revalleOwnOnly = await getRevalleOwnOnlyScopeForRole({
    userId,
    teamRole: team.currentTeamRole,
    ignorePermission: !revalleReadOnly, // v.33: a permissão é só leitura
  });

  if (revalleOwnOnly) {
    for (let index = 1; index < envelopeOrInput.length; index++) {
      envelopeOrInput[index] = { AND: [envelopeOrInput[index], revalleOwnOnlyAccessWhere(revalleOwnOnly)] };
    }
  }

  // @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
  // NOTE: DO NOT PUT ANY CODE AFTER THIS POINT.
  // @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@

  const envelopeWhereInput: Prisma.EnvelopeWhereUniqueInput = {
    ...unsafeBuildEnvelopeIdQuery(id, type),
    OR: envelopeOrInput,
  };

  // Final backup validation incase something goes wrong.
  if (
    !envelopeWhereInput.OR ||
    envelopeWhereInput.OR.length < 2 ||
    !userId ||
    !teamId ||
    !team.id ||
    teamId !== team.id
  ) {
    throw new AppError(AppErrorCode.UNAUTHORIZED, {
      message: 'Query not valid',
    });
  }

  // Do not modify this return directly, all adjustments need to be made prior to the above if statement.
  return {
    envelopeWhereInput,
    team,
  };
};
