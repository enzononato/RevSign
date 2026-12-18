import { router } from '../../../trpc';
import { changeCollaboratorEmailRoute } from './change-email';
import { createCollaboratorContractRoute } from './create';
import { deleteCollaboratorContractDraftRoute } from './delete-draft';
import { endCollaboratorContractRoute } from './end';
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
import { getCollaboratorContractSignedUnitsRoute } from './signed-units';
import { uploadWordModelRoute } from './upload-word-model';

// REVALLE (v.22): `revalle.collaboratorContract.page.*`, a página "Contratos para colaboradores" (só administrador).
// v.40: o acompanhamento também para os times que acompanham o contrato (`collaboratorContractTrackingProcedure`).
// v.45: `signedUnits` (as unidades do "Baixar assinados (.zip)").
// v.46: `end` ("Encerrar contrato", só admin).
// v.49: `changeEmail` ("Trocar e-mail" de uma pessoa, admin ou time que acompanha).
export const collaboratorContractPageRouter = router({
  create: createCollaboratorContractRoute,
  saveDraft: saveCollaboratorContractDraftRoute,
  deleteDraft: deleteCollaboratorContractDraftRoute,
  list: listCollaboratorContractsRoute,
  get: getCollaboratorContractRoute,
  rows: findCollaboratorContractRowsRoute,
  history: getCollaboratorHistoryRoute,
  resend: resendCollaboratorInviteRoute,
  changeEmail: changeCollaboratorEmailRoute,
  resendRepresentative: resendCollaboratorContractRepresentativeRoute,
  setPaused: setCollaboratorContractPausedRoute,
  setTrackingTeams: setCollaboratorContractTrackingTeamsRoute,
  end: endCollaboratorContractRoute,
  exportCsv: exportCollaboratorContractCsvRoute,
  signedUnits: getCollaboratorContractSignedUnitsRoute,
  previewRows: previewRowsRoute,
  uploadWordModel: uploadWordModelRoute,
  previewWordDocument: previewWordDocumentRoute,
});
