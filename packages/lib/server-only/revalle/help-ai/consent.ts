import {
  type AuthorizeRequest,
  buildRedirect,
  isAllowedRedirectUri,
  isLoopbackRedirect,
  readAuthorizeRequest,
  readAuthorizeTarget,
  unpackAuthorizeQuery,
} from '../../../revalle/help-ai/oauth';
import { mustConfirmUnitChoice } from '../unit-choice/gate';
import { getHelpAiAccess } from './access';
import { getHelpAiClient, type HelpAiClient } from './client-metadata';
import { helpAiIssuer, helpAiResource } from './config';
import { issueHelpAiCode } from './tokens';

/**
 * - `INVALID`: cliente ou endereço de volta não conferido. O erro fica na tela: nunca manda ninguém para lá.
 * - `REDIRECT`: o pedido tem outro erro; volta ao aplicativo com o erro.
 * - `OK`: pode perguntar à pessoa.
 */
type ConsentRequest =
  | { status: 'INVALID' }
  | { status: 'REDIRECT'; location: string }
  | { status: 'OK'; client: HelpAiClient; request: AuthorizeRequest };

const loadConsentRequest = async (packed: string): Promise<ConsentRequest> => {
  const params = unpackAuthorizeQuery(packed);
  const target = params ? readAuthorizeTarget(params) : null;
  const client = target ? await getHelpAiClient(target.clientId) : null;

  if (!params || !target || !client || !isAllowedRedirectUri(target.redirectUri, client.redirectUris)) {
    return { status: 'INVALID' };
  }

  const result = readAuthorizeRequest(params, { resource: helpAiResource() });

  if ('error' in result) {
    return { status: 'REDIRECT', location: buildRedirect({ ...target, issuer: helpAiIssuer(), result }) };
  }

  return { status: 'OK', client, request: result.request };
};

export type HelpAiConsentView =
  | { status: 'INVALID' }
  | { status: 'NO_ACCESS' }
  | { status: 'REDIRECT'; location: string }
  | { status: 'OK'; clientName: string; clientHost: string; redirectHost: string; isLoopback: boolean };

/** O que a tela mostra. Sem acesso, nem chega a buscar o cliente. */
export const getHelpAiConsent = async ({
  userId,
  packed,
}: {
  userId: number;
  packed: string;
}): Promise<HelpAiConsentView> => {
  if (!(await getHelpAiAccess(userId)).allowed) {
    return { status: 'NO_ACCESS' };
  }

  const consent = await loadConsentRequest(packed);

  if (consent.status !== 'OK') {
    return consent;
  }

  return {
    status: 'OK',
    clientName: consent.client.clientName,
    clientHost: new URL(consent.client.clientId).host,
    redirectHost: new URL(consent.request.redirectUri).host,
    isLoopback: isLoopbackRedirect(consent.request.redirectUri),
  };
};

/**
 * "Autorizar" ou "Cancelar" (tRPC, com sessão normal e a conferência de origem). Confere tudo de novo: o pedido vem do
 * navegador, e o acesso ou as telas obrigatórias podem ter mudado com a página aberta. `null`: não pode continuar.
 */
export const answerHelpAiConsent = async ({
  user,
  packed,
  approve,
}: {
  user: { id: number; email: string };
  packed: string;
  approve: boolean;
}): Promise<{ location: string } | null> => {
  const [access, mustChooseUnits] = await Promise.all([
    getHelpAiAccess(user.id),
    mustConfirmUnitChoice({ userId: user.id, email: user.email }),
  ]);

  if (!access.allowed || mustChooseUnits) {
    return null;
  }

  const consent = await loadConsentRequest(packed);

  if (consent.status === 'INVALID') {
    return null;
  }

  if (consent.status === 'REDIRECT') {
    return { location: consent.location };
  }

  const { client, request } = consent;
  const result = approve
    ? { code: await issueHelpAiCode({ userId: user.id, clientName: client.clientName, request }) }
    : { error: 'access_denied', description: 'The user denied the request' };

  return {
    location: buildRedirect({
      redirectUri: request.redirectUri,
      state: request.state,
      issuer: helpAiIssuer(),
      result,
    }),
  };
};
