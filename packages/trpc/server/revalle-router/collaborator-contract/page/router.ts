import { router } from '../../../trpc';
import { createCollaboratorContractRoute } from './create';
import { deleteCollaboratorContractDraftRoute } from './delete-draft';
import { exportCollaboratorContractCsvRoute } from './export-csv';
import { getCollaboratorContractRoute } from './get';
import { getCollaboratorHistoryRoute } from './history';
import { listCollaboratorContractsRoute } from './list';
import { previewRowsRoute } from './preview-rows';
import { previewWordDocumentRoute } from './preview-word-document';
import { resendCollaboratorInviteRoute } from './resend';
import { resendCollaboratorContractRepresentativeRoute } from './resend-representative';
import { findCollaboratorContractRowsRoute } from './rows';
import { saveCollaboratorContractDraftRoute } from './save-draft';
import { setCollaboratorContractPausedRoute } from './set-paused';
import { setCollaboratorContractTrackingTeamsRoute } from './set-tracking-teams';
import { uploadWordModelRoute } from './upload-word-model';

// REVALLE (v.22): `revalle.collaboratorContract.page.*`, a página "Contratos para colaboradores" (só administrador).
// v.40: o acompanhamento também para os times que acompanham o contrato (`collaboratorContractTrackingProcedure`).
export const collaboratorContractPageRouter = router({
  create: createCollaboratorContractRoute,
  saveDraft: saveCollaboratorContractDraftRoute,
  deleteDraft: deleteCollaboratorContractDraftRoute,
  list: listCollaboratorContractsRoute,
  get: getCollaboratorContractRoute,
  rows: findCollaboratorContractRowsRoute,
  history: getCollaboratorHistoryRoute,
  resend: resendCollaboratorInviteRoute,
  resendRepresentative: resendCollaboratorContractRepresentativeRoute,
  setPaused: setCollaboratorContractPausedRoute,
  setTrackingTeams: setCollaboratorContractTrackingTeamsRoute,
  exportCsv: exportCollaboratorContractCsvRoute,
  previewRows: previewRowsRoute,
  uploadWordModel: uploadWordModelRoute,
  previewWordDocument: previewWordDocumentRoute,
});
