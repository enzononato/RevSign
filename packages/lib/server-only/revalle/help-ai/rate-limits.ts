import { createRateLimit } from '../../rate-limit/rate-limit';

// REVALLE (v.67): limites do OAuth e do servidor MCP da Ajuda. O Claude e o ChatGPT chamam de poucos IPs para todo mundo:
// o limite por IP é folgado e o de uso é por pessoa. A chave nunca é um token.
export const helpAiAuthorizeRateLimit = createRateLimit({
  action: 'revalle.help-ai.authorize',
  max: 120,
  window: '10m',
});
export const helpAiConsentRateLimit = createRateLimit({ action: 'revalle.help-ai.consent', max: 40, window: '10m' });
export const helpAiTokenRateLimit = createRateLimit({ action: 'revalle.help-ai.token', max: 300, window: '10m' });
export const helpAiMcpIpRateLimit = createRateLimit({ action: 'revalle.help-ai.mcp-ip', max: 600, window: '1m' });
export const helpAiMcpUserRateLimit = createRateLimit({ action: 'revalle.help-ai.mcp-user', max: 60, window: '1m' });
