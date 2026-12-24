import { router } from '../../trpc';
import { adminFindAccountsRoute } from './admin-find-accounts';
import { adminGetSettingsRoute } from './admin-get-settings';
import { adminImportAccountsRoute } from './admin-import-accounts';
import { adminPreviewAccountsRoute } from './admin-preview-accounts';
import { adminUpdateSettingsRoute } from './admin-update-settings';
import { annotationBoxRouter } from './annotation-box';
import { classifyInvoiceRoute } from './classify';
import { invoiceDocumentTagsRoute } from './document-tags';
import { findInvoicesRoute } from './find';
import { findInvoiceAccountsRoute } from './find-accounts';
import { getInvoiceRoute } from './get';
import { markAsInvoiceRoute } from './mark-as-invoice';
import { markReceitaCheckRoute } from './mark-receita';
import { invoiceMoveDraftUnitRoute } from './move-draft-unit';
import { invoiceMoveUnitOptionsRoute, invoiceMoveUnitRoute } from './move-unit';
import { invoicePendingCountsRoute } from './pending-counts';
import { recheckInvoiceRoute } from './recheck';
import { resuggestInvoiceRoute } from './resuggest';
import { setInvoiceChoiceRoute } from './set-choice';
import { setInvoiceCostCenterRoute } from './set-cost-center';
import { setInvoiceDescriptionRoute } from './set-description';
import { setInvoiceFileKindRoute } from './set-file-kind';
import { setInvoiceFlagRoute } from './set-invoice-flag';
import { setInvoicePaymentRoute } from './set-payment';
import { invoiceUnitOptionsRoute } from './unit-options';

export const invoiceRouter = router({
  adminPreviewAccounts: adminPreviewAccountsRoute,
  adminImportAccounts: adminImportAccountsRoute,
  adminFindAccounts: adminFindAccountsRoute,
  adminGetSettings: adminGetSettingsRoute,
  adminUpdateSettings: adminUpdateSettingsRoute,
  get: getInvoiceRoute,
  classify: classifyInvoiceRoute,
  setInvoiceFlag: setInvoiceFlagRoute,
  setFileKind: setInvoiceFileKindRoute,
  resuggest: resuggestInvoiceRoute,
  setChoice: setInvoiceChoiceRoute,
  setCostCenter: setInvoiceCostCenterRoute,
  setDescription: setInvoiceDescriptionRoute, // v.50: "Descrição da nota" (só no rascunho)
  setPayment: setInvoicePaymentRoute, // v.61: forma de pagamento da nota (só no rascunho)
  markAsInvoice: markAsInvoiceRoute,
  findAccounts: findInvoiceAccountsRoute,
  find: findInvoicesRoute,
  pendingCounts: invoicePendingCountsRoute,
  documentTags: invoiceDocumentTagsRoute,
  annotationBox: annotationBoxRouter,
  recheck: recheckInvoiceRoute, // v.29: "Conferir de novo"
  markReceita: markReceitaCheckRoute, // v.29: "Conferir na Receita"
  moveUnitOptions: invoiceMoveUnitOptionsRoute, // v.30: "Mudar de unidade" (só o admin)
  moveUnit: invoiceMoveUnitRoute,
  moveDraftUnit: invoiceMoveDraftUnitRoute, // v.38: a unidade da nota no envio (o rascunho da própria pessoa)
  unitOptions: invoiceUnitOptionsRoute, // v.50: o filtro "Revenda" da lista
});
