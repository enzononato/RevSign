import { OrganisationType } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { pickDocumentsTeamUrl, readLastTeamCookie, serializeLastTeamCookie } from './last-team';

const personalOrg = {
  type: OrganisationType.PERSONAL,
  teams: [
    { id: 20, url: 'ti' },
    { id: 10, url: 'personal_abc' },
  ],
};

const otherOrg = { type: OrganisationType.ORGANISATION, teams: [{ id: 30, url: 'financeiro' }] };

describe('pickDocumentsTeamUrl', () => {
  it('uses the current team first', () => {
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], currentTeamUrl: 'x', lastTeamUrl: 'ti' })).toBe('x');
  });

  it('uses the last team when it still belongs to the person', () => {
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], lastTeamUrl: 'personal_abc' })).toBe('personal_abc');
  });

  it('ignores a last team that is not the person’s and picks the first team outside the personal organisation', () => {
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], lastTeamUrl: 'gone' })).toBe('financeiro');
    // Só a organização pessoal: o primeiro time que não é o pessoal.
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], lastTeamUrl: 'gone' })).toBe('ti');
  });

  it('v.27: a last team of the personal organisation loses to the primary unit team and to any other organisation', () => {
    const unitOrg = {
      type: OrganisationType.ORGANISATION,
      teams: [
        { id: 50, url: 'juazeiro-compras' },
        { id: 60, url: 'petrolina-compras' },
      ],
    };

    // Pessoal no cookie: vale a unidade principal (mesmo que não seja o primeiro time de unidade).
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        lastTeamUrl: 'personal_abc',
        unitTeamUrl: 'petrolina-compras',
      }),
    ).toBe('petrolina-compras');
    // Outro time de unidade no cookie continua valendo.
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        lastTeamUrl: 'juazeiro-compras',
        unitTeamUrl: 'petrolina-compras',
      }),
    ).toBe('juazeiro-compras');
    // Sem unidade principal, o pessoal no cookie perde para o time de outra organização.
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], lastTeamUrl: 'personal_abc' })).toBe(
      'financeiro',
    );
  });

  it('uses the unit team when there is no last team (v.26)', () => {
    const unitOrg = { type: OrganisationType.ORGANISATION, teams: [{ id: 50, url: 'juazeiro-compras' }] };

    expect(
      pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg, unitOrg], unitTeamUrl: 'juazeiro-compras' }),
    ).toBe('juazeiro-compras');
    // Último time do espaço pessoal perde para o time da unidade; o de outra organização continua valendo.
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        lastTeamUrl: 'personal_abc',
        unitTeamUrl: 'juazeiro-compras',
      }),
    ).toBe('juazeiro-compras');
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, otherOrg, unitOrg],
        lastTeamUrl: 'financeiro',
        unitTeamUrl: 'juazeiro-compras',
      }),
    ).toBe('financeiro');
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        currentTeamUrl: 'personal_abc',
        unitTeamUrl: 'juazeiro-compras',
      }),
    ).toBe('personal_abc');
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], unitTeamUrl: 'gone' })).toBe('financeiro');
  });

  it('falls back to the personal team', () => {
    expect(pickDocumentsTeamUrl({ organisations: [{ ...personalOrg, teams: [{ id: 10, url: 'p' }] }] })).toBe('p');
  });

  it('never picks the collaborator contracts team on its own', () => {
    const withContracts = {
      ...personalOrg,
      teams: [
        { id: 10, url: 'personal_abc' },
        { id: 40, url: 'contratos-colab-7' },
      ],
    };

    expect(pickDocumentsTeamUrl({ organisations: [withContracts], lastTeamUrl: 'contratos-colab-7' })).toBe(
      'personal_abc',
    );
  });

  it('returns null without teams', () => {
    expect(pickDocumentsTeamUrl({ organisations: [] })).toBeNull();
    expect(pickDocumentsTeamUrl({ organisations: [{ ...otherOrg, teams: [] }] })).toBeNull();
  });
});

describe('last team cookie', () => {
  it('round-trips the team url', () => {
    const header = serializeLastTeamCookie('time ç', { secure: true });

    expect(header).toContain('Max-Age=31536000');
    expect(header).toContain('Secure');
    expect(readLastTeamCookie(`a=1; ${header.split(';')[0]}; b=2`)).toBe('time ç');
  });

  it('rejects missing, empty or malformed values', () => {
    expect(readLastTeamCookie(null)).toBeNull();
    expect(readLastTeamCookie('revalle_last_team=')).toBeNull();
    expect(readLastTeamCookie('revalle_last_team=%E0%A4%A')).toBeNull();
    expect(readLastTeamCookie(`revalle_last_team=${'a'.repeat(65)}`)).toBeNull();
  });
});
