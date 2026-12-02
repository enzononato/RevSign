import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { hideAuditLogContent } from '@documenso/lib/server-only/revalle/content/admin-document'; // REVALLE: v.33
import type { FindResultResponse } from '@documenso/lib/types/search-params';
import { parseDocumentAuditLogData } from '@documenso/lib/utils/document-audit-logs';
import { unsafeBuildEnvelopeIdQuery } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, type Prisma } from '@prisma/client';

import { adminProcedure } from '../trpc';
import {
  ZFindDocumentAuditLogsRequestSchema,
  ZFindDocumentAuditLogsResponseSchema,
} from './find-document-audit-logs.types';

export const findDocumentAuditLogsRoute = adminProcedure
  .input(ZFindDocumentAuditLogsRequestSchema)
  .output(ZFindDocumentAuditLogsResponseSchema)
  .query(async ({ input, ctx }) => {
    const {
      envelopeId,
      recipientId,
      page = 1,
      perPage = 50,
      orderByColumn = 'createdAt',
      orderByDirection = 'desc',
    } = input;

    const envelope = await prisma.envelope.findFirst({
      where: unsafeBuildEnvelopeIdQuery(
        {
          type: 'envelopeId',
          id: envelopeId,
        },
        EnvelopeType.DOCUMENT,
      ),
    });

    if (!envelope) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'Envelope not found',
      });
    }

    const whereClause: Prisma.DocumentAuditLogWhereInput = {
      envelopeId: envelope.id,
    };

    if (recipientId !== undefined) {
      whereClause.data = {
        path: ['recipientId'],
        equals: recipientId,
      };
    }

    const [data, count] = await Promise.all([
      prisma.documentAuditLog.findMany({
        where: whereClause,
        skip: Math.max(page - 1, 0) * perPage,
        take: perPage,
        orderBy: {
          [orderByColumn]: orderByDirection,
        },
      }),
      prisma.documentAuditLog.count({
        where: whereClause,
      }),
    ]);

    // REVALLE: (v.33) o que cada um escreveu ou desenhou no documento é conteúdo: sai do histórico de quem não o vê.
    const parsedData = await hideAuditLogContent({
      userId: ctx.user.id,
      envelope,
      auditLogs: data.map((auditLog) => parseDocumentAuditLogData(auditLog)),
      view: 'ADMIN',
    });

    return {
      data: parsedData,
      count,
      currentPage: Math.max(page, 1),
      perPage,
      totalPages: Math.ceil(count / perPage),
    } satisfies FindResultResponse<typeof parsedData>;
  });
