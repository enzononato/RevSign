import { listInformedFormEmails } from '@documenso/lib/server-only/revalle/forms/informed-emails';
import { z } from 'zod';

import { financeAdminProcedure } from '../finance/admin-procedure';

/** REVALLE (v.60): `revalle.people.informedEmails` (só o admin do sistema: sem sessão 401, sem ADMIN 403). */
export const informedEmailsRoute = financeAdminProcedure
  .input(
    z
      .object({
        search: z.string().max(150).nullish(),
        confirmed: z.enum(['ALL', 'YES', 'NO']).nullish(),
      })
      .optional(),
  )
  .query(async ({ input }) => await listInformedFormEmails(input ?? {}));
