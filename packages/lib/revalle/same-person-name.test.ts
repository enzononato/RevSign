import { describe, expect, it } from 'vitest';

import { fullNameKey, isClearlyAnotherPerson } from './same-person-name';

describe('isClearlyAnotherPerson', () => {
  it('o primeiro nome não aparece no RH, ou é o único em comum', () => {
    expect(isClearlyAnotherPerson('Victor Modelo', 'Lara Exemplo')).toBe(true);
    expect(isClearlyAnotherPerson('José Silva', 'José Souza')).toBe(true);
    expect(isClearlyAnotherPerson('Carlos Silva', 'José Carlos da Silva')).toBe(false);
    expect(isClearlyAnotherPerson('Maria', 'Maria Silva')).toBe(false);
    expect(isClearlyAnotherPerson('', 'Maria Silva')).toBe(false);
  });
});

describe('fullNameKey', () => {
  it('ignora acento, caixa e "de"; um nome só não serve', () => {
    expect(fullNameKey('José  de Souza')).toBe(fullNameKey('JOSE SOUZA'));
    expect(fullNameKey('José')).toBeNull();
  });
});
