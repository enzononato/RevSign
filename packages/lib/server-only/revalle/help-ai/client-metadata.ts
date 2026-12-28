import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { z } from 'zod';

import { isAllowedClientId } from '../../../revalle/help-ai/oauth';

/**
 * REVALLE (v.67): busca o documento do cliente (Client ID Metadata Document), o registro que o Claude e o ChatGPT usam
 * hoje. O servidor só busca endereço da lista (`isAllowedClientId`), por https, sem seguir redirecionamento, com limite de
 * tempo e de tamanho, e recusa host que resolva para IP interno (conferido na própria conexão, sem segunda consulta).
 */

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 32 * 1024;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_MAX = 50;

const ZClientDocumentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(100),
  redirect_uris: z.array(z.string().max(500)).min(1).max(50),
  token_endpoint_auth_method: z.string().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

export type HelpAiClient = { clientId: string; clientName: string; redirectUris: string[] };

const INTERNAL_NETWORKS = new BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  INTERNAL_NETWORKS.addSubnet(network, prefix, 'ipv4');
}

// Só o espaço global unicast (2000::/3) passa em IPv6; o resto é interno, local ou reservado.
const PUBLIC_IPV6 = new BlockList();

PUBLIC_IPV6.addSubnet('2000::', 3, 'ipv6');

export const isPublicAddress = (address: string): boolean => {
  const family = isIP(address);

  if (family === 4) {
    return !INTERNAL_NETWORKS.check(address, 'ipv4');
  }

  return family === 6 && PUBLIC_IPV6.check(address, 'ipv6');
};

const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) {
      callback(error, '', 0);
      return;
    }

    if (addresses.length === 0 || !addresses.every((item) => isPublicAddress(item.address))) {
      callback(new Error('Host resolves to an internal address'), '', 0);
      return;
    }

    if (options.all) {
      callback(null, addresses);
      return;
    }

    callback(null, addresses[0].address, addresses[0].family);
  });
};

const fetchJson = async (url: string): Promise<unknown> =>
  await new Promise((resolve, reject) => {
    // `request` do Node não segue redirecionamento: qualquer resposta diferente de 200 é recusada.
    const req = request(
      url,
      {
        method: 'GET',
        lookup: publicOnlyLookup,
        headers: { Accept: 'application/json', 'User-Agent': 'RevSign' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (response) => {
        const type = response.headers['content-type'] ?? '';

        if (response.statusCode !== 200 || !/^application\/([\w.-]+\+)?json\b/i.test(type)) {
          reject(new Error(`Unexpected response (${response.statusCode})`));
          response.destroy();
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;

        response.on('data', (chunk: Buffer) => {
          size += chunk.length;

          if (size > MAX_BYTES) {
            reject(new Error('Document too large'));
            response.destroy();
            return;
          }

          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (error) {
            reject(error);
          }
        });
      },
    );

    req.on('error', reject);
    req.end();
  });

/** O documento serve? `client_id` igual ao endereço, nome, endereços de volta e cliente público (sem segredo). */
export const parseClientDocument = (clientId: string, document: unknown): HelpAiClient | null => {
  const parsed = ZClientDocumentSchema.safeParse(document);

  if (!parsed.success || parsed.data.client_id !== clientId) {
    return null;
  }

  const {
    client_name: clientName,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: method,
    token_endpoint_auth_methods_supported: methods,
  } = parsed.data;

  if (method !== undefined && method !== 'none' && !methods?.includes('none')) {
    return null;
  }

  return {
    clientId,
    // Só texto comum no nome mostrado: sem controle nem marca de direção que inverta a leitura.
    clientName: clientName.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim() || new URL(clientId).host,
    redirectUris,
  };
};

const cache = new Map<string, { client: HelpAiClient; expiresAt: number }>();

/** `null`: cliente fora da lista, documento fora do ar ou inválido. */
export const getHelpAiClient = async (
  clientId: string,
  { fetchDocument = fetchJson }: { fetchDocument?: (url: string) => Promise<unknown> } = {},
): Promise<HelpAiClient | null> => {
  if (!isAllowedClientId(clientId)) {
    return null;
  }

  const cached = cache.get(clientId);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.client;
  }

  try {
    const client = parseClientDocument(clientId, await fetchDocument(clientId));

    if (!client) {
      return null;
    }

    if (cache.size >= CACHE_MAX) {
      cache.clear();
    }

    cache.set(clientId, { client, expiresAt: Date.now() + CACHE_MS });

    return client;
  } catch (error) {
    console.error(
      `[revalle] Ajuda por IA: documento do cliente não lido (${error instanceof Error ? error.name : 'erro'}).`,
    );

    return null;
  }
};
