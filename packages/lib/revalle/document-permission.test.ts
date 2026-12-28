import { describe, expect, it } from 'vitest';

import { canManageDocument, canManageFolder, describeNotMoved } from './document-permission';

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
