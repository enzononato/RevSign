import { describe, expect, it } from 'vitest';

import { FORM_TRACKING_SCOPE, formTrackingScope, isInFormScope } from './tracking';

// v.63: o alcance de quem acompanha um formulário (opção B: só as revendas onde a pessoa está no time).
const DP = 'team-dp';
const GENTE = 'team-gente';
const TI = 'team-ti';

const memberships = [
  { standardTeamId: DP, unitName: 'Alagoinhas' },
  { standardTeamId: DP, unitName: 'Serrinha' },
  { standardTeamId: TI, unitName: 'Juazeiro' },
];

describe('formTrackingScope', () => {
  it('a regra vigente é a opção B (só as revendas da pessoa no time)', () => {
    expect(FORM_TRACKING_SCOPE).toBe('UNITS');
  });

  it('sem time da pessoa entre os do formulário: não acompanha', () => {
    expect(formTrackingScope(memberships, [GENTE])).toBeNull();
    expect(formTrackingScope(memberships, [])).toBeNull();
    expect(formTrackingScope([], [DP])).toBeNull();
  });

  it('opção B: só as revendas onde ela está num dos times do formulário', () => {
    expect(formTrackingScope(memberships, [DP])).toEqual({ all: false, units: ['Alagoinhas', 'Serrinha'] });
    expect(formTrackingScope(memberships, [DP, TI])).toEqual({
      all: false,
      units: ['Alagoinhas', 'Juazeiro', 'Serrinha'],
    });
  });

  it('opção A (trocar a chave): tudo', () => {
    expect(formTrackingScope(memberships, [DP], 'ALL')).toEqual({ all: true });
    expect(formTrackingScope(memberships, [GENTE], 'ALL')).toBeNull();
  });
});

describe('isInFormScope', () => {
  const scope = { all: false as const, units: ['Alagoinhas', 'Serrinha'] };

  it('a revenda da resposta, sem acento nem maiúsculas', () => {
    expect(isInFormScope(scope, 'Alagoinhas')).toBe(true);
    expect(isInFormScope(scope, ' SERRINHA ')).toBe(true);
    expect(isInFormScope(scope, 'Juazeiro')).toBe(false);
  });

  it('pessoa sem revenda ligada fica fora para o time; dono e admin veem tudo', () => {
    expect(isInFormScope(scope, null)).toBe(false);
    expect(isInFormScope(scope, '')).toBe(false);
    expect(isInFormScope({ all: true }, null)).toBe(true);
  });
});
