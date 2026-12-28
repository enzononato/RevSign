import { describe, expect, it, vi } from 'vitest';

import { getHelpAiClient, isPublicAddress, parseClientDocument } from './client-metadata';

const ID = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const DOCUMENT = {
  client_id: ID,
  client_name: 'Claude',
  redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
  token_endpoint_auth_method: 'none',
};

describe('documento do cliente', () => {
  it('aceita o documento certo e recusa o de outro endereço, sem nome, sem volta ou com segredo', () => {
    expect(parseClientDocument(ID, DOCUMENT)).toMatchObject({ clientId: ID, clientName: 'Claude' });
    expect(parseClientDocument(ID, { ...DOCUMENT, client_id: `${ID}/` })).toBeNull();
    expect(parseClientDocument(ID, { ...DOCUMENT, client_name: '' })).toBeNull();
    expect(parseClientDocument(ID, { ...DOCUMENT, redirect_uris: [] })).toBeNull();
    expect(parseClientDocument(ID, { ...DOCUMENT, token_endpoint_auth_method: 'client_secret_post' })).toBeNull();
    expect(
      parseClientDocument(ID, {
        ...DOCUMENT,
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      }),
    ).not.toBeNull();
    expect(parseClientDocument(ID, 'x')).toBeNull();
  });

  it('tira do nome os caracteres invisíveis', () => {
    expect(parseClientDocument(ID, { ...DOCUMENT, client_name: 'Cla\u202Eude\u0000' })?.clientName).toBe('Claude');
  });

  it('não busca endereço fora da lista, guarda o certo e responde null na falha', async () => {
    const fetchDocument = vi.fn(async () => await Promise.resolve(DOCUMENT));
    const failing = vi.fn(async () => await Promise.reject(new Error('fora do ar')));

    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await getHelpAiClient('https://169.254.169.254/oauth/x', { fetchDocument })).toBeNull();
    expect(fetchDocument).not.toHaveBeenCalled();
    expect(await getHelpAiClient('https://chatgpt.com/oauth/client.json', { fetchDocument: failing })).toBeNull();
    expect(await getHelpAiClient(ID, { fetchDocument })).toMatchObject({ clientName: 'Claude' });
    expect(await getHelpAiClient(ID, { fetchDocument })).toMatchObject({ clientName: 'Claude' });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  });

  it('reconhece endereço interno', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'x',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }

    expect(isPublicAddress('160.79.104.10')).toBe(true);
    expect(isPublicAddress('2607:6bc0::10')).toBe(true);
  });
});
