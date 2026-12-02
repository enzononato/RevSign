import { router } from '../../trpc';
import { organizeByHrRouter } from './organize-by-hr';
import { getPersonRoute, listPeopleRoute, savePersonRoute, useHrRoute } from './people';
import { repairSweepRouter } from './repair-sweep';
import { sentInvoicesRoute } from './sent-invoices';

/** REVALLE (v.27): página Pessoas do admin. Cada grupo de rotas no seu arquivo. */
export const peopleRouter = router({
  organizeByHr: organizeByHrRouter,
  repairSweep: repairSweepRouter, // v.30: "Reparar a mudança de 01/12"
  list: listPeopleRoute,
  get: getPersonRoute,
  save: savePersonRoute,
  useHr: useHrRoute,
  sentInvoices: sentInvoicesRoute, // v.30: "Levar também as notas" no Editar
});
