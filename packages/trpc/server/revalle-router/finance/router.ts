import { router } from '../../trpc';
import { adminListFinanceUsersRoute } from './admin-list-users';
import { adminSetFinanceMemberRoute } from './admin-set-member';
import { approveFinanceAccountRoute } from './approve';
import { cancelFinanceInvoiceRoute } from './cancel';
import { correctFinanceInvoiceRoute } from './correct';
import { getFinanceCardRoute } from './get';
import { financeMeRoute } from './me';
import { resendFinanceVersionRoute } from './resend-version';

export const financeRouter = router({
  adminListUsers: adminListFinanceUsersRoute,
  adminSetMember: adminSetFinanceMemberRoute,
  approve: approveFinanceAccountRoute,
  cancel: cancelFinanceInvoiceRoute,
  correct: correctFinanceInvoiceRoute,
  get: getFinanceCardRoute,
  me: financeMeRoute,
  resendVersion: resendFinanceVersionRoute,
});
