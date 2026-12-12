import { router } from '../../trpc';
import { adminSetAccountingMemberRoute } from './admin-set-member';
import { accountingMeRoute } from './me';

/** v.41: a Contabilidade só consulta (auditora); o perfil continua marcado pelo admin. */
export const accountingRouter = router({
  adminSetMember: adminSetAccountingMemberRoute,
  me: accountingMeRoute,
});
