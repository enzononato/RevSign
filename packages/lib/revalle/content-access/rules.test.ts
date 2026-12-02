import { describe, expect, it } from 'vitest';

import {
  canViewAllContent,
  contentOwnersProblem,
  contentStanding,
  gainedTeamRoles,
  gainedTeamsText,
  isProtectedAccountChange,
  parseContentOwners,
  withoutOwnPersonalTeams,
} from './rules';

const OWNERS = parseContentOwners('dono@empresa.test');
const OFF = parseContentOwners('');

const account = (overrides: Partial<Parameters<typeof contentStanding>[0]> = {}) => ({
  email: 'admin@empresa.test',
  disabled: false,
  isSystemAdmin: true,
  hasGrant: false,
  ...overrides,
});

describe('parseContentOwners', () => {
  const both = ['a@x.br', 'b@x.br'];

  it('aceita vírgula, ponto e vírgula, espaço, quebra de linha e `Nome <e-mail>`', () => {
    for (const value of [
      'a@x.br,b@x.br',
      ' A@x.br ;; b@X.br; a@x.br,',
      'a@x.br b@x.br',
      'a@x.br\nb@x.br',
      'Ana Maria <a@x.br>, <b@x.br>',
      'Ana <a@x.br>;b@x.br',
    ]) {
      expect(parseContentOwners(value), value).toEqual({ controlled: true, emails: both, hasInvalid: false });
    }
  });

  it('só a variável vazia desliga', () => {
    for (const value of [undefined, null, '', '   ', '\n']) {
      expect(parseContentOwners(value)).toEqual({ controlled: false, emails: [], hasInvalid: false });
    }
  });

  it('qualquer outra coisa liga a proteção, e o pedaço inválido não é dono de nada', () => {
    for (const value of [',', ';', 'true', '@', '*', '%@x.br', 'a@x', 'a@@x.br', '"a@x.br"', 'a@x.br|b@x.br']) {
      expect(parseContentOwners(value), value).toEqual({ controlled: true, emails: [], hasInvalid: true });
    }

    expect(parseContentOwners('a@x.br, quebrado')).toEqual({ controlled: true, emails: ['a@x.br'], hasInvalid: true });
    expect(parseContentOwners('Ana <a@x.br> b@x.br')).toMatchObject({ controlled: true, hasInvalid: true });
  });

  it('o aviso do painel', () => {
    expect(contentOwnersProblem(OFF, 0)).toBeNull();
    expect(contentOwnersProblem(parseContentOwners('quebrado'), 0)).toBe('NO_OWNER');
    expect(contentOwnersProblem(OWNERS, 0)).toBe('NO_OWNER');
    expect(contentOwnersProblem(parseContentOwners('a@x.br, quebrado'), 1)).toBe('SOME_INVALID');
    expect(contentOwnersProblem(OWNERS, 1)).toBeNull();
  });
});

describe('contentStanding', () => {
  it('sem a variável, nem quem recebeu a permissão antes a tem', () => {
    const standing = contentStanding(account({ hasGrant: true }), OFF);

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

describe('variável preenchida sem nenhum e-mail válido', () => {
  it('falha fechada: o admin fica limitado e ninguém é dono', () => {
    const broken = parseContentOwners('quebrado');

    expect(contentStanding(account(), broken)).toBe('RESTRICTED');
    expect(contentStanding(account({ hasGrant: true }), broken)).toBe('GRANTED');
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
    expect(isProtectedAccountChange({ ...base, target, losesAccount: true, owners: OFF })).toBe(false);
  });
});

describe('withoutOwnPersonalTeams', () => {
  it('o espaço que já era da pessoa sai; o que era de um colega antes da gravação fica', () => {
    const own = { userId: 1, organisationId: 'pessoal-1' };
    const taken = { userId: 1, organisationId: 'pessoal-2' };
    const unit = { userId: 1, organisationId: 'unidade' };

    expect(
      withoutOwnPersonalTeams(
        [own, taken, unit],
        new Map([
          ['pessoal-1', 1],
          ['pessoal-2', 2],
        ]),
      ),
    ).toEqual([taken, unit]);
  });
});

describe('gainedTeamRoles', () => {
  it('os times numa linha, com "e mais N" depois de dez', () => {
    expect(gainedTeamsText(['B · Vendas', 'A · TI'])).toBe('A · TI; B · Vendas');
    expect(gainedTeamsText(Array.from({ length: 12 }, (_, index) => `T${10 + index}`))).toMatch(/T19 e mais 2$/);
  });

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
