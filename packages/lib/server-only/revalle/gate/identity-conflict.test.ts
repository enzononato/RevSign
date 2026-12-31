import { describe, expect, it } from 'vitest';

import { findIdentityConflict } from './identity-conflict';

const EMAIL = 'nova@revalle.com.br';
const db = (links: { email: string; cpf: string }[]) =>
  ({ revalleEmailLink: { findMany: async () => await Promise.resolve(links) } }) as unknown as Parameters<
    typeof findIdentityConflict
  >[0];
const check = (
  links: { email: string; cpf: string }[],
  hrEmail: string | null,
  options: { allowHrEmail?: boolean } = {},
) => findIdentityConflict(db(links), { cpf: '1', email: EMAIL, hrEmail, ...options });

describe('findIdentityConflict', () => {
  it('livre: sem vínculo e sem outro e-mail no RH', async () => {
    expect(await check([], null)).toBeNull();
    expect(await check([], 'NOVA@revalle.com.br')).toBeNull();
    expect(await check([{ email: EMAIL, cpf: '1' }], null)).toBeNull();
    expect(await check([{ email: EMAIL, cpf: '1' }], 'rh@revalle.com.br')).toBeNull();
  });

  it('o e-mail é de outro CPF', async () => {
    expect(await check([{ email: EMAIL, cpf: '2' }], null)).toEqual({ otherEmail: null });
  });

  it('o CPF já está em outro e-mail', async () => {
    const links = [{ email: 'antiga@revalle.com.br', cpf: '1' }];

    expect(await check(links, null)).toEqual({ otherEmail: 'antiga@revalle.com.br' });
    expect(await check(links, null, { allowHrEmail: true })).toEqual({ otherEmail: 'antiga@revalle.com.br' });
    // O RH confirma este e-mail: assina; mas uma segunda conta não nasce.
    expect(await check(links, EMAIL)).toEqual({ otherEmail: 'antiga@revalle.com.br' });
    expect(await check(links, EMAIL, { allowHrEmail: true })).toBeNull();
  });

  it('o RH traz outro e-mail: conflito, a não ser que ele já seja de outra pessoa', async () => {
    expect(await check([], 'rh@revalle.com.br')).toEqual({ otherEmail: 'rh@revalle.com.br' });
    expect(await check([{ email: 'rh@revalle.com.br', cpf: '2' }], 'rh@revalle.com.br')).toBeNull();
  });
});
