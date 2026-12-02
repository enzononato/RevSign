import { countAccountingMembers } from '@documenso/lib/server-only/revalle/accounting/members';
import { countFinanceMembers } from '@documenso/lib/server-only/revalle/finance/members';
import { countInvoicesAwaitingApproval } from '@documenso/lib/server-only/revalle/finance/seal-hold';
import { countInvoicesPendingAccounting } from '@documenso/lib/server-only/revalle/invoice/pending-counts';
import { getPerson, listPeople } from '@documenso/lib/server-only/revalle/people/list';
import { applyPersonHr, savePerson, setPersonStandardTeam } from '@documenso/lib/server-only/revalle/people/save';

import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZPeopleGetRequestSchema,
  ZPeopleGetResponseSchema,
  ZPeopleListRequestSchema,
  ZPeopleListResponseSchema,
  ZPeopleSaveRequestSchema,
  ZPeopleSaveResponseSchema,
  ZPeopleSetTeamRequestSchema,
  ZPeopleSetTeamResponseSchema,
  ZPeopleUseHrRequestSchema,
  ZPeopleUseHrResponseSchema,
} from './people.types';

/**
 * REVALLE (v.27, Task 5): `revalle.people.{list,get,save,useHr}`, a página Pessoas. Só o admin do sistema: sem sessão
 * 401, logado sem ADMIN 403 (o procedimento das telas de admin do Financeiro). Nada de nome, e-mail, busca ou CPF nos
 * logs.
 */
export const listPeopleRoute = financeAdminProcedure
  .input(ZPeopleListRequestSchema)
  .output(ZPeopleListResponseSchema)
  .query(async ({ input }) => {
    const [list, financeMemberCount, accountingMemberCount, awaitingApprovalCount, accountingPendingCount] =
      await Promise.all([
        listPeople(input),
        countFinanceMembers(),
        countAccountingMembers(),
        countInvoicesAwaitingApproval(),
        countInvoicesPendingAccounting(),
      ]);

    return {
      ...list,
      alerts: { financeMemberCount, accountingMemberCount, awaitingApprovalCount, accountingPendingCount },
    };
  });

export const getPersonRoute = financeAdminProcedure
  .input(ZPeopleGetRequestSchema)
  .output(ZPeopleGetResponseSchema)
  .query(async ({ input }) => await getPerson(input));

export const savePersonRoute = financeAdminProcedure
  .input(ZPeopleSaveRequestSchema)
  .output(ZPeopleSaveResponseSchema)
  .mutation(async ({ input, ctx }) => await savePerson({ input, actorId: ctx.user.id, requestMetadata: ctx.metadata }));

// v.32: o time padrão escolhido direto na linha.
export const setPersonTeamRoute = financeAdminProcedure
  .input(ZPeopleSetTeamRequestSchema)
  .output(ZPeopleSetTeamResponseSchema)
  .mutation(
    async ({ input, ctx }) =>
      await setPersonStandardTeam({ ...input, actorId: ctx.user.id, requestMetadata: ctx.metadata }),
  );

export const useHrRoute = financeAdminProcedure
  .input(ZPeopleUseHrRequestSchema)
  .output(ZPeopleUseHrResponseSchema)
  .mutation(
    async ({ input, ctx }) =>
      await applyPersonHr({ userId: input.userId, actorId: ctx.user.id, requestMetadata: ctx.metadata }),
  );
