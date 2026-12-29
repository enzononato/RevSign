import { router } from '../trpc';
import { acceptTermRoute } from './accept-term';
import { accountingRouter } from './accounting/router';
import { adminDeleteLinkRoute } from './admin-delete-link';
import { adminDocumentsRouter } from './admin-documents/router';
import { adminFindGatesRoute } from './admin-find-gates';
import { adminUnlockGateRoute } from './admin-unlock-gate';
import { archiveRouter } from './archive/router';
import { collaboratorContractRouter } from './collaborator-contract/router';
import { confirmIdentityRoute } from './confirm-identity';
import { contentRouter } from './content/router';
import { emailHealthRouter } from './email-health/router';
import { farolRouter } from './farol/router';
import { financeRouter } from './finance/router';
import { formsRouter } from './forms/router';
import { helpAiRouter } from './help-ai/router';
import { invoiceRouter } from './invoice/router';
import { ownerCheckRouter } from './owner-check/router';
import { patrimonioTermosRouter } from './patrimonio-termos/router';
import { peopleRouter } from './people/router';
import { recipientAccountNameRoute } from './recipient-account-name';
import { recipientLinkStatusRoute } from './recipient-link-status';
import { releaseNotesRouter } from './release-notes/router';
import { textBoxRouter } from './text-box/router';
import { unitChoiceRouter } from './unit-choice/router';
import { unitsRouter } from './units/router';
import { verifyIdentityRoute } from './verify-identity';

export const revalleRouter = router({
  gate: router({
    acceptTerm: acceptTermRoute,
    verifyIdentity: verifyIdentityRoute,
    confirmIdentity: confirmIdentityRoute,
  }),
  recipientLinkStatus: recipientLinkStatusRoute,
  recipients: router({
    accountName: recipientAccountNameRoute,
  }),
  admin: router({
    findGates: adminFindGatesRoute,
    unlockGate: adminUnlockGateRoute,
    deleteLink: adminDeleteLinkRoute,
  }),
  invoice: invoiceRouter,
  finance: financeRouter,
  accounting: accountingRouter,
  collaboratorContract: collaboratorContractRouter,
  units: unitsRouter,
  people: peopleRouter,
  unitChoice: unitChoiceRouter,
  farol: farolRouter, // v.30: farol mensal (só admin)
  adminDocuments: adminDocumentsRouter, // v.33: Admin → Documentos (só admin)
  patrimonioTermos: patrimonioTermosRouter, // v.51: Termos de equipamento (admin e times liberados)
  ownerCheck: ownerCheckRouter, // v.52: E-mail mudou de dono
  content: contentRouter, // v.33: permissão de ver o conteúdo e o registro dos acessos
  textBox: textBoxRouter, // v.50: caixas de texto de quem envia (editor, visualizador e selagem)
  forms: formsRouter, // v.57: aba Formulários (criador e admin) e a página pública /f/<código>
  helpAi: helpAiRouter, // v.67: Claude e ChatGPT ligados à Ajuda (consentimento, conexões e o perfil)
  archive: archiveRouter, // v.69: arquivar um documento, só para a própria pessoa
  emailHealth: emailHealthRouter, // v.71: o envio de e-mails está fora do ar? (só admin)
  releaseNotes: releaseNotesRouter, // v.65: Novidades em destaque (selo "Novo" e aviso depois da atualização)
});
