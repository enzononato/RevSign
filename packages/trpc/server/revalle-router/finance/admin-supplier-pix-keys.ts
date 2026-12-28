import { formatPixKey } from '@documenso/lib/revalle/invoice/pix-key';
import { deleteSupplierPixKey, listSupplierPixKeys } from '@documenso/lib/server-only/revalle/invoice/supplier-pix';
import { logger } from '@documenso/lib/utils/logger';

import { financeAdminProcedure } from './admin-procedure';
import {
  ZAdminDeleteSupplierPixKeyRequestSchema,
  ZAdminDeleteSupplierPixKeyResponseSchema,
  ZAdminSupplierPixKeysRequestSchema,
  ZAdminSupplierPixKeysResponseSchema,
} from './admin-supplier-pix-keys.types';

/** v.65, admin: as chaves PIX guardadas por fornecedor (a última aprovada pelo Financeiro para cada CNPJ). */
export const adminSupplierPixKeysRoute = financeAdminProcedure
  .input(ZAdminSupplierPixKeysRequestSchema)
  .output(ZAdminSupplierPixKeysResponseSchema)
  .query(async () => {
    const rows = await listSupplierPixKeys();

    return {
      keys: rows.map((row) => ({
        id: row.id,
        supplierCnpj: row.supplierCnpj,
        supplierName: row.supplierName,
        pixKey: formatPixKey(row.pixKeyType, row.pixKey),
        pixKeyType: row.pixKeyType,
        sourceEnvelopeId: row.sourceEnvelopeId,
        sourceTitle: row.sourceTitle,
        approvedByName: row.approvedByName,
        approvedAt: row.approvedAt,
      })),
    };
  });

/** v.65, admin: apaga a chave guardada de um fornecedor (as notas já enviadas não mudam). */
export const adminDeleteSupplierPixKeyRoute = financeAdminProcedure
  .input(ZAdminDeleteSupplierPixKeyRequestSchema)
  .output(ZAdminDeleteSupplierPixKeyResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const deleted = await deleteSupplierPixKey(input.id);

    logger.info({ msg: 'revalle.supplier-pix-key.deleted', id: input.id, deleted, userId: ctx.user.id });

    return { deleted };
  });
