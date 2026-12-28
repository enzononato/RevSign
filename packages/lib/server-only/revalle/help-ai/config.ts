import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import {
  HELP_AI_AUTHORIZE_PATH,
  HELP_AI_MCP_PATH,
  HELP_AI_REVOKE_PATH,
  HELP_AI_SCOPE,
  HELP_AI_TOKEN_PATH,
} from '../../../revalle/help-ai/oauth';

const base = () => NEXT_PUBLIC_WEBAPP_URL().replace(/\/+$/, '');

/** O `issuer` do OAuth: o endereço do RevSign, sem barra no fim. */
export const helpAiIssuer = (): string => base();

/** O endereço que a pessoa cola no Claude ou no ChatGPT, e o único `resource` (audiência) dos tokens. */
export const helpAiResource = (): string => `${base()}${HELP_AI_MCP_PATH}`;

export const helpAiResourceMetadataUrl = (): string =>
  `${base()}/.well-known/oauth-protected-resource${HELP_AI_MCP_PATH}`;

/** RFC 9728. */
export const protectedResourceMetadata = () => ({
  resource: helpAiResource(),
  authorization_servers: [helpAiIssuer()],
  scopes_supported: [HELP_AI_SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'Ajuda do RevSign',
});

/** RFC 8414. Sem `registration_endpoint`: o cliente se identifica pelo documento dele (CIMD). */
export const authorizationServerMetadata = () => ({
  issuer: helpAiIssuer(),
  authorization_endpoint: `${base()}${HELP_AI_AUTHORIZE_PATH}`,
  token_endpoint: `${base()}${HELP_AI_TOKEN_PATH}`,
  revocation_endpoint: `${base()}${HELP_AI_REVOKE_PATH}`,
  scopes_supported: [HELP_AI_SCOPE],
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});
