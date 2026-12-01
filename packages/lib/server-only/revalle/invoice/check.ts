import { createHash } from 'node:crypto';
import { prisma } from '@documenso/prisma';
import {
  Prisma,
  RevalleInvoiceCheckStatus,
  RevalleInvoiceFileKind,
  RevalleReceitaCheckResult,
  type RevalleReceitaProblemReason,
  RevalleSuggestionStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { jobs } from '../../../jobs/client';
import {
  accessKeyCnpj,
  buildInvoiceCheckItems,
  type CnpjLookup,
  type InvoiceCheckItem,
  invoiceCheckStatus,
  isCnpjLookupEnabled,
  isPersonIssuer,
  parseCnpjLookupResponse,
  parseCompanyCnpjs,
  readStoredCheckItems,
} from '../../../revalle/invoice/invoice-check';
import { invoicePositions } from '../../../revalle/invoice/invoice-files';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { env } from '../../../utils/env';
import { logger } from '../../../utils/logger';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { assertRateLimit } from '../../rate-limit/rate-limit-middleware';
import { loadEnvelopeFile, readFilesContent } from './envelope-files';
import { loadInvoiceFiles, resolveInvoiceFile } from './invoice-files';

/**
 * v.29: conferência da nota (nível 1, automática) e "Conferir na Receita" (nível 2, marcada por quem conferiu).
 *
 * A automática roda num job (`internal.revalle-invoice-check`), uma por nota, quando a nota é classificada ou lida pela IA
 * (`ensureInvoiceChecks`, sem Gemini novo), e fica gravada em `RevalleInvoiceCheck` com a chave do que entrou nela
 * (`inputKey`): mudou o arquivo, o que a IA leu ou a lista de CNPJs da Revalle, ela é refeita. A consulta do CNPJ do
 * emitente (BrasilAPI, pública e gratuita) é só de CNPJ de empresa (o da chave), com 5 s de limite, no máximo 2 ao mesmo
 * tempo, cache de 7 dias (1 dia para "não encontrado"). Sem resposta, a conferência fica incompleta e a consulta é tentada
 * de novo depois de 1 hora, até o teto de disparos. Os logs só levam códigos.
 */

const DEFAULT_CNPJ_LOOKUP_URL = 'https://brasilapi.com.br/api/cnpj/v1';

export const CNPJ_LOOKUP_TIMEOUT_MS = 5_000;
export const CNPJ_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// A base aberta da Receita demora a trazer empresa recém-aberta: o "não encontrado" vale menos tempo.
export const CNPJ_NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;

/** Conferência PENDING há mais que isso (job perdido) é disparada de novo. */
const CHECK_STALE_MS = 2 * 60 * 1000;

/** Consulta do CNPJ sem resposta: nova tentativa automática depois disso. */
export const LOOKUP_RETRY_AFTER_MS = 60 * 60 * 1000;

/**
 * Teto de disparos automáticos para o mesmo `inputKey` (o primeiro + os de PENDING esquecido + as novas tentativas da
 * consulta). Depois dele, só o "Conferir de novo"; um PENDING que chega ao teto vira incompleta.
 */
export const MAX_CHECK_ATTEMPTS = 6;

// Um envio com 20 notas de 20 fornecedores dispararia 20 consultas juntas e levaria 429.
const MAX_PARALLEL_LOOKUPS = 2;
let activeLookups = 0;
const lookupQueue: Array<() => void> = [];

const withLookupSlot = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (activeLookups >= MAX_PARALLEL_LOOKUPS) {
    // A vaga é passada direto por quem termina (o contador não cai no meio).
    await new Promise<void>((resolve) => lookupQueue.push(resolve));
  } else {
    activeLookups += 1;
  }

  try {
    return await fn();
  } finally {
    const next = lookupQueue.shift();

    if (next) {
      next();
    } else {
      activeLookups -= 1;
    }
  }
};

/** Muda quando as regras mudam: toda conferência gravada é refeita na próxima vez que a nota é vista. */
const CHECK_RULES_VERSION = 'v1';

const recheckRateLimit = createRateLimit({ action: 'revalle.invoice-recheck', max: 60, window: '1h' });

export const getCompanyCnpjs = () => parseCompanyCnpjs(env('NEXT_PRIVATE_REVALLE_COMPANY_CNPJS'));

export const getCnpjLookupConfig = () => ({
  enabled: isCnpjLookupEnabled(env('NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP')),
  baseUrl: (env('NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL')?.trim() || DEFAULT_CNPJ_LOOKUP_URL).replace(/\/+$/, ''),
});

type CheckSource = {
  fileSha256: string | null;
  accessKeys: string[];
  invoiceNumber: string | null;
  supplierName: string | null;
};

/** O que entrou na conferência: outro valor = refazer. */
export const invoiceCheckInputKey = (file: CheckSource) => {
  const { enabled } = getCnpjLookupConfig();

  return createHash('sha256')
    .update(
      JSON.stringify([
        CHECK_RULES_VERSION,
        file.fileSha256,
        file.accessKeys,
        file.invoiceNumber,
        file.supplierName,
        getCompanyCnpjs(),
        enabled,
      ]),
    )
    .digest('hex');
};

const logLookup = (result: 'UNAVAILABLE' | 'NOT_FOUND', statusCode?: number) => {
  // Nunca o CNPJ nem o corpo da resposta: só o resultado e o código HTTP.
  logger.warn({ msg: 'revalle.invoice.cnpj-lookup', result, statusCode });
};

/**
 * A situação do CNPJ do emitente na Receita: cache de 7 dias; sem cache, a consulta pública. Nunca lança: falha ou
 * demora = `UNAVAILABLE` (não fica no cache). `NOT_FOUND` (404) fica no cache como os encontrados.
 */
export const lookupIssuerCnpj = async (cnpj: string, { bypassCache = false } = {}): Promise<CnpjLookup> => {
  const { enabled, baseUrl } = getCnpjLookupConfig();

  if (!enabled) {
    return { status: 'DISABLED' };
  }

  if (!/^\d{14}$/.test(cnpj)) {
    return { status: 'UNAVAILABLE' };
  }

  const toLookup = (row: {
    found: boolean;
    legalName: string | null;
    tradeName: string | null;
    situation: string | null;
  }) =>
    row.found
      ? { status: 'FOUND' as const, legalName: row.legalName, tradeName: row.tradeName, situation: row.situation }
      : { status: 'NOT_FOUND' as const };

  if (!bypassCache) {
    const cached = await prisma.revalleCnpjCache.findUnique({ where: { cnpj } }).catch(() => null);

    const ttl = cached?.found ? CNPJ_CACHE_TTL_MS : CNPJ_NOT_FOUND_TTL_MS;

    if (cached && Date.now() - cached.fetchedAt.getTime() < ttl) {
      return toLookup(cached);
    }
  }

  let row: { found: boolean; legalName: string | null; tradeName: string | null; situation: string | null };

  try {
    const response = await withLookupSlot(
      async () =>
        await fetch(`${baseUrl}/${cnpj}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(CNPJ_LOOKUP_TIMEOUT_MS),
          redirect: 'error',
        }),
    );

    if (response.status === 404) {
      logLookup('NOT_FOUND', 404);
      row = { found: false, legalName: null, tradeName: null, situation: null };
    } else if (!response.ok) {
      logLookup('UNAVAILABLE', response.status);

      return { status: 'UNAVAILABLE' };
    } else {
      const parsed = parseCnpjLookupResponse(await response.json());

      if (!parsed) {
        logLookup('UNAVAILABLE', response.status);

        return { status: 'UNAVAILABLE' };
      }

      row = { found: true, ...parsed };
    }
  } catch {
    logLookup('UNAVAILABLE');

    return { status: 'UNAVAILABLE' };
  }

  await prisma.revalleCnpjCache
    .upsert({ where: { cnpj }, create: { cnpj, ...row }, update: { ...row, fetchedAt: new Date() } })
    .catch(() => undefined);

  return toLookup(row);
};

/**
 * Faz a conferência de uma nota e grava, se o que entrou nela ainda é o atual (`inputKey`). Lê o texto do arquivo (até 5
 * páginas) para achar o CNPJ da Revalle. Nunca lança: o job não é repetido e a tela não trava.
 */
export const runInvoiceCheck = async ({
  invoiceFileId,
  inputKey,
  bypassCache = false,
}: {
  invoiceFileId: string;
  inputKey: string;
  bypassCache?: boolean;
}): Promise<boolean> => {
  try {
    const file = await prisma.revalleInvoiceFile.findUnique({ where: { id: invoiceFileId } });

    if (!file || file.kind !== RevalleInvoiceFileKind.NF || invoiceCheckInputKey(file) !== inputKey) {
      return false;
    }

    const current = await loadEnvelopeFile(file.envelopeItemId).catch(() => null);

    if (!current || current.sha256 !== file.fileSha256) {
      return false;
    }

    const [content] = await readFilesContent([current]);
    const key = file.accessKeys.find((candidate) => /^\d{44}$/.test(candidate));
    const cnpj = key ? accessKeyCnpj(key) : null;
    const issuer: CnpjLookup = !cnpj
      ? { status: 'UNAVAILABLE' }
      : isPersonIssuer(cnpj)
        ? { status: 'PERSON' }
        : await lookupIssuerCnpj(cnpj, { bypassCache });

    const items = buildInvoiceCheckItems({
      accessKeys: file.accessKeys,
      invoiceNumber: file.invoiceNumber,
      supplierName: file.supplierName,
      pages: content.isSparse ? [] : content.pages,
      isSparse: content.isSparse,
      companyCnpjs: getCompanyCnpjs(),
      issuer,
    });

    const { count } = await prisma.revalleInvoiceCheck.updateMany({
      where: { invoiceFileId, inputKey },
      data: {
        status: invoiceCheckStatus(items),
        items: items as unknown as Prisma.InputJsonValue,
        checkedAt: new Date(),
        lookupFailed: Boolean(cnpj) && issuer.status === 'UNAVAILABLE',
      },
    });

    return count > 0;
  } catch (error) {
    logger.error({
      msg: 'revalle.invoice.check.failed',
      errorName: error instanceof Error ? error.name : 'unknown',
    });

    return false;
  }
};

type CheckRow = {
  inputKey: string;
  status: RevalleInvoiceCheckStatus;
  updatedAt: Date;
  checkedAt: Date | null;
  attempts: number;
  lookupFailed: boolean;
};

/**
 * O que fazer com a conferência de uma nota: nova (sem linha ou outro `inputKey`), de novo (PENDING esquecido, ou a
 * consulta do CNPJ sem resposta há mais de 1 hora, até o teto), encerrar (PENDING esquecido no teto) ou nada. Cada ação
 * grava condicionada ao que foi lido: de vários pedidos ao mesmo tempo, só um dispara o job.
 */
const claimCheck = async ({
  invoiceFileId,
  envelopeId,
  inputKey,
  check,
}: {
  invoiceFileId: string;
  envelopeId: string;
  inputKey: string;
  check: CheckRow | null;
}): Promise<boolean> => {
  const now = Date.now();

  if (!check) {
    return (
      (
        await prisma.revalleInvoiceCheck.createMany({
          data: [{ invoiceFileId, envelopeId, inputKey, attempts: 1 }],
          skipDuplicates: true,
        })
      ).count > 0
    );
  }

  const fresh = {
    status: RevalleInvoiceCheckStatus.PENDING,
    items: Prisma.DbNull,
    checkedAt: null,
    lookupFailed: false,
  };

  if (check.inputKey !== inputKey) {
    const { count } = await prisma.revalleInvoiceCheck.updateMany({
      where: { invoiceFileId, inputKey: check.inputKey, updatedAt: check.updatedAt },
      data: { ...fresh, inputKey, attempts: 1 },
    });

    return count > 0;
  }

  const isStalePending =
    check.status === RevalleInvoiceCheckStatus.PENDING && now - check.updatedAt.getTime() >= CHECK_STALE_MS;
  const isLookupRetry =
    check.status !== RevalleInvoiceCheckStatus.PENDING &&
    check.lookupFailed &&
    check.checkedAt !== null &&
    now - check.checkedAt.getTime() >= LOOKUP_RETRY_AFTER_MS;

  if (!isStalePending && !isLookupRetry) {
    return false;
  }

  const where = { invoiceFileId, inputKey, updatedAt: check.updatedAt, attempts: check.attempts };

  if (check.attempts >= MAX_CHECK_ATTEMPTS) {
    // O job não termina (arquivo ilegível, fila fora do ar): a nota sai de "Conferindo…" como incompleta.
    if (isStalePending) {
      await prisma.revalleInvoiceCheck.updateMany({
        where,
        data: { status: RevalleInvoiceCheckStatus.INCOMPLETE, checkedAt: new Date() },
      });
    }

    return false;
  }

  // A nova tentativa da consulta mantém o resultado de agora na tela até o job gravar o novo.
  const { count } = await prisma.revalleInvoiceCheck.updateMany({
    where,
    data: { attempts: check.attempts + 1, ...(isStalePending ? {} : { checkedAt: new Date() }) },
  });

  return count > 0;
};

/**
 * Prepara a conferência de cada nota do envio que ainda não tem uma em dia e dispara o job dela (`claimCheck`). A nota
 * com a leitura da IA em andamento espera (a leitura chama de novo ao terminar). Nunca lança.
 */
export const ensureInvoiceChecks = async (envelopeId: string): Promise<void> => {
  try {
    const files = await prisma.revalleInvoiceFile.findMany({
      where: {
        envelopeId,
        kind: RevalleInvoiceFileKind.NF,
        suggestionStatus: { not: RevalleSuggestionStatus.PENDING },
      },
      select: {
        id: true,
        fileSha256: true,
        accessKeys: true,
        invoiceNumber: true,
        supplierName: true,
        check: {
          select: {
            inputKey: true,
            status: true,
            updatedAt: true,
            checkedAt: true,
            attempts: true,
            lookupFailed: true,
          },
        },
      },
    });

    for (const file of files) {
      const inputKey = invoiceCheckInputKey(file);
      const claimed = await claimCheck({ invoiceFileId: file.id, envelopeId, inputKey, check: file.check });

      if (claimed) {
        // Sem o job (fila fora do ar), a linha fica PENDING e é disparada de novo depois de 2 minutos.
        await jobs
          .triggerJob({ name: 'internal.revalle-invoice-check', payload: { invoiceFileId: file.id, inputKey } })
          .catch(() => logger.warn({ msg: 'revalle.invoice.check.trigger-failed' }));
      }
    }
  } catch (error) {
    logger.error({
      msg: 'revalle.invoice.check.ensure-failed',
      errorName: error instanceof Error ? error.name : 'unknown',
    });
  }
};

/**
 * "Conferir de novo" (Financeiro, Contabilidade ou admin; a rota confere o perfil e o escopo): refaz a conferência da nota
 * agora, consultando o CNPJ de novo (sem o cache). Limite de 60 por pessoa por hora.
 */
export const recheckInvoice = async ({
  envelopeId,
  envelopeItemId,
  userId,
  ipAddress,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  userId: number;
  ipAddress?: string | null;
}) => {
  const limit = await recheckRateLimit.check({ ip: ipAddress ?? 'unknown', identifier: `user:${userId}` });

  assertRateLimit(limit);

  const file = await resolveInvoiceFile({ envelopeId, envelopeItemId });

  if (file.suggestionStatus === RevalleSuggestionStatus.PENDING) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'A leitura da nota ainda está em andamento. Tente de novo em instantes.',
      userMessage: 'A leitura da nota ainda está em andamento. Tente de novo em instantes.',
    });
  }

  const inputKey = invoiceCheckInputKey(file);

  await prisma.revalleInvoiceCheck.upsert({
    where: { invoiceFileId: file.id },
    create: { invoiceFileId: file.id, envelopeId, inputKey },
    // O "Conferir de novo" recomeça a contagem das tentativas automáticas.
    update: {
      inputKey,
      status: RevalleInvoiceCheckStatus.PENDING,
      items: Prisma.DbNull,
      checkedAt: null,
      attempts: 0,
      lookupFailed: false,
    },
  });

  const done = await runInvoiceCheck({ invoiceFileId: file.id, inputKey, bypassCache: true });

  return { done };
};

export type ReceitaMarkUser = { id: number; name: string | null; email: string };

/**
 * Marca o resultado de "Conferir na Receita" (Financeiro, Contabilidade ou admin; a rota confere). Grava no histórico
 * (refazer não apaga a anterior), na linha da conferência (a última vale para a lista e a página) e no histórico do
 * documento (`REVALLE_INVOICE_RECEITA_CHECKED`, fora do PDF). Não mexe na aprovação.
 */
export const markReceitaCheck = async ({
  envelopeId,
  envelopeItemId,
  result,
  reason,
  note,
  user,
  requestMetadata,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  result: RevalleReceitaCheckResult;
  reason: RevalleReceitaProblemReason | null;
  note: string | null;
  user: ReceitaMarkUser;
  requestMetadata: ApiRequestMetadata;
}) => {
  const file = await resolveInvoiceFile({ envelopeId, envelopeItemId });
  const isProblem = result === RevalleReceitaCheckResult.PROBLEM;
  const cleanReason = isProblem ? reason : null;
  const cleanNote = note?.trim() || null;

  if (isProblem && !cleanReason) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Escolha o motivo do problema.',
      userMessage: 'Escolha o motivo do problema.',
    });
  }

  if (cleanReason === 'OTHER' && !cleanNote) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Escreva o motivo.',
      userMessage: 'Escreva o motivo.',
    });
  }

  const checkedByName = user.name?.trim() || user.email;
  const now = new Date();
  const position = invoicePositions(await loadInvoiceFiles(envelopeId)).get(file.id);
  // Fase 9: o arquivo da nota no evento só com 2+ notas (o mesmo que `invoiceAuditDocument`).
  const document =
    position && position.total > 1
      ? {
          document: {
            envelopeItemId: file.envelopeItemId,
            title: file.title,
            index: position.index,
            total: position.total,
          },
        }
      : {};

  await prisma.$transaction(async (tx) => {
    await tx.revalleInvoiceReceitaCheck.create({
      data: {
        invoiceFileId: file.id,
        envelopeId,
        result,
        reason: cleanReason,
        note: cleanNote,
        checkedById: user.id,
        checkedByName,
        createdAt: now,
      },
    });

    const receita = {
      receitaResult: result,
      receitaReason: cleanReason,
      receitaNote: cleanNote,
      receitaCheckedById: user.id,
      receitaCheckedByName: checkedByName,
      receitaCheckedAt: now,
    };

    // Sem conferência automática ainda (job na fila): a linha nasce PENDING com uma chave vazia, e o próximo
    // `ensureInvoiceChecks` a refaz sem apagar a marcação.
    await tx.revalleInvoiceCheck.upsert({
      where: { invoiceFileId: file.id },
      create: { invoiceFileId: file.id, envelopeId, inputKey: '', ...receita },
      update: receita,
    });

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_RECEITA_CHECKED,
        envelopeId,
        data: {
          result,
          reason: cleanReason,
          note: cleanNote,
          ...document,
        },
        user,
        requestMetadata: requestMetadata.requestMetadata,
      }),
    });
  });
};

export type StoredInvoiceCheck = {
  status: RevalleInvoiceCheckStatus;
  items: InvoiceCheckItem[];
  checkedAt: Date | null;
  receita: {
    result: RevalleReceitaCheckResult;
    reason: RevalleReceitaProblemReason | null;
    note: string | null;
    checkedByName: string | null;
    checkedAt: Date | null;
  } | null;
};

/** As conferências gravadas das notas (chave = id da linha do arquivo). */
export const loadInvoiceChecks = async (invoiceFileIds: string[]): Promise<Map<string, StoredInvoiceCheck>> => {
  if (invoiceFileIds.length === 0) {
    return new Map();
  }

  const rows = await prisma.revalleInvoiceCheck.findMany({ where: { invoiceFileId: { in: invoiceFileIds } } });

  return new Map(
    rows.map((row) => [
      row.invoiceFileId,
      {
        status: row.status,
        items: readStoredCheckItems(row.items),
        checkedAt: row.checkedAt,
        receita: row.receitaResult
          ? {
              result: row.receitaResult,
              reason: row.receitaReason,
              note: row.receitaNote,
              checkedByName: row.receitaCheckedByName,
              checkedAt: row.receitaCheckedAt,
            }
          : null,
      },
    ]),
  );
};

export type ReceitaHistoryEntry = {
  result: RevalleReceitaCheckResult;
  reason: RevalleReceitaProblemReason | null;
  note: string | null;
  checkedByName: string;
  createdAt: Date;
};

/** O histórico de "Conferir na Receita" das notas, mais recente primeiro (chave = id da linha do arquivo). */
export const loadReceitaHistory = async (invoiceFileIds: string[]): Promise<Map<string, ReceitaHistoryEntry[]>> => {
  const byFile = new Map<string, ReceitaHistoryEntry[]>();

  if (invoiceFileIds.length === 0) {
    return byFile;
  }

  const rows = await prisma.revalleInvoiceReceitaCheck.findMany({
    where: { invoiceFileId: { in: invoiceFileIds } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { invoiceFileId: true, result: true, reason: true, note: true, checkedByName: true, createdAt: true },
  });

  for (const { invoiceFileId, ...row } of rows) {
    byFile.set(invoiceFileId, [...(byFile.get(invoiceFileId) ?? []), row]);
  }

  return byFile;
};
