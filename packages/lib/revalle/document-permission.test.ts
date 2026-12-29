import { describe, expect, it } from 'vitest';

import {
  canManageDocument,
  canManageFolder,
  describeNotMoved,
  hasAllSigningLinks,
  keepOwnSigningLinks,
} from './document-permission';

describe('canManageDocument e canManageFolder', () => {
  it.each([
    [true, null, true],
    [true, 'MEMBER', true],
    [false, 'MANAGER', true],
    [false, 'ADMIN', true],
    [false, 'MEMBER', false],
    [false, null, false],
    [false, undefined, false],
  ])('dono: %s, papel: %s -> %s', (isOwner, teamRole, expected) => {
    expect(canManageDocument({ isOwner, teamRole })).toBe(expected);
    expect(canManageFolder({ isOwner, teamRole })).toBe(expected);
  });
});

describe('describeNotMoved', () => {
  it('vazio, singular e plural', () => {
    expect(describeNotMoved(0)).toBe('');
    expect(describeNotMoved(1)).toMatch(/^1 ficou onde estava: só quem enviou/);
    expect(describeNotMoved(3)).toMatch(/^3 ficaram onde estavam: /);
  });
});

describe('keepOwnSigningLinks e hasAllSigningLinks', () => {
  const recipients = [
    { email: 'Maria@revalle.com.br', token: 'a' },
    { email: 'joao@revalle.com.br', token: 'b' },
    { email: '', token: 'c' },
  ];

  it('deixa só o link de quem pede, sem diferença de maiúsculas, e não mexe na entrada', () => {
    expect(keepOwnSigningLinks(recipients, ['maria@REVALLE.com.br', null, '']).map(({ token }) => token)).toEqual([
      'a',
      '',
      '',
    ]);
    expect(keepOwnSigningLinks(recipients, [undefined]).map(({ token }) => token)).toEqual(['', '', '']);
    expect(recipients.map(({ token }) => token)).toEqual(['a', 'b', 'c']);
  });

  it('os links só aparecem na tela quando todos vieram', () => {
    expect(hasAllSigningLinks(recipients)).toBe(true);
    expect(hasAllSigningLinks(keepOwnSigningLinks(recipients, ['joao@revalle.com.br']))).toBe(false);
    expect(hasAllSigningLinks([])).toBe(false);
  });
});
