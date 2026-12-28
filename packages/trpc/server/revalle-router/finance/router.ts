import { router } from '../../trpc';
import { adminLegacyLaunchesRoute } from './admin-legacy-launches';
import { adminListFinanceUsersRoute } from './admin-list-users';
import { adminRevertLegacyLaunchesRoute } from './admin-revert-legacy-launches';
import { adminSetFinanceMemberRoute } from './admin-set-member';
import { adminDeleteSupplierPixKeyRoute, adminSupplierPixKeysRoute } from './admin-supplier-pix-keys';
import { approveFinanceAccountRoute } from './approve';
import { cancelFinanceInvoiceRoute } from './cancel';
import { correctFinanceInvoiceRoute } from './correct';
import { getFinanceCardRoute } from './get';
import { launchFinanceInvoiceRoute } from './launch';
import { financeMeRoute } from './me';
import { resendFinanceVersionRoute } from './resend-version';
import { undoFinanceLaunchRoute } from './undo-launch';

export const financeRouter = router({
  adminListUsers: adminListFinanceUsersRoute,
  adminSetMember: adminSetFinanceMemberRoute,
  approve: approveFinanceAccountRoute,
  cancel: cancelFinanceInvoiceRoute,
  correct: correctFinanceInvoiceRoute,
  get: getFinanceCardRoute,
  me: financeMeRoute,
  resendVersion: resendFinanceVersionRoute,
  launch: launchFinanceInvoiceRoute, // v.61: "Marcar como lançada" (uma nota ou o lote)
  undoLaunch: undoFinanceLaunchRoute, // v.61: "Desfazer lançamento"
  adminLegacyLaunches: adminLegacyLaunchesRoute, // v.61: as notas de antes da v.61 marcadas como lançadas
  adminRevertLegacyLaunches: adminRevertLegacyLaunchesRoute, // v.61: "Voltar as notas antigas para A lançar"
  adminSupplierPixKeys: adminSupplierPixKeysRoute, // v.65: chaves PIX guardadas por fornecedor
  adminDeleteSupplierPixKey: adminDeleteSupplierPixKeyRoute, // v.65: apagar a chave guardada de um fornecedor
});
