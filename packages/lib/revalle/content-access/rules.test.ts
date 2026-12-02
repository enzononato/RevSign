import { describe, expect, it } from 'vitest';

import {
  canViewAllContent,
  contentStanding,
  gainedTeamRoles,
  isProtectedAccountChange,
  parseContentOwners,
} from './rules';

const OWNERS = ['dono@empresa.test'];

const account = (overrides: Partial<Parameters<typeof contentStanding>[0]> = {}) => ({
  email: 'admin@empresa.test',
  disabled: false,
  isSystemAdmin: true,
  hasGrant: false,
  ...overrides,
});

describe('parseContentOwners', () => {
  it('lê vários e-mails, sem caixa, espaços, vazios nem repetidos', () => {
    expect(parseContentOwners(' Dono@Empresa.test, outro@empresa.test ,,dono@empresa.test')).toEqual([
      'dono@empresa.test',
      'outro@empresa.test',
    ]);
  });

  it('vazio, ausente ou só valores sem e-mail: ninguém', () => {
    for (const value of [undefined, null, '', '  ', ',', 'true', '@', '*']) {
      expect(parseContentOwners(value)).toEqual([]);
    }
  });
});

describe('contentStanding', () => {
  it('sem a variável, nem quem recebeu a permissão antes a tem', () => {
    const standing = contentStanding(account({ hasGrant: true }), []);

    expect(standing).toBe('OFF');
    expect(canViewAllContent(standing)).toBe(false);
  });

  it('dono pelo e-mail, sem diferença de maiúsculas', () => {
    expect(contentStanding(account({ email: 'DONO@empresa.test' }), OWNERS)).toBe('OWNER');
  });

  it('dono que não é admin ou está desativado não tem nada', () => {
    expect(contentStanding(account({ email: 'dono@empresa.test', isSystemAdmin: false }), OWNERS)).toBe('NONE');
    expect(contentStanding(account({ email: 'dono@empresa.test', disabled: true }), OWNERS)).toBe('NONE');
  });

  it('com a permissão dada vê; sem ela, fica limitado; deixar de ser admin tira', () => {
    expect(contentStanding(account({ hasGrant: true }), OWNERS)).toBe('GRANTED');
    expect(contentStanding(account(), OWNERS)).toBe('RESTRICTED');
    expect(contentStanding(account({ hasGrant: true, isSystemAdmin: false }), OWNERS)).toBe('NONE');
    expect(canViewAllContent('GRANTED')).toBe(true);
    expect(canViewAllContent('RESTRICTED')).toBe(false);
  });
});

describe('isProtectedAccountChange', () => {
  const base = { owners: OWNERS, actorIsOwner: false, target: { email: 'alguem@empresa.test', hasGrant: false } };

  it('e-mail comum e papel comum seguem livres', () => {
    expect(isProtectedAccountChange({ ...base, nextEmail: 'novo@empresa.test' })).toBe(false);
    expect(isProtectedAccountChange({ ...base, losesAccount: true })).toBe(false);
    expect(isProtectedAccountChange({ ...base, nextEmail: 'ALGUEM@empresa.test' })).toBe(false);
  });

  it('ninguém pega o e-mail de um dono nem troca o e-mail dele ou de quem tem a permissão', () => {
    expect(isProtectedAccountChange({ ...base, nextEmail: ' Dono@Empresa.test ' })).toBe(true);
    expect(
      isProtectedAccountChange({
        ...base,
        target: { email: 'dono@empresa.test', hasGrant: false },
        nextEmail: 'x@empresa.test',
      }),
    ).toBe(true);
    expect(
      isProtectedAccountChange({ ...base, target: { email: 'b@empresa.test', hasGrant: true }, nextEmail: 'x@e.test' }),
    ).toBe(true);
  });

  it('tirar o admin de um dono, desativar ou excluir: só outro dono', () => {
    const target = { email: 'dono@empresa.test', hasGrant: false };

    expect(isProtectedAccountChange({ ...base, target, losesAccount: true })).toBe(true);
    expect(isProtectedAccountChange({ ...base, target, losesAccount: true, actorIsOwner: true })).toBe(false);
    expect(isProtectedAccountChange({ ...base, target, losesAccount: true, owners: [] })).toBe(false);
  });
});

describe('gainedTeamRoles', () => {
  it('só os pares conta e time que não existiam antes', () => {
    expect(
      gainedTeamRoles(
        [{ userId: 1, teamId: 10 }],
        [
          { userId: 1, teamId: 10 },
          { userId: 1, teamId: 11 },
          { userId: 2, teamId: 10 },
        ],
      ),
    ).toEqual([
      { userId: 1, teamId: 11 },
      { userId: 2, teamId: 10 },
    ]);
  });
});
