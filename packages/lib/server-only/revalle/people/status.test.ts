import { describe, expect, it } from 'vitest';

import {
  effectivePrimaryUnit,
  matchesPeopleFilter,
  matchesPeopleQuery,
  type PersonFacts,
  personFlags,
  sortUnitsByFirstTeam,
} from './status';

const V27 = new Date('2026-12-01T00:00:00Z');
const BEFORE = new Date('2026-11-01T00:00:00Z');
const AFTER = new Date('2026-12-02T00:00:00Z');

const facts = (overrides: Partial<PersonFacts> = {}): PersonFacts => ({
  isCompany: true,
  units: [],
  choice: null,
  hr: null,
  attemptCount: 0,
  ownOnly: false,
  v27At: V27,
  ...overrides,
});

const juazeiro = (teams: PersonFacts['units'][number]['teams'], joinedAt = AFTER) => ({
  organisationId: 'org_juazeiro',
  organisationRole: 'MEMBER' as const,
  joinedAt,
  teams,
});

const bonfim = (teams: PersonFacts['units'][number]['teams'], joinedAt = AFTER) => ({
  organisationId: 'org_bonfim',
  organisationRole: 'MEMBER' as const,
  joinedAt,
  teams,
});

const compras = (teamId: number, role: 'MEMBER' | 'MANAGER' | 'ADMIN' = 'MEMBER') => ({
  teamId,
  name: 'Compras',
  role,
});

describe('people status', () => {
  it('sem unidade: só conta da empresa', () => {
    expect(personFlags(facts()).noUnit).toBe(true);
    expect(personFlags(facts({ isCompany: false })).noUnit).toBe(false);
    expect(personFlags(facts({ units: [juazeiro([compras(1)])] })).noUnit).toBe(false);
  });

  it('sem time: em unidade sem time, ou "meu setor não aparece"; quem administra a unidade não conta', () => {
    expect(personFlags(facts({ units: [juazeiro([])] })).noTeam).toBe(true);
    expect(
      personFlags(facts({ choice: { primaryOrganisationId: null, noTeam: true, source: 'SELF', confirmedAt: BEFORE } }))
        .noTeam,
    ).toBe(true);
    expect(personFlags(facts({ units: [juazeiro([compras(1)])] })).noTeam).toBe(false);
    expect(personFlags(facts({ units: [{ ...juazeiro([]), organisationRole: 'ADMIN' }] })).noTeam).toBe(false);
  });

  it('unidade principal: a escolhida se ainda está nela; senão a do time de menor id', () => {
    const units = sortUnitsByFirstTeam([bonfim([compras(9)]), juazeiro([compras(3)])]);

    expect(units.map((unit) => unit.organisationId)).toEqual(['org_juazeiro', 'org_bonfim']);
    expect(effectivePrimaryUnit({ units, choice: null })).toBe('org_juazeiro');
    expect(
      effectivePrimaryUnit({
        units,
        choice: { primaryOrganisationId: 'org_bonfim', noTeam: false, source: 'ADMIN', confirmedAt: null },
      }),
    ).toBe('org_bonfim');
    expect(
      effectivePrimaryUnit({
        units,
        choice: { primaryOrganisationId: 'org_outra', noTeam: false, source: 'ADMIN', confirmedAt: null },
      }),
    ).toBe('org_juazeiro');
  });

  it('diferenças com o RH: unidade, setor ou tentativa', () => {
    const inJuazeiroCompras = { units: [juazeiro([compras(1)])] };

    expect(
      personFlags(facts({ ...inJuazeiroCompras, hr: { organisationId: 'org_juazeiro', setor: 'compras' } })).hrDiff,
    ).toBe(false);
    expect(
      personFlags(facts({ ...inJuazeiroCompras, hr: { organisationId: 'org_bonfim', setor: 'Compras' } })).hrDiff,
    ).toBe(true);
    expect(
      personFlags(facts({ ...inJuazeiroCompras, hr: { organisationId: 'org_juazeiro', setor: 'Entrega' } })).hrDiff,
    ).toBe(true);
    // Unidade do RH que não existe no RevSign: nada a comparar.
    expect(personFlags(facts({ ...inJuazeiroCompras, hr: { organisationId: null, setor: 'Entrega' } })).hrDiff).toBe(
      false,
    );
    expect(personFlags(facts({ ...inJuazeiroCompras, attemptCount: 1 })).hrDiff).toBe(true);
    // Unidade principal gravada sem time da pessoa: os documentos não têm para onde ir.
    const noTeamThere = personFlags(
      facts({
        units: [juazeiro([]), bonfim([compras(2)])],
        choice: { primaryOrganisationId: 'org_juazeiro', noTeam: false, source: 'HR_SYNC', confirmedAt: null },
      }),
    );
    expect(noTeamThere.noTeamInPrimary).toBe(true);
    expect(noTeamThere.hrDiff).toBe(true);
    expect(personFlags(facts({ ...inJuazeiroCompras })).noTeamInPrimary).toBe(false);
    // Sem unidade e com unidade do RH que existe: diferença (o "Usar o do RH" resolve).
    expect(personFlags(facts({ hr: { organisationId: 'org_juazeiro', setor: 'Compras' } })).hrDiff).toBe(true);
  });

  it('revisar papel: Membro, sem a marca "só o seu", na unidade antes da v.27, e o TI ainda não salvou', () => {
    const old = { units: [juazeiro([compras(1)], BEFORE)] };

    expect(personFlags(facts(old)).reviewRole).toBe(true);
    expect(personFlags(facts({ ...old, ownOnly: true })).reviewRole).toBe(false);
    expect(personFlags(facts({ units: [juazeiro([compras(1)], AFTER)] })).reviewRole).toBe(false);
    expect(personFlags(facts({ units: [juazeiro([compras(1, 'MANAGER')], BEFORE)] })).reviewRole).toBe(false);
    expect(
      personFlags(
        facts({ ...old, choice: { primaryOrganisationId: null, noTeam: false, source: 'ADMIN', confirmedAt: null } }),
      ).reviewRole,
    ).toBe(false);
    // Sem a data da v.27 (banco sem o histórico), toda entrada conta como anterior.
    expect(personFlags(facts({ units: [juazeiro([compras(1)], AFTER)], v27At: null })).reviewRole).toBe(true);
  });

  it('filtros e busca', () => {
    const flags = personFlags(
      facts({ choice: { primaryOrganisationId: null, noTeam: false, source: 'SELF', confirmedAt: BEFORE } }),
    );

    expect(matchesPeopleFilter(flags, 'ALL')).toBe(true);
    expect(matchesPeopleFilter(flags, 'SELF')).toBe(true);
    expect(matchesPeopleFilter(flags, 'NO_UNIT')).toBe(true);
    expect(matchesPeopleFilter(flags, 'REVIEW_ROLE')).toBe(false);

    expect(matchesPeopleQuery({ name: 'Késsia Araújo', email: 'k@revalle.com.br' }, 'kessia')).toBe(true);
    expect(matchesPeopleQuery({ name: null, email: 'carla@revalle.com.br' }, 'CARLA@')).toBe(true);
    expect(matchesPeopleQuery({ name: 'Carla', email: 'carla@revalle.com.br' }, 'bruno')).toBe(false);
    expect(matchesPeopleQuery({ name: 'Carla', email: 'carla@revalle.com.br' }, '  ')).toBe(true);
  });
});
