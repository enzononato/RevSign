import { router } from '../../trpc';
import { bringDocumentsRouter } from './bring-documents';
import { hrSyncRouter } from './hr-sync';
import { informedEmailsRoute } from './informed-emails';
import { organizeByHrRouter } from './organize-by-hr';
import { getPersonRoute, listPeopleRoute, savePersonRoute, setPersonTeamRoute, useHrRoute } from './people';
import { repairSweepRouter } from './repair-sweep';
import { sentInvoicesRoute } from './sent-invoices';
import { unconfirmedRouter } from './unconfirmed';

/** REVALLE (v.27): página Pessoas do admin. Cada grupo de rotas no seu arquivo. */
export const peopleRouter = router({
  organizeByHr: organizeByHrRouter,
  repairSweep: repairSweepRouter, // v.30: "Reparar a mudança de 01/12"
  bringDocuments: bringDocumentsRouter, // v.32: "Levar os documentos para o time de cada pessoa"
  list: listPeopleRoute,
  get: getPersonRoute,
  save: savePersonRoute,
  setTeam: setPersonTeamRoute, // v.32: o time direto na linha
  useHr: useHrRoute,
  sentInvoices: sentInvoicesRoute, // v.30: "Levar também as notas" no Editar
  hrSync: hrSyncRouter, // v.55: cópia do Sólides (estado e "Atualizar agora")
  unconfirmed: unconfirmedRouter, // v.56: contas sem confirmar (lista, "Reenviar" e "Reenviar para todos")
  informedEmails: informedEmailsRoute, // v.60: e-mails pessoais informados na página dos formulários
});
