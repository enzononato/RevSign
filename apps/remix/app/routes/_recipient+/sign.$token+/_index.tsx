import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import {
  expiredCscBlockingErrorCookieHeader,
  readCscBlockingErrorFromRequest,
} from '@documenso/ee/server-only/signing/csc/cookies/blocking-error-cookie';
import { readCscSadSessionFromRequest } from '@documenso/ee/server-only/signing/csc/cookies/sad-session-cookie';
import { readCscServiceSessionFromRequest } from '@documenso/ee/server-only/signing/csc/cookies/service-session-cookie';
import { EnvelopeRenderProvider } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { IS_INSTANCE_CSC_MODE } from '@documenso/lib/constants/app';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { loadRecipientBrandingByTeamId } from '@documenso/lib/server-only/branding/load-recipient-branding';
import { getDocumentAndSenderByToken } from '@documenso/lib/server-only/document/get-document-by-token';
import { viewedDocument } from '@documenso/lib/server-only/document/viewed-document';
import { getEnvelopeForRecipientSigning } from '@documenso/lib/server-only/envelope/get-envelope-for-recipient-signing';
import { getEnvelopeRequiredAccessData } from '@documenso/lib/server-only/envelope/get-envelope-required-access-data';
import { getCompletedFieldsForToken } from '@documenso/lib/server-only/field/get-completed-fields-for-token';
import { getFieldsForToken } from '@documenso/lib/server-only/field/get-fields-for-token';
import { getIsRecipientsTurnToSign } from '@documenso/lib/server-only/recipient/get-is-recipient-turn';
import { getNextPendingRecipient } from '@documenso/lib/server-only/recipient/get-next-pending-recipient';
import { getRecipientByToken } from '@documenso/lib/server-only/recipient/get-recipient-by-token';
import { getRecipientSignatures } from '@documenso/lib/server-only/recipient/get-recipient-signatures';
import { getRecipientsForAssistant } from '@documenso/lib/server-only/recipient/get-recipients-for-assistant';
import { recordRevalleLinkOpened } from '@documenso/lib/server-only/revalle/account-required/record-link-opened'; // REVALLE:
import { getRevalleSigningAccountState } from '@documenso/lib/server-only/revalle/account-required/signing-page'; // REVALLE:
import { getRevalleGateLoaderPayload } from '@documenso/lib/server-only/revalle/gate/get-gate-state-for-loader'; // REVALLE:
import { showSigningInvoiceAccountForToken } from '@documenso/lib/server-only/revalle/invoice/signing-account'; // REVALLE:
import { getTeamSettings } from '@documenso/lib/server-only/team/get-team-settings';
import { assertSenderNotDisabled } from '@documenso/lib/server-only/user/assert-user-not-disabled';
import { getUserByEmail } from '@documenso/lib/server-only/user/get-user-by-email';
import { DocumentAccessAuth } from '@documenso/lib/types/document-auth';
import { isTspEnvelope } from '@documenso/lib/types/signature-level';
import { extractDocumentAuthMethods } from '@documenso/lib/utils/document-auth';
import { isRecipientExpired } from '@documenso/lib/utils/recipients';
import { prisma } from '@documenso/prisma';
import { Button } from '@documenso/ui/primitives/button'; // REVALLE:
import { Trans } from '@lingui/react/macro';
import { DocumentSigningOrder, DocumentStatus, RecipientRole, SigningStatus } from '@prisma/client';
import { Clock8 } from 'lucide-react';
import { Link, redirect } from 'react-router';
import { getOptionalLoaderContext } from 'server/utils/get-loader-session';
import { match } from 'ts-pattern';

import { Header as AuthenticatedHeader } from '~/components/general/app-header';
import { CscRecipientBlockedPage } from '~/components/general/document-signing/csc-recipient-blocked-page';
import { CscRecipientSigningInProgressPage } from '~/components/general/document-signing/csc-recipient-signing-in-progress-page';
import { DocumentSigningAuthPageView } from '~/components/general/document-signing/document-signing-auth-page';
import { DocumentSigningAuthProvider } from '~/components/general/document-signing/document-signing-auth-provider';
import { DocumentSigningPageViewV1 } from '~/components/general/document-signing/document-signing-page-view-v1';
import { DocumentSigningPageViewV2 } from '~/components/general/document-signing/document-signing-page-view-v2';
import { DocumentSigningProvider } from '~/components/general/document-signing/document-signing-provider';
import { DocumentSigningSenderDisabledPage } from '~/components/general/document-signing/document-signing-sender-disabled-page';
import { EnvelopeSigningProvider } from '~/components/general/document-signing/envelope-signing-provider';
import { RecipientBranding } from '~/components/general/recipient-branding';
import { RevalleAccountMismatchPage } from '~/components/revalle/account-required/account-mismatch-page'; // REVALLE:
import { SigningInvoiceAccountProvider } from '~/components/revalle/invoice/signing-invoice-account'; // REVALLE:
import { GateStatusIcon } from '~/components/revalle/signing-gate/gate-status-icon'; // REVALLE:
import { SigningPageFrame } from '~/components/revalle/signing-gate/signing-band'; // REVALLE:
import { RevalleSigningGate } from '~/components/revalle/signing-gate/signing-gate'; // REVALLE:
import { useCspNonce } from '~/utils/nonce';
import { superLoaderJson, useSuperLoaderData } from '~/utils/super-json-loader';

import type { Route } from './+types/_index';

const handleV1Loader = async ({ params, request }: Route.LoaderArgs) => {
  const { requestMetadata } = getOptionalLoaderContext();

  const { user } = await getOptionalSession(request);

  const { token } = params;

  if (!token) {
    throw new Response('Not Found', { status: 404 });
  }

  // REVALLE: portão (termo + identidade) antes de qualquer dado do documento e do evento de abertura.
  const revalleGate = await getRevalleGateLoaderPayload(token, requestMetadata);

  if (revalleGate) {
    // REVALLE: o destinatário abriu o link (a regra da conta já passou no loader principal): conta como Visualizado.
    if (revalleGate.revalleGate.status !== 'SUPERSEDED') {
      await recordRevalleLinkOpened({ token, requestMetadata });
    }

    return revalleGate;
  }

  const [document, recipient, fields, completedFields] = await Promise.all([
    getDocumentAndSenderByToken({
      token,
      userId: user?.id,
      requireAccessAuth: false,
    }).catch(() => null),
    getRecipientByToken({ token }).catch(() => null),
    getFieldsForToken({ token }),
    getCompletedFieldsForToken({ token }),
  ]);

  if (!document || !document.documentData || !recipient || document.status === DocumentStatus.DRAFT) {
    throw new Response('Not Found', { status: 404 });
  }

  const recipientWithFields = { ...recipient, fields };

  const isRecipientsTurn = await getIsRecipientsTurnToSign({ token });

  if (!isRecipientsTurn) {
    throw redirect(`/sign/${token}/waiting`);
  }

  const allRecipients =
    recipient.role === RecipientRole.ASSISTANT
      ? await getRecipientsForAssistant({
          token,
        })
      : [recipient];

  // Dictation eligibility must be decided here, over the FULL recipient list
  // — the same computation the completion route enforces. `allRecipients` is
  // role-scoped (assistants only see strictly later steps, not their own
  // group peers), so deriving it client-side from that list would offer
  // dictation the server then silently ignores.
  const nextPendingRecipient =
    document.documentMeta?.signingOrder === DocumentSigningOrder.SEQUENTIAL
      ? await getNextPendingRecipient({
          documentId: document.id,
          currentRecipientId: recipient.id,
        })
      : null;

  // Only the identity is needed client-side (dictation flag + prefill).
  const nextRecipient = nextPendingRecipient
    ? { name: nextPendingRecipient.name, email: nextPendingRecipient.email }
    : null;

  const { derivedRecipientAccessAuth } = extractDocumentAuthMethods({
    documentAuth: document.authOptions,
    recipientAuth: recipient.authOptions,
  });

  const isAccessAuthValid = derivedRecipientAccessAuth.every((accesssAuth) =>
    match(accesssAuth)
      .with(DocumentAccessAuth.ACCOUNT, () => user && user.email === recipient.email)
      .with(DocumentAccessAuth.TWO_FACTOR_AUTH, () => true) // Allow without account requirement
      .exhaustive(),
  );

  let recipientHasAccount: boolean | null = null;

  if (!isAccessAuthValid) {
    recipientHasAccount = await getUserByEmail({ email: recipient.email })
      .then((user) => !!user)
      .catch(() => false);

    return {
      isDocumentAccessValid: false,
      recipientEmail: recipient.email,
      recipientHasAccount,
    } as const;
  }

  await viewedDocument({
    token,
    requestMetadata,
    recipientAccessAuth: derivedRecipientAccessAuth,
  }).catch(() => null);

  const { documentMeta } = document;

  if (recipient.signingStatus === SigningStatus.REJECTED) {
    throw redirect(`/sign/${token}/rejected`);
  }

  if (isRecipientExpired(recipient)) {
    throw redirect(`/sign/${token}/expired`);
  }

  if (document.status === DocumentStatus.COMPLETED || recipient.signingStatus === SigningStatus.SIGNED) {
    throw redirect(documentMeta?.redirectUrl || `/sign/${token}/complete`);
  }

  const [recipientSignatures, settings] = await Promise.all([
    getRecipientSignatures({ recipientId: recipient.id }),
    getTeamSettings({ teamId: document.teamId }),
  ]);

  const [recipientSignature] = recipientSignatures;

  return {
    isDocumentAccessValid: true,
    document,
    fields,
    recipient,
    recipientWithFields,
    allRecipients,
    nextRecipient,
    completedFields,
    recipientSignature,
    isRecipientsTurn,
    includeSenderDetails: settings.includeSenderDetails,
    branding: {
      brandingEnabled: settings.brandingEnabled,
      brandingLogo: settings.brandingLogo,
    },
  } as const;
};

const handleV2Loader = async ({ params, request }: Route.LoaderArgs) => {
  const { token } = params;

  const { requestMetadata } = getOptionalLoaderContext();

  const { user } = await getOptionalSession(request);

  // REVALLE: portão (termo + identidade) antes de qualquer dado do documento e do evento de abertura.
  const revalleGate = await getRevalleGateLoaderPayload(token, requestMetadata);

  if (revalleGate) {
    // REVALLE: o destinatário abriu o link (a regra da conta já passou no loader principal): conta como Visualizado.
    if (revalleGate.revalleGate.status !== 'SUPERSEDED') {
      await recordRevalleLinkOpened({ token, requestMetadata });
    }

    return revalleGate;
  }

  const envelopeForSigning = await getEnvelopeForRecipientSigning({
    token,
    userId: user?.id,
  })
    .then((envelopeForSigning) => {
      return {
        isDocumentAccessValid: true,
        ...envelopeForSigning,
      } as const;
    })
    .catch(async (e) => {
      const error = AppError.parseError(e);

      if (error.code === AppErrorCode.UNAUTHORIZED) {
        const requiredAccessData = await getEnvelopeRequiredAccessData({ token });

        return {
          isDocumentAccessValid: false,
          ...requiredAccessData,
        } as const;
      }

      throw new Response('Not Found', { status: 404 });
    });

  if (!envelopeForSigning.isDocumentAccessValid) {
    return envelopeForSigning;
  }

  const { envelope, recipient, isCompleted, isRejected, isExpired, isRecipientsTurn } = envelopeForSigning;

  if (!isRecipientsTurn) {
    throw redirect(`/sign/${token}/waiting`);
  }

  const { derivedRecipientAccessAuth } = extractDocumentAuthMethods({
    documentAuth: envelope.authOptions,
    recipientAuth: recipient.authOptions,
  });

  const isAccessAuthValid = derivedRecipientAccessAuth.every((accesssAuth) =>
    match(accesssAuth)
      .with(DocumentAccessAuth.ACCOUNT, () => user && user.email === recipient.email)
      .with(DocumentAccessAuth.TWO_FACTOR_AUTH, () => true) // Allow without account requirement
      .exhaustive(),
  );

  let recipientHasAccount: boolean | null = null;

  if (!isAccessAuthValid) {
    recipientHasAccount = await getUserByEmail({ email: recipient.email })
      .then((user) => !!user)
      .catch(() => false);

    return {
      isDocumentAccessValid: false,
      recipientEmail: recipient.email,
      recipientHasAccount,
    } as const;
  }

  if (isRejected) {
    throw redirect(`/sign/${token}/rejected`);
  }

  if (isCompleted) {
    throw redirect(envelope.documentMeta.redirectUrl || `/sign/${token}/complete`);
  }

  if (isExpired) {
    throw redirect(`/sign/${token}/expired`);
  }

  await viewedDocument({
    token,
    requestMetadata,
    recipientAccessAuth: derivedRecipientAccessAuth,
  }).catch(() => null);

  // CSC / TSP routing. TSP envelopes have three terminal recipient-page
  // states beyond the normal signing UI:
  //   1. `blocked` — service-scope OAuth returned a hard error (set by the
  //      callback as a one-shot `csc_blocking_error` cookie).
  //   2. `signing-in-progress` — credential-scope OAuth completed, SAD is
  //      attached server-side, page auto-fires the sync sign mutation.
  //   3. pre-auth — no service token yet, kick the recipient into
  //      service-scope OAuth.
  // The fourth state (service session valid, no SAD, no blocking error) falls
  // through to the normal signing UI.
  if (IS_INSTANCE_CSC_MODE() && isTspEnvelope(envelope)) {
    const blockingError = await readCscBlockingErrorFromRequest(request);

    if (blockingError && blockingError.recipientToken === token) {
      return {
        isDocumentAccessValid: true,
        envelopeForSigning,
        csc: { state: 'blocked', code: blockingError.code } as const,
        responseHeaders: { 'Set-Cookie': expiredCscBlockingErrorCookieHeader() },
      } as const;
    }

    const sadSessionId = await readCscSadSessionFromRequest(request);

    if (sadSessionId) {
      const cscSession = await prisma.cscSession.findUnique({
        where: { id: sadSessionId },
      });

      const isSadSessionValid =
        cscSession !== null &&
        cscSession.recipientId === recipient.id &&
        cscSession.encryptedSad !== null &&
        cscSession.sadExpiresAt !== null &&
        cscSession.sadExpiresAt > new Date();

      if (isSadSessionValid) {
        return {
          isDocumentAccessValid: true,
          envelopeForSigning,
          csc: { state: 'signing-in-progress', sessionId: sadSessionId } as const,
        } as const;
      }
    }

    const serviceSessionToken = await readCscServiceSessionFromRequest(request);

    if (serviceSessionToken !== token) {
      throw redirect(`/api/csc/oauth/authorize?scope=service&token=${encodeURIComponent(token)}`);
    }
  }

  return {
    isDocumentAccessValid: true,
    envelopeForSigning,
  } as const;
};

export async function loader(loaderArgs: Route.LoaderArgs) {
  const { token } = loaderArgs.params;

  if (!token) {
    throw new Response('Not Found', { status: 404 });
  }

  // Not efficient but works for now until we remove v1.
  const foundRecipient = await prisma.recipient.findFirst({
    where: {
      token,
    },
    select: {
      envelope: {
        select: {
          internalVersion: true,
          teamId: true,
          userId: true,
          revalleInvoice: { select: { financeStatus: true } }, // REVALLE: v.41
          // REVALLE: (v.46) contrato para colaboradores encerrado pelo admin.
          revalleBulkSendQueue: {
            select: { status: true, contract: { select: { status: true, endNewTermNotice: true } } },
          },
        },
      },
    },
  });

  if (!foundRecipient) {
    throw new Response('Not Found', { status: 404 });
  }

  // Resolved here rather than via the token fetchers so branding is never loaded for a disabled sender.
  try {
    await assertSenderNotDisabled({ userId: foundRecipient.envelope.userId });
  } catch (e) {
    if (AppError.parseError(e).code === AppErrorCode.SENDER_DISABLED) {
      return superLoaderJson({
        isSenderDisabled: true,
      } as const);
    }

    throw e;
  }

  const branding = await loadRecipientBrandingByTeamId({
    teamId: foundRecipient.envelope.teamId,
  });

  // REVALLE: conta obrigatória para o e-mail da empresa (16/11/2026), antes do portão e de qualquer dado do documento.
  // Sem sessão: entrar (a conta existe) ou criar a conta, com o e-mail e a volta para cá. Com outra conta: a página de
  // troca. As ações por token conferem a mesma regra no servidor (`assertRevalleGatePassed`).
  const { user: revalleSessionUser } = await getOptionalSession(loaderArgs.request);
  const revalleAccount = await getRevalleSigningAccountState({ token, sessionUser: revalleSessionUser });

  if (revalleAccount.type === 'REDIRECT') {
    throw redirect(revalleAccount.to);
  }

  if (revalleAccount.type === 'MISMATCH') {
    return superLoaderJson({
      isSenderDisabled: false,
      revalleAccountMismatch: revalleAccount,
      branding,
    } as const);
  }

  // REVALLE: (v.41) a NF cancelada pelo Financeiro diz isso no lugar do texto do "dono".
  const revalleInvoiceCancelled = foundRecipient.envelope.revalleInvoice?.financeStatus === 'CANCELLED';

  // REVALLE: (v.46) o termo do contrato para colaboradores encerrado pelo admin: o texto diz isso (e, se o admin marcou,
  // que um termo novo vai ser enviado). Nunca o motivo do encerramento.
  const revalleQueue = foundRecipient.envelope.revalleBulkSendQueue;
  const revalleContractEnded =
    revalleQueue?.status === 'ENDED' && revalleQueue.contract.status === 'ENDED'
      ? { newTermNotice: revalleQueue.contract.endNewTermNotice }
      : null;

  if (foundRecipient.envelope.internalVersion === 2) {
    const payloadV2 = await handleV2Loader(loaderArgs);

    // V2 payload may carry a one-shot `Set-Cookie` header (used to clear the
    // CSC blocking-error cookie after the loader reads it). Forward it via
    // the `superLoaderJson` response init so the browser actually applies the
    // header. The field stays on the payload — it's just a `Max-Age=0` clear
    // directive, not sensitive — and isn't read by any consumer.
    const responseHeaders =
      'responseHeaders' in payloadV2 && payloadV2.responseHeaders ? payloadV2.responseHeaders : undefined;

    return superLoaderJson(
      {
        isSenderDisabled: false,
        version: 2,
        payload: payloadV2,
        branding,
        revalleInvoiceAccount: await loadRevalleInvoiceAccount(token, payloadV2), // REVALLE:
        revalleInvoiceCancelled,
        revalleContractEnded,
      } as const,
      responseHeaders ? { headers: responseHeaders } : undefined,
    );
  }

  const payloadV1 = await handleV1Loader(loaderArgs);

  return superLoaderJson({
    isSenderDisabled: false,
    version: 1,
    payload: payloadV1,
    branding,
    revalleInvoiceAccount: await loadRevalleInvoiceAccount(token, payloadV1), // REVALLE:
    revalleInvoiceCancelled,
    revalleContractEnded,
  } as const);
}

// REVALLE: conta e centro de custo da NF só com o documento aberto para quem assina (portão passado e acesso válido),
// nunca antes; os números mostrados ficam registrados para a prova.
const loadRevalleInvoiceAccount = async (token: string, payload: object) =>
  'revalleGate' in payload || !('isDocumentAccessValid' in payload) || payload.isDocumentAccessValid !== true
    ? null
    : await showSigningInvoiceAccountForToken(token);

export default function SigningPage() {
  const data = useSuperLoaderData<typeof loader>();
  const cspNonce = useCspNonce();

  if (data.isSenderDisabled) {
    return <DocumentSigningSenderDisabledPage />;
  }

  // REVALLE: logado com outra conta (conta obrigatória para o e-mail da empresa).
  if ('revalleAccountMismatch' in data) {
    return (
      <>
        <RecipientBranding branding={data.branding} cspNonce={cspNonce} />
        <RevalleAccountMismatchPage {...data.revalleAccountMismatch} />
      </>
    );
  }

  return (
    <>
      <RecipientBranding branding={data.branding} cspNonce={cspNonce} />
      <SigningInvoiceAccountProvider account={data.revalleInvoiceAccount}>
        {/* REVALLE: conta da NF para as telas V1 e V2 */}
        {data.version === 2 ? (
          <SigningPageV2
            data={data.payload}
            isInvoiceCancelled={data.revalleInvoiceCancelled}
            contractEnded={data.revalleContractEnded}
          />
        ) : (
          <SigningPageV1
            data={data.payload}
            isInvoiceCancelled={data.revalleInvoiceCancelled}
            contractEnded={data.revalleContractEnded}
          />
        )}
      </SigningInvoiceAccountProvider>
    </>
  );
}

const SigningPageV1 = ({
  data,
  isInvoiceCancelled,
  contractEnded,
}: {
  data: Awaited<ReturnType<typeof handleV1Loader>>;
  isInvoiceCancelled: boolean;
  contractEnded: RevalleContractEnded; // REVALLE: v.46
}) => {
  const { sessionData } = useOptionalSession();

  const user = sessionData?.user;

  // REVALLE: tela do portão no lugar do documento.
  if ('revalleGate' in data) {
    return <RevalleSigningGate {...data} />;
  }

  if (!data.isDocumentAccessValid) {
    return <DocumentSigningAuthPageView email={data.recipientEmail} emailHasAccount={!!data.recipientHasAccount} />;
  }

  const {
    document,
    fields,
    recipient,
    completedFields,
    isRecipientsTurn,
    allRecipients,
    nextRecipient,
    includeSenderDetails,
    branding,
    recipientWithFields,
  } = data;

  // REVALLE: (v.41) a NF cancelada pelo Financeiro e (v.46) o termo do contrato encerrado (envelope CANCELLED) mostram o
  // mesmo cartão: assinar já falha no servidor.
  if (
    document.deletedAt ||
    document.status === DocumentStatus.REJECTED ||
    document.status === DocumentStatus.CANCELLED
  ) {
    return (
      <RevalleCancelledDocument
        document={{ title: document.title }}
        isLoggedIn={Boolean(user)}
        isInvoiceCancelled={isInvoiceCancelled}
        contractEnded={contractEnded}
      />
    );
  }

  return (
    <DocumentSigningProvider
      email={recipient.email}
      fullName={user?.email === recipient.email ? user?.name : recipient.name}
      signature={user?.email === recipient.email ? user?.signature : undefined}
      typedSignatureEnabled={document.documentMeta?.typedSignatureEnabled}
      uploadSignatureEnabled={document.documentMeta?.uploadSignatureEnabled}
      drawSignatureEnabled={document.documentMeta?.drawSignatureEnabled}
    >
      <DocumentSigningAuthProvider documentAuthOptions={document.authOptions} recipient={recipient} user={user}>
        {sessionData?.user && <AuthenticatedHeader />}

        <div className="mt-8 mb-8 px-4 md:mt-12 md:mb-12 md:px-8">
          <DocumentSigningPageViewV1
            recipient={recipientWithFields}
            document={document}
            fields={fields}
            completedFields={completedFields}
            isRecipientsTurn={isRecipientsTurn}
            allRecipients={allRecipients}
            nextRecipient={nextRecipient ?? undefined}
            includeSenderDetails={includeSenderDetails}
            branding={branding}
          />
        </div>
      </DocumentSigningAuthProvider>
    </DocumentSigningProvider>
  );
};

const SigningPageV2 = ({
  data,
  isInvoiceCancelled,
  contractEnded,
}: {
  data: Awaited<ReturnType<typeof handleV2Loader>>;
  isInvoiceCancelled: boolean;
  contractEnded: RevalleContractEnded; // REVALLE: v.46
}) => {
  const { sessionData } = useOptionalSession();
  const user = sessionData?.user;

  // REVALLE: tela do portão no lugar do documento.
  if ('revalleGate' in data) {
    return <RevalleSigningGate {...data} />;
  }

  if (!data.isDocumentAccessValid) {
    return <DocumentSigningAuthPageView email={data.recipientEmail} emailHasAccount={!!data.recipientHasAccount} />;
  }

  if ('csc' in data && data.csc?.state === 'blocked') {
    return <CscRecipientBlockedPage code={data.csc.code} recipientToken={data.envelopeForSigning.recipient.token} />;
  }

  if ('csc' in data && data.csc?.state === 'signing-in-progress') {
    return (
      <CscRecipientSigningInProgressPage
        sessionId={data.csc.sessionId}
        recipientToken={data.envelopeForSigning.recipient.token}
      />
    );
  }

  const { envelope, recipient } = data.envelopeForSigning;

  // REVALLE: (v.41) a NF cancelada pelo Financeiro e (v.46) o termo do contrato encerrado (envelope CANCELLED) mostram o
  // mesmo cartão.
  if (
    envelope.deletedAt ||
    envelope.status === DocumentStatus.REJECTED ||
    envelope.status === DocumentStatus.CANCELLED
  ) {
    return (
      <RevalleCancelledDocument
        document={{ title: envelope.title }}
        isLoggedIn={Boolean(user)}
        isInvoiceCancelled={isInvoiceCancelled}
        contractEnded={contractEnded}
      />
    );
  }

  return (
    <EnvelopeSigningProvider
      envelopeData={data.envelopeForSigning}
      email={recipient.email}
      fullName={user?.email === recipient.email ? user?.name : recipient.name}
      signature={user?.email === recipient.email ? user?.signature : undefined}
    >
      <DocumentSigningAuthProvider documentAuthOptions={envelope.authOptions} recipient={recipient} user={user}>
        <EnvelopeRenderProvider
          version="current"
          envelope={envelope}
          envelopeItems={envelope.envelopeItems}
          token={recipient.token}
        >
          <DocumentSigningPageViewV2 />
        </EnvelopeRenderProvider>
      </DocumentSigningAuthProvider>
    </EnvelopeSigningProvider>
  );
};

// REVALLE: (v.46) termo do contrato para colaboradores encerrado pelo admin; null em qualquer outro documento.
type RevalleContractEnded = { newTermNotice: boolean } | null;

// REVALLE (redesign v3): documento cancelado na faixa azul + um cartão (era o cartão de assinatura com a imagem de
// comemoração). Mesmos textos.
// `document.title` (expressão com ponto) mantém o msgid de sempre: <0>"{0}"</0> is no longer available to sign.
const RevalleCancelledDocument = ({
  document,
  isLoggedIn,
  isInvoiceCancelled,
  contractEnded,
}: {
  document: { title: string };
  isLoggedIn: boolean;
  isInvoiceCancelled: boolean;
  contractEnded: RevalleContractEnded;
}) => (
  <SigningPageFrame titleAs="p" title={<span title={document.title}>{document.title}</span>}>
    <div className="flex flex-col items-center text-center">
      <GateStatusIcon icon={Clock8} tone="danger" />

      <span className="mt-4 inline-flex min-h-7 items-center rounded-full bg-danger-bg px-3 py-1 font-semibold text-[13px] text-destructive">
        {contractEnded ? <Trans>Termo encerrado</Trans> : <Trans>Document Cancelled</Trans>}
      </span>

      <h1 className="mt-3 max-w-[30ch] break-words font-black font-display text-[22px] leading-snug tracking-[-0.02em]">
        <Trans>
          <span className="block">"{document.title}"</span> is no longer available to sign
        </Trans>
      </h1>

      <p className="mt-3 max-w-[46ch] text-[14.5px] text-muted-foreground" data-testid="revalle-cancelled-reason">
        {isInvoiceCancelled ? (
          <Trans>Esta nota fiscal foi cancelada pelo Financeiro. Não é mais preciso assinar.</Trans>
        ) : contractEnded?.newTermNotice ? (
          <Trans>
            Este termo foi encerrado pela empresa e não precisa mais ser assinado. Um termo novo, atualizado, vai ser
            enviado para você por e-mail.
          </Trans>
        ) : contractEnded ? (
          <Trans>Este termo foi encerrado pela empresa e não precisa mais ser assinado.</Trans>
        ) : (
          <Trans>This document has been cancelled by the owner.</Trans>
        )}
      </p>

      {/* REVALLE: sem o convite "Check out Documenso" para quem não está logado (divulgação do Documenso) */}
      {isLoggedIn ? (
        <Button asChild size="lg" className="mt-6 w-full">
          <Link to="/">
            <Trans>Go Back Home</Trans>
          </Link>
        </Button>
      ) : null}
    </div>
  </SigningPageFrame>
);
