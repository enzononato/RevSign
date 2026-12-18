import { findInvoiceUnitOptions } from '@documenso/lib/server-only/revalle/invoice/unit-filter';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';

import { authenticatedProcedure } from '../../trpc';
import { ZInvoiceUnitOptionsResponseSchema } from './unit-options.types';

/** v.50: as opções do filtro "Revenda" da página "Notas fiscais" (o servidor confere o filtro de novo na lista). */
export const invoiceUnitOptionsRoute = authenticatedProcedure
  .output(ZInvoiceUnitOptionsResponseSchema)
  .query(async ({ ctx }) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { roles: true } });

    return { units: await findInvoiceUnitOptions({ userId: ctx.user.id, isAdmin: isAdmin(user) }) };
  });
