import { Role } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OWNER_FLAG_ERRORS } from '../../../revalle/owner-check';

vi.mock('@documenso/prisma', () => ({ prisma: {}, sql: {} }));

const { ownerFlagBlock } = await import('./eligibility');

describe('ownerFlagBlock (v.53: botão "E-mail mudou de dono?" e servidor com a mesma regra)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS', 'empresa.test');
    vi.stubEnv('NEXT_PRIVATE_REVALLE_ADMIN_EMAIL', 'admin.revsign@empresa.test');
    vi.stubEnv('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL', 'Patrimonio@Empresa.test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('conta comum da empresa pode ser marcada', () => {
    expect(ownerFlagBlock({ email: 'maria@empresa.test', roles: [Role.USER] })).toBeNull();
  });

  it('e-mail de fora da empresa não pode', () => {
    expect(ownerFlagBlock({ email: 'maria@gmail.com', roles: [Role.USER] })).toBe(OWNER_FLAG_ERRORS.NOT_COMPANY);
  });

  it('administrador do sistema e o e-mail isento da verificação não podem', () => {
    expect(ownerFlagBlock({ email: 'ti@empresa.test', roles: [Role.USER, Role.ADMIN] })).toBe(OWNER_FLAG_ERRORS.ADMIN);
    expect(ownerFlagBlock({ email: 'Admin.RevSign@empresa.test', roles: [Role.USER] })).toBe(OWNER_FLAG_ERRORS.ADMIN);
  });

  it('a conta de serviço do Patrimônio não pode (maiúsculas e espaços não importam)', () => {
    expect(ownerFlagBlock({ email: ' patrimonio@empresa.test ', roles: [Role.USER] })).toBe(OWNER_FLAG_ERRORS.SERVICE);
  });

  it('sem a conta do Patrimônio configurada, ninguém é barrado por ela', () => {
    vi.stubEnv('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL', '');

    expect(ownerFlagBlock({ email: 'patrimonio@empresa.test', roles: [Role.USER] })).toBeNull();
  });
});
