import { prisma } from '@documenso/prisma';
import type { Prisma, RevalleSupplierPixKey } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  isPixHolderCheckCurrent,
  needsPixHolderCheck,
  PIX_HOLDER_CHECK_REQUIRED_MESSAGE,
  PIX_HOLDER_LEVELS,
  type PixHolderCode,
  type PixHolderLevel,
  pixHolderCode,
  shouldStoreSupplierPixKey,
  supplierCnpjOf,
  supplierPixKeyHint,
} from '../../../revalle/invoice/pix-holder';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { type LoadedInvoiceFile, loadInvoiceFiles } from './invoice-files';

/** v.65: o alerta do titular da chave PIX de uma nota (sem a chave: a frase sai na tela, com a chave que a pessoa vê). */
export type InvoicePixHolder = {
  code: PixHolderCode;
  level: PixHolderLevel;
  /** A aprovação pede "Conferi o titular da chave PIX" (alerta forte, sem conferência desta chave). */
  requiresCheck: boolean;
  checkedAt: Date | null;
  checkedByName: string | null;
};

/** v.65: o que a forma de pagamento da nota ganha (no estado da nota fiscal e na página da nota). */
export type InvoicePixExtras = {
  /** A chave veio da chave aprovada do fornecedor: quem envia não a vê inteira. */
  pixKeyFromSupplier: boolean;
  /** O CNPJ do fornecedor lido da nota (o emitente na chave de acesso). */
  supplierCnpj: string | null;
  supplierName: string | null;
  /** Nulo sem PIX ou sem chave. */
  pixHolder: InvoicePixHolder | null;
  /** A chave aprovada guardada para o fornecedor: só o tipo, os 4 últimos e a data (nunca a chave). */
  supplierPixKey: { hint: string; approvedAt: Date } | null;
};

type PixFileColumns = Pick<
  LoadedInvoiceFile,
  | 'paymentMethod'
  | 'pixKey'
  | 'pixKeyType'
  | 'pixKeyFromSupplier'
  | 'pixHolderCheckedAt'
  | 'pixHolderCheckedByName'
  | 'pixHolderCheckedKey'
  | 'accessKeys'
  | 'supplierName'
>;

/** As chaves guardadas dos fornecedores destas notas (por CNPJ). */
export const loadSupplierPixKeys = async (
  files: Array<Pick<LoadedInvoiceFile, 'accessKeys'>>,
): Promise<Map<string, RevalleSupplierPixKey>> => {
  const cnpjs = [...new Set(files.flatMap((file) => supplierCnpjOf(file.accessKeys) ?? []))];

  if (cnpjs.length === 0) {
    return new Map();
  }

  const rows = await prisma.revalleSupplierPixKey.findMany({ where: { supplierCnpj: { in: cnpjs } } });

  return new Map(rows.map((row) => [row.supplierCnpj, row]));
};

export const pixHolderOf = (file: PixFileColumns): InvoicePixHolder | null => {
  if (file.paymentMethod !== 'PIX' || !file.pixKey || !file.pixKeyType) {
    return null;
  }

  const code = pixHolderCode({
    pixKeyType: file.pixKeyType,
    pixKey: file.pixKey,
    supplierCnpj: supplierCnpjOf(file.accessKeys),
  });
  const isCurrent = isPixHolderCheckCurrent(file);

  return {
    code,
    level: PIX_HOLDER_LEVELS[code],
    requiresCheck: needsPixHolderCheck(file),
    checkedAt: isCurrent ? file.pixHolderCheckedAt : null,
    checkedByName: isCurrent ? file.pixHolderCheckedByName : null,
  };
};

export const pixExtrasOf = (file: PixFileColumns, stored: Map<string, RevalleSupplierPixKey>): InvoicePixExtras => {
  const supplierCnpj = supplierCnpjOf(file.accessKeys);
  const saved = supplierCnpj ? stored.get(supplierCnpj) : undefined;

  return {
    pixKeyFromSupplier: file.pixKeyFromSupplier,
    supplierCnpj,
    supplierName: file.supplierName,
    pixHolder: pixHolderOf(file),
    supplierPixKey: saved
      ? { hint: supplierPixKeyHint(saved.pixKeyType, saved.pixKey), approvedAt: saved.approvedAt }
      : null,
  };
};

/**
 * v.65, para o Financeiro e o admin na página da nota: a chave da nota comparada com a última aprovada para o fornecedor.
 * `differs`: a chave é outra ("chave diferente da última aprovada para este fornecedor").
 */
export const supplierKeyComparison = (
  file: Pick<LoadedInvoiceFile, 'paymentMethod' | 'pixKey' | 'pixKeyType' | 'accessKeys' | 'envelopeItemId'>,
  stored: Map<string, RevalleSupplierPixKey>,
): { hint: string; approvedAt: Date; differs: boolean; isFromThisNote: boolean } | null => {
  const supplierCnpj = supplierCnpjOf(file.accessKeys);
  const saved = supplierCnpj ? stored.get(supplierCnpj) : undefined;

  if (!saved || file.paymentMethod !== 'PIX' || !file.pixKey) {
    return null;
  }

  return {
    hint: supplierPixKeyHint(saved.pixKeyType, saved.pixKey),
    approvedAt: saved.approvedAt,
    differs: saved.pixKey !== file.pixKey,
    isFromThisNote: saved.sourceEnvelopeItemId === file.envelopeItemId,
  };
};

export const PIX_HOLDER_CHECK_REQUIRED_CODE = 'PIX_HOLDER_CHECK_REQUIRED';

/** v.65: a aprovação (ou a correção que aprova) de nota com alerta forte sem "Conferi o titular da chave PIX". */
export const assertPixHolderChecked = (
  file: Parameters<typeof needsPixHolderCheck>[0],
  pixHolderChecked: boolean | undefined,
) => {
  if (needsPixHolderCheck(file) && pixHolderChecked !== true) {
    throw new AppError(PIX_HOLDER_CHECK_REQUIRED_CODE, {
      message: PIX_HOLDER_CHECK_REQUIRED_MESSAGE,
      userMessage: PIX_HOLDER_CHECK_REQUIRED_MESSAGE,
      statusCode: 400,
    });
  }
};

const STATE_CHANGED_MESSAGE = 'A chave PIX desta nota mudou. Atualize a página e tente de novo.';

/**
 * v.65: grava "Conferi o titular da chave PIX" (quem, quando e a chave conferida) e o evento no histórico, na transação
 * da aprovação. Só quando a nota precisa (alerta forte sem conferência desta chave); a gravação é condicionada à chave
 * lida, então a chave trocada no meio não sai conferida.
 */
export const recordPixHolderCheck = async (
  tx: Prisma.TransactionClient,
  {
    envelopeId,
    file,
    document,
    user,
    requestMetadata,
    now,
  }: {
    envelopeId: string;
    file: LoadedInvoiceFile;
    document: { document?: { envelopeItemId: string; title: string; index: number; total: number } };
    user: { id: number; name: string | null; email: string };
    requestMetadata: ApiRequestMetadata;
    now: Date;
  },
) => {
  if (!needsPixHolderCheck(file) || !file.pixKey) {
    return;
  }

  const holder = pixHolderOf(file);
  const { count } = await tx.revalleInvoiceFile.updateMany({
    where: { id: file.id, paymentMethod: 'PIX', pixKey: file.pixKey },
    data: {
      pixHolderCheckedAt: now,
      pixHolderCheckedById: user.id,
      pixHolderCheckedByName: user.name?.trim() || user.email,
      pixHolderCheckedKey: file.pixKey,
    },
  });

  if (count === 0) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: STATE_CHANGED_MESSAGE,
      userMessage: STATE_CHANGED_MESSAGE,
    });
  }

  await tx.documentAuditLog.create({
    data: createDocumentAuditLogData({
      type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PIX_HOLDER_CHECKED,
      envelopeId,
      data: { code: holder?.code === 'PERSON_KEY' ? 'PERSON_KEY' : 'OTHER_CNPJ', ...document },
      user,
      requestMetadata: requestMetadata.requestMetadata,
    }),
  });
};

/**
 * v.65: guarda a chave PIX da nota aprovada como a do fornecedor (a última aprovada vale), na transação da aprovação. Lê
 * a nota de novo (com a conferência que acabou de ser gravada). Nada quando não é PIX, o fornecedor não tem CNPJ ou o
 * alerta é forte sem conferência.
 */
export const storeSupplierPixKey = async (
  tx: Prisma.TransactionClient,
  {
    fileId,
    envelopeId,
    title,
    user,
    now,
  }: {
    fileId: string;
    envelopeId: string;
    title: string;
    user: { id: number; name: string | null; email: string };
    now: Date;
  },
) => {
  const file = await tx.revalleInvoiceFile.findUnique({ where: { id: fileId } });

  if (!file || !shouldStoreSupplierPixKey(file) || !file.pixKey || !file.pixKeyType) {
    return;
  }

  const supplierCnpj = supplierCnpjOf(file.accessKeys);

  if (!supplierCnpj) {
    return;
  }

  const data = {
    supplierName: file.supplierName,
    pixKey: file.pixKey,
    pixKeyType: file.pixKeyType,
    sourceEnvelopeId: envelopeId,
    sourceEnvelopeItemId: file.envelopeItemId,
    sourceTitle: title,
    approvedById: user.id,
    approvedByName: user.name?.trim() || user.email,
    approvedAt: now,
  };

  await tx.revalleSupplierPixKey.upsert({ where: { supplierCnpj }, create: { supplierCnpj, ...data }, update: data });
};

/**
 * v.65: "Corrigir conta ou centro" de um envio com uma nota cria a nova versão já aprovada por quem corrigiu: a mesma
 * conferência do titular da aprovação vale aqui. Antes da correção, só confere a marca (nada é gravado num pedido que
 * pode ser recusado); depois, `recordPixHolderAfterCorrection` grava na nova versão. Com 2+ notas, a nova versão volta a
 * aguardar a aprovação de cada nota, que confere ali.
 */
export const assertPixHolderBeforeCorrection = async ({
  envelopeId,
  envelopeItemId,
  pixHolderChecked,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  pixHolderChecked?: boolean;
}) => {
  const nfs = (await loadInvoiceFiles(envelopeId)).filter((file) => file.kind === 'NF');

  if (nfs.length !== 1 || (envelopeItemId !== undefined && nfs[0].envelopeItemId !== envelopeItemId)) {
    return;
  }

  assertPixHolderChecked(nfs[0], pixHolderChecked);
};

/** v.65: a conferência do titular na nova versão aprovada pela correção (a chave é a mesma da versão corrigida). */
export const recordPixHolderAfterCorrection = async ({
  newEnvelopeId,
  pixHolderChecked,
  user,
  requestMetadata,
}: {
  newEnvelopeId: string;
  pixHolderChecked?: boolean;
  user: { id: number; name: string | null; email: string };
  requestMetadata: ApiRequestMetadata;
}) => {
  if (pixHolderChecked !== true) {
    return;
  }

  const nfs = (await loadInvoiceFiles(newEnvelopeId)).filter((file) => file.kind === 'NF');

  if (nfs.length !== 1 || !needsPixHolderCheck(nfs[0])) {
    return;
  }

  await prisma.$transaction(async (tx) => {
    await recordPixHolderCheck(tx, {
      envelopeId: newEnvelopeId,
      file: nfs[0],
      document: {},
      user,
      requestMetadata,
      now: new Date(),
    });
  });
};

const NO_SUPPLIER_KEY_MESSAGE = 'Este fornecedor não tem chave PIX aprovada.';

/** v.65: a chave guardada do fornecedor desta nota (pelo CNPJ lido da nota, nunca escolhido por quem envia). */
export const findSupplierPixKeyForFile = async (
  file: Pick<LoadedInvoiceFile, 'accessKeys'>,
  db: Prisma.TransactionClient = prisma,
): Promise<RevalleSupplierPixKey> => {
  const supplierCnpj = supplierCnpjOf(file.accessKeys);
  const saved = supplierCnpj ? await db.revalleSupplierPixKey.findUnique({ where: { supplierCnpj } }) : null;

  if (!saved) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: NO_SUPPLIER_KEY_MESSAGE,
      userMessage: NO_SUPPLIER_KEY_MESSAGE,
    });
  }

  return saved;
};

/** v.65, admin: as chaves guardadas, da aprovação mais recente para a mais antiga. A chave sai inteira (só o admin). */
export const listSupplierPixKeys = async () =>
  await prisma.revalleSupplierPixKey.findMany({ orderBy: { approvedAt: 'desc' }, take: 500 });

export const deleteSupplierPixKey = async (id: string): Promise<boolean> => {
  const { count } = await prisma.revalleSupplierPixKey.deleteMany({ where: { id } });

  return count > 0;
};
