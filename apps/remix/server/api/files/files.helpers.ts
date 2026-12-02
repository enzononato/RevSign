import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { verifyEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/verify-embedding-presign-token';
import { generatePartialSignedPdf } from '@documenso/lib/server-only/pdf/generate-partial-signed-pdf';
import { recordContentEvent } from '@documenso/lib/server-only/revalle/content/log'; // REVALLE: v.33
import { isContentRestrictedAdmin } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
import { loadRevalleStamps } from '@documenso/lib/server-only/revalle/proof/load-stamps'; // REVALLE:
import { getRevalleEnvelopeAccess } from '@documenso/lib/server-only/revalle/visibility/own-only'; // REVALLE:
import { getTeamById } from '@documenso/lib/server-only/team/get-team';
import { sha256 } from '@documenso/lib/universal/crypto';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata'; // REVALLE: v.33
import { getFileServerSide } from '@documenso/lib/universal/upload/get-file.server';
import { prisma } from '@documenso/prisma';
import {
  type DocumentDataType,
  DocumentStatus,
  type EnvelopeType,
  EnvelopeType as EnvelopeTypeEnum,
  type RecipientRole,
  type SigningStatus,
  type TemplateType,
  TemplateType as TemplateTypeEnum,
} from '@prisma/client';
import contentDisposition from 'content-disposition';
import type { Context } from 'hono';
import { match } from 'ts-pattern';

import type { HonoEnv } from '../../router';

type DocumentDataInput = {
  type: DocumentDataType;
  data: string;
  initialData: string;
};

export const resolveFileUploadUserId = async (c: Context<HonoEnv>): Promise<number | null> => {
  const session = await getOptionalNonEmbedSession(c);

  if (session.user?.id) {
    return session.user.id;
  }

  const authorizationHeader = c.req.header('authorization');

  const [bearerToken] = (authorizationHeader || '').split('Bearer ').filter((part) => part.length > 0);

  const queryToken = c.req.query('token');
  const presignToken = bearerToken || queryToken;

  if (!presignToken) {
    return null;
  }

  const verifiedToken = await verifyEmbeddingPresignToken({ token: presignToken }).catch(() => undefined);

  return verifiedToken?.userId ?? null;
};

type EnvelopeForPendingDownload = {
  id: string;
  status: DocumentStatus;
  internalVersion: number;
  recipients: Array<{
    role: RecipientRole;
    signingStatus: SigningStatus;
  }>;
};

/**
 * Options shape varies by `version`:
 * - `signed` / `original`: serves stored bytes; only needs envelope `status` for cache headers.
 * - `pending`: generates a fresh PDF with currently-inserted fields burned in; needs the
 *   full envelope (id, status, internalVersion, recipients) plus envelopeItemId to query fields.
 */
type HandleEnvelopeItemFileRequestOptions = {
  title: string;
  documentData: DocumentDataInput;
  isDownload: boolean;
  context: Context<HonoEnv>;
} & (
  | {
      version: 'signed' | 'original';
      status: DocumentStatus;
    }
  | {
      version: 'pending';
      envelopeItemId: string;
      envelope: EnvelopeForPendingDownload;
    }
);

/**
 * Single entry point for envelope item file requests (view and download).
 *
 * Dispatches on `version`:
 * - `signed` / `original`: returns the stored PDF bytes as-is.
 * - `pending`: generates an on-demand PDF with all currently-inserted fields burned in.
 */
export const handleEnvelopeItemFileRequest = async (options: HandleEnvelopeItemFileRequestOptions) => {
  if (options.version === 'pending') {
    return handlePendingFileRequest(options);
  }

  return handleStaticFileRequest(options);
};

type StaticFileRequestOptions = Extract<HandleEnvelopeItemFileRequestOptions, { version: 'signed' | 'original' }>;

const handleStaticFileRequest = async ({
  title,
  status,
  documentData,
  version,
  isDownload,
  context: c,
}: StaticFileRequestOptions) => {
  const documentDataToUse = version === 'signed' ? documentData.data : documentData.initialData;

  const etag = Buffer.from(sha256(documentDataToUse)).toString('hex');

  if (c.req.header('If-None-Match') === etag && !isDownload) {
    return c.body(null, 304);
  }

  const file = await getFileServerSide({
    type: documentData.type,
    data: documentDataToUse,
  }).catch((error) => {
    console.error(error);

    return null;
  });

  if (!file) {
    return c.json({ error: 'File not found' }, 404);
  }

  c.header('Content-Type', 'application/pdf');
  c.header('ETag', etag);

  if (!isDownload) {
    if (status === DocumentStatus.COMPLETED) {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      c.header('Cache-Control', 'public, max-age=0, must-revalidate');
    }
  }

  if (isDownload) {
    // Generate filename following the pattern from envelope-download-dialog.tsx
    const baseTitle = title.replace(/\.pdf$/, '');
    const suffix = version === 'signed' ? '_signed.pdf' : '.pdf';
    const filename = `${baseTitle}${suffix}`;

    c.header('Content-Disposition', contentDisposition(filename));

    // For downloads, prevent caching to ensure fresh data
    c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
    c.header('Pragma', 'no-cache');
    c.header('Expires', '0');
  }

  return c.body(file);
};

type PendingFileRequestOptions = Extract<HandleEnvelopeItemFileRequestOptions, { version: 'pending' }>;

const handlePendingFileRequest = async ({
  title,
  envelopeItemId,
  envelope,
  documentData,
  context: c,
}: PendingFileRequestOptions) => {
  if (envelope.status !== DocumentStatus.PENDING) {
    const errorCode = match(envelope.status)
      .with(DocumentStatus.DRAFT, () => AppErrorCode.ENVELOPE_DRAFT)
      .with(DocumentStatus.COMPLETED, () => AppErrorCode.ENVELOPE_COMPLETED)
      .with(DocumentStatus.REJECTED, () => AppErrorCode.ENVELOPE_REJECTED)
      .otherwise(() => AppErrorCode.INVALID_REQUEST);

    throw new AppError(errorCode, {
      message: `Envelope ${envelope.id} must be pending to download a partially signed PDF`,
      statusCode: 400,
    });
  }

  if (envelope.internalVersion !== 2) {
    throw new AppError(AppErrorCode.ENVELOPE_LEGACY, {
      message: `Envelope ${envelope.id} is a legacy envelope and does not support partially signed PDF downloads`,
      statusCode: 400,
    });
  }

  const fields = await prisma.field.findMany({
    where: {
      envelopeItemId,
      inserted: true,
    },
    include: {
      signature: true,
    },
    orderBy: {
      id: 'asc',
    },
  });

  // REVALLE: carimbo de quem já concluiu; entra no ETag porque a prova nasce na conclusão, mesmo sem mudar campos
  const revalleStamps = await loadRevalleStamps(envelope.id);

  const etag = Buffer.from(
    sha256(
      JSON.stringify({
        revalleStamps: [...revalleStamps.entries()],
        envelopeStatus: envelope.status,
        fields: fields.map((field) => ({
          id: field.id,
          customText: field.customText,
          signatureId: field.signature?.id ?? null,
          signatureCreated: field.signature?.created ?? null,
        })),
      }),
    ),
  ).toString('hex');

  if (c.req.header('If-None-Match') === etag) {
    c.header('ETag', etag);
    c.header('Cache-Control', 'no-store, private');

    return c.body(null, 304);
  }

  const file = await getFileServerSide({
    type: documentData.type,
    data: documentData.initialData,
  }).catch((error) => {
    console.error(error);

    return null;
  });

  if (!file) {
    return c.json({ error: 'File not found' }, 404);
  }

  const pdf = await generatePartialSignedPdf({
    pdfData: file,
    fields,
    revalleStamps, // REVALLE:
  });

  c.get('logger').info({
    source: 'pendingPdfDownload',
    envelopeId: envelope.id,
    envelopeItemId,
    insertedFieldCount: fields.length,
    etag,
  });

  c.header('Content-Type', 'application/pdf');
  c.header('Cache-Control', 'no-store, private');
  c.header('ETag', etag);

  const baseTitle = title.replace(/\.pdf$/i, '');
  const filename = `${baseTitle}_pending.pdf`;

  c.header('Content-Disposition', contentDisposition(filename));

  return c.body(pdf);
};

type CheckEnvelopeFileAccessOptions = {
  userId: number;
  envelopeId: string; // REVALLE: "ver só o que enviou ou recebeu" (v.26)
  teamId: number;
  envelopeType: EnvelopeType;
  templateType: TemplateType;
  revalleContent: RevalleContentAccessInput; // REVALLE: v.33
};

/** REVALLE (v.33): o arquivo pedido, para o registro de quem só o alcança pela permissão de ver o conteúdo. */
type RevalleContentAccessInput = { context: Context<HonoEnv>; envelopeItemId: string; kind: 'VIEW' | 'DOWNLOAD' };

/**
 * REVALLE (v.33): `PERMISSION` é o admin que só passa pela permissão de ver o conteúdo (a abertura já ficou registrada);
 * a resposta dele não pode ficar no cache do navegador, senão a próxima abertura não chegaria aqui.
 */
export type RevalleFileAccess = false | 'REGULAR' | 'PERMISSION';

export const withRevalleNoStore = (response: Response, access: RevalleFileAccess): Response => {
  if (access === 'PERMISSION') {
    response.headers.set('Cache-Control', 'private, no-store');
  }

  return response;
};

/** REVALLE (v.33): o admin sem a permissão recebe 403 em toda rota de conteúdo, exista ou não o documento. */
export const revalleDeniedStatus = async <T extends 403 | 404>(userId: number, status: T): Promise<T | 403> =>
  (await isContentRestrictedAdmin(userId)) ? 403 : status;

/**
 * Check whether a user has access to an envelope's file.
 *
 * First checks team membership. If that fails and the envelope is an
 * ORGANISATION template (not a document), falls back to checking whether
 * the user belongs to any team in the same organisation.
 */
export const checkEnvelopeFileAccess = async ({
  userId,
  envelopeId, // REVALLE:
  teamId,
  envelopeType,
  templateType,
  revalleContent, // REVALLE: v.33
}: CheckEnvelopeFileAccessOptions): Promise<RevalleFileAccess> => {
  // REVALLE: quem é só Membro do time do documento não tira o arquivo do documento do colega (v.27, pelo papel no time;
  // Gerente, Administrador do time e, na v.33, o admin com a permissão de ver o conteúdo não são limitados).
  const revalleAccess = await getRevalleEnvelopeAccess({ userId, envelopeId, teamId });

  if (revalleAccess === 'DENIED') {
    return false;
  }

  const team = await getTeamById({ userId, teamId }).catch(() => null);

  if (team) {
    // REVALLE: (v.33) só pela permissão: registra antes de ler o arquivo; se não gravar, lança e nada sai.
    if (revalleAccess === 'PERMISSION') {
      const { context, envelopeItemId, kind } = revalleContent;

      await recordContentEvent({
        kind,
        actorId: userId,
        envelopeId,
        envelopeItemId,
        requestMetadata: extractRequestMetadata(context.req.raw),
      });
    }

    return revalleAccess;
  }

  if (envelopeType === EnvelopeTypeEnum.TEMPLATE && templateType === TemplateTypeEnum.ORGANISATION) {
    const orgAccess = await prisma.team.findFirst({
      where: {
        id: teamId,
        organisation: {
          teams: {
            some: {
              teamGroups: {
                some: {
                  organisationGroup: {
                    organisationGroupMembers: {
                      some: {
                        organisationMember: { userId },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      select: { id: true },
    });

    return orgAccess !== null ? 'REGULAR' : false; // REVALLE: v.33, o tipo do acesso
  }

  return false;
};
