import { describe, expect, it } from 'vitest';

import {
  effectivePrimaryUnit,
  isAttemptPending,
  matchesPeopleFilter,
  matchesPeopleQuery,
  type PersonFacts,
  personFlags,
  sortUnitsByFirstTeam,
} from './status';

const V27 = new Date('2026-12-01T00:00:00Z');
const BEFORE = new Date('2026-11-01T00:00:00Z');
const AFTER = new Date('2026-12-02T00:00:00Z');

type Choice = NonNullable<PersonFacts['choice']>;

const choice = (overrides: Partial<Choice> = {}): Choice => ({
  primaryOrganisationId: null,
  noTeam: false,
  source: 'SELF',
  confirmedAt: null,
  adminSavedAt: null,
  ...overrides,
});

const facts = (overrides: Partial<PersonFacts> = {}): PersonFacts => ({
  isCompany: true,
  disabled: false,
  hasProfile: false,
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
    expect(personFlags(facts({ choice: choice({ noTeam: true, confirmedAt: BEFORE }) })).noTeam).toBe(true);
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
        choice: choice({ primaryOrganisationId: 'org_bonfim', source: 'ADMIN' }),
      }),
    ).toBe('org_bonfim');
    expect(
      effectivePrimaryUnit({
        units,
        choice: choice({ primaryOrganisationId: 'org_outra', source: 'ADMIN' }),
      }),
    ).toBe('org_juazeiro');
  });

  it('diferenças com o RH: unidade (de quem não confirmou), sem time, tentativa ou nota fora', () => {
    const inJuazeiroCompras = { units: [juazeiro([compras(1)])] };

    const diff = (overrides: Partial<PersonFacts>) => personFlags(facts({ ...inJuazeiroCompras, ...overrides })).hrDiff;

    // v.32: só a unidade é comparada; o setor do RH nunca acusa diferença.
    expect(diff({ hr: { organisationId: 'org_juazeiro' } })).toBe(false);
    expect(diff({ hr: { organisationId: 'org_bonfim' } })).toBe(true);
    // Unidade do RH que não existe no RevSign: nada a comparar.
    expect(diff({ hr: { organisationId: null } })).toBe(false);
    // v.32: quem já confirmou as unidades ou escolheu o time: vale a escolha dela.
    expect(diff({ hr: { organisationId: 'org_bonfim' }, choice: choice({ confirmedAt: BEFORE }) })).toBe(false);
    expect(diff({ hr: { organisationId: 'org_bonfim' }, choice: choice({ standardTeamChosenAt: AFTER }) })).toBe(false);
    // Posta pelo TI ou pelo RH, sem ter confirmado: ainda mostra.
    expect(diff({ hr: { organisationId: 'org_bonfim' }, choice: choice({ source: 'ADMIN' }) })).toBe(true);
    expect(personFlags(facts({ ...inJuazeiroCompras, attemptCount: 1 })).hrDiff).toBe(true);
    // Unidade principal gravada e nenhum time nela (o NO_TEAM_IN_PRIMARY do "Organizar pelo RH"): os documentos não têm
    // para onde ir. v.30: um time em outra unidade não serve (nada vai para fora da unidade principal).
    const noTeamAnywhere = personFlags(
      facts({ units: [juazeiro([])], choice: choice({ primaryOrganisationId: 'org_juazeiro', source: 'HR_SYNC' }) }),
    );
    expect(noTeamAnywhere.noTeamInPrimary).toBe(true);
    expect(noTeamAnywhere.hrDiff).toBe(true);
    expect(
      personFlags(
        facts({
          units: [juazeiro([]), bonfim([compras(2)])],
          choice: choice({ primaryOrganisationId: 'org_juazeiro', source: 'HR_SYNC' }),
        }),
      ).noTeamInPrimary,
    ).toBe(true);
    expect(
      personFlags(
        facts({
          units: [{ ...juazeiro([]), organisationRole: 'ADMIN' }],
          choice: choice({ primaryOrganisationId: 'org_juazeiro', source: 'ADMIN' }),
        }),
      ).noTeamInPrimary,
    ).toBe(false);
    expect(personFlags(facts({ ...inJuazeiroCompras })).noTeamInPrimary).toBe(false);
    // v.30: nota enviada parada em outra unidade (o "Levar também as notas" do Editar resolve).
    const outside = personFlags(facts({ ...inJuazeiroCompras, sentInvoicesOutsidePrimary: 2 }));

    expect(outside.invoicesOutsidePrimary).toBe(true);
    expect(outside.hrDiff).toBe(true);
    expect(personFlags(facts({ ...inJuazeiroCompras, sentInvoicesOutsidePrimary: 0 })).invoicesOutsidePrimary).toBe(
      false,
    );
    // Sem unidade e com unidade do RH que existe: diferença (o "Usar o do RH" resolve).
    expect(personFlags(facts({ hr: { organisationId: 'org_juazeiro' } })).hrDiff).toBe(true);
  });

  it('tentativas: só as feitas depois do último "Editar" do TI contam', () => {
    expect(isAttemptPending(BEFORE, null)).toBe(true);
    expect(isAttemptPending(BEFORE, V27)).toBe(false);
    expect(isAttemptPending(AFTER, V27)).toBe(true);
  });

  it('revisar papel: Membro, sem a marca "só o seu", na unidade antes da v.27, e o TI ainda não salvou', () => {
    const old = { units: [juazeiro([compras(1)], BEFORE)] };

    expect(personFlags(facts(old)).reviewRole).toBe(true);
    expect(personFlags(facts({ ...old, ownOnly: true })).reviewRole).toBe(false);
    expect(personFlags(facts({ units: [juazeiro([compras(1)], AFTER)] })).reviewRole).toBe(false);
    expect(personFlags(facts({ units: [juazeiro([compras(1, 'MANAGER')], BEFORE)] })).reviewRole).toBe(false);
    expect(personFlags(facts({ ...old, choice: choice({ source: 'ADMIN', adminSavedAt: V27 }) })).reviewRole).toBe(
      false,
    );
    // A pessoa confirmou a tela depois do TI (origem SELF): continua fora, porque o TI já salvou.
    expect(personFlags(facts({ ...old, choice: choice({ source: 'SELF', adminSavedAt: V27 }) })).reviewRole).toBe(
      false,
    );
    // Origem ADMIN sem o TI ter salvo na página Pessoas não tira do filtro.
    expect(personFlags(facts({ ...old, choice: choice({ source: 'ADMIN' }) })).reviewRole).toBe(true);
    expect(personFlags(facts({ ...old, disabled: true })).reviewRole).toBe(false);
    // Sem a data da v.27 (banco sem o histórico), toda entrada conta como anterior.
    expect(personFlags(facts({ units: [juazeiro([compras(1)], AFTER)], v27At: null })).reviewRole).toBe(true);
  });

  it('revisar papel: era Gerente e entrou como Membro noutro time (v.32)', () => {
    const units = [juazeiro([compras(1)], AFTER)];
    const review = (overrides: Partial<Choice>) =>
      personFlags(facts({ units, choice: choice({ managerRoleLostAt: AFTER, ...overrides }) })).reviewRole;

    expect(review({})).toBe(true);
    expect(review({ adminSavedAt: BEFORE })).toBe(true);
    // O TI conferiu em "Editar" depois.
    expect(review({ adminSavedAt: new Date('2026-12-03T00:00:00Z') })).toBe(false);
    expect(review({ managerRoleLostAt: null })).toBe(false);
  });

  it('falta o time padrão (v.32): um só, o mesmo em todas as unidades', () => {
    const missing = (overrides: Partial<PersonFacts>) =>
      personFlags(facts({ standardTeamNames: ['Vendas', 'Logística'], ...overrides })).noStandardTeam;
    const team = (teamId: number, name: string) => ({ teamId, name, role: 'MEMBER' as const });

    expect(missing({ units: [juazeiro([team(1, 'VENDAS')]), bonfim([team(2, 'Vendas')])] })).toBe(false);
    expect(missing({ units: [juazeiro([team(1, 'Vendas')]), bonfim([team(2, 'Logistica')])] })).toBe(true);
    expect(missing({ units: [juazeiro([team(1, 'Vendas')]), bonfim([])] })).toBe(true);
    expect(missing({ units: [juazeiro([team(1, 'Vendas'), compras(3)])] })).toBe(true);
    expect(missing({ units: [juazeiro([compras(1)])] })).toBe(true);
    expect(missing({})).toBe(true);
    expect(missing({ isCompany: false })).toBe(false);
    expect(missing({ disabled: true, units: [juazeiro([compras(1)])] })).toBe(false);
    // Quem só administra unidades (o dono) não precisa de time; a unidade que ele administra não conta.
    expect(missing({ units: [{ ...juazeiro([]), organisationRole: 'ADMIN' }] })).toBe(false);
    expect(missing({ units: [juazeiro([team(1, 'Vendas')]), { ...bonfim([]), organisationRole: 'ADMIN' }] })).toBe(
      false,
    );
    // Antes de o admin criar os times padrão, o filtro não pega ninguém.
    expect(missing({ standardTeamNames: null, units: [juazeiro([compras(1)])] })).toBe(false);
  });

  it('v.56: etapas do cadastro (sem confirmar, confirmação falhou, confirmado sem unidade ou time)', () => {
    const pending = personFlags(facts({ emailConfirmed: false }));

    expect(matchesPeopleFilter(pending, 'UNCONFIRMED')).toBe(true);
    expect(matchesPeopleFilter(pending, 'CONFIRMATION_FAILED')).toBe(false);
    // Sem confirmar não entra em "confirmado sem unidade", mesmo sem unidade.
    expect(matchesPeopleFilter(pending, 'CONFIRMED_NO_UNIT')).toBe(false);

    const failed = personFlags(facts({ emailConfirmed: false, confirmationEmailFailed: true }));

    expect(matchesPeopleFilter(failed, 'CONFIRMATION_FAILED')).toBe(true);
    // Conta desativada sai das etapas do cadastro.
    expect(matchesPeopleFilter(personFlags(facts({ emailConfirmed: false, disabled: true })), 'UNCONFIRMED')).toBe(
      false,
    );

    expect(matchesPeopleFilter(personFlags(facts({ emailConfirmed: true })), 'CONFIRMED_NO_UNIT')).toBe(true);
    expect(
      matchesPeopleFilter(
        personFlags(facts({ emailConfirmed: true, units: [juazeiro([compras(1)])] })),
        'CONFIRMED_NO_UNIT',
      ),
    ).toBe(false);
    // Conta de fora (só assina) não precisa de unidade.
    expect(
      matchesPeopleFilter(personFlags(facts({ emailConfirmed: true, isCompany: false })), 'CONFIRMED_NO_UNIT'),
    ).toBe(false);
  });

  it('filtros e busca', () => {
    const flags = personFlags(facts({ choice: choice({ confirmedAt: BEFORE }) }));

    expect(matchesPeopleFilter(flags, 'ALL')).toBe(true);
    expect(matchesPeopleFilter(flags, 'SELF')).toBe(true);
    expect(matchesPeopleFilter(flags, 'NO_UNIT')).toBe(true);
    expect(matchesPeopleFilter(flags, 'REVIEW_ROLE')).toBe(false);
    expect(matchesPeopleFilter(flags, 'PROFILES')).toBe(false);
    expect(matchesPeopleFilter(personFlags(facts({ hasProfile: true })), 'PROFILES')).toBe(true);
    // v.52: "E-mail mudou de dono", aguardando confirmar os dados.
    expect(matchesPeopleFilter(flags, 'OWNER_CHECK')).toBe(false);
    expect(matchesPeopleFilter(personFlags(facts({ ownerCheckPending: true })), 'OWNER_CHECK')).toBe(true);

    expect(matchesPeopleQuery({ name: 'Késsia Araújo', email: 'k@revalle.com.br' }, 'kessia')).toBe(true);
    expect(matchesPeopleQuery({ name: null, email: 'carla@revalle.com.br' }, 'CARLA@')).toBe(true);
    expect(matchesPeopleQuery({ name: 'Carla', email: 'carla@revalle.com.br' }, 'bruno')).toBe(false);
    expect(matchesPeopleQuery({ name: 'Carla', email: 'carla@revalle.com.br' }, '  ')).toBe(true);
  });
});
