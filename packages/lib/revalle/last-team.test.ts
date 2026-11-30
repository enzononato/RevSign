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
  const unitOrg = {
    type: OrganisationType.ORGANISATION,
    teams: [
      { id: 50, url: 'juazeiro-compras' },
      { id: 60, url: 'petrolina-compras' },
    ],
  };

  it('uses the current team first, even a personal one (the admin opening their own)', () => {
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], currentTeamUrl: 'x', lastTeamUrl: 'ti' })).toBe('x');
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], currentTeamUrl: 'personal_abc' })).toBe('personal_abc');
  });

  it('uses the last team when it still belongs to the person, outside the personal organisation', () => {
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, otherOrg, unitOrg],
        lastTeamUrl: 'financeiro',
        unitTeamUrl: 'juazeiro-compras',
      }),
    ).toBe('financeiro');
    // Outro time de unidade no cookie continua valendo.
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        lastTeamUrl: 'juazeiro-compras',
        unitTeamUrl: 'petrolina-compras',
      }),
    ).toBe('juazeiro-compras');
  });

  it('v.27: never picks a team of the personal organisation on its own', () => {
    // Pessoal no cookie: vale a unidade principal (mesmo que não seja o primeiro time de unidade).
    expect(
      pickDocumentsTeamUrl({
        organisations: [personalOrg, unitOrg],
        lastTeamUrl: 'personal_abc',
        unitTeamUrl: 'petrolina-compras',
      }),
    ).toBe('petrolina-compras');
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], lastTeamUrl: 'personal_abc' })).toBe(
      'financeiro',
    );
    // Só o espaço pessoal: sem link.
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg], lastTeamUrl: 'personal_abc' })).toBeNull();
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg] })).toBeNull();
  });

  it('uses the primary unit team when there is no last team, else the first team', () => {
    expect(
      pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg, unitOrg], unitTeamUrl: 'petrolina-compras' }),
    ).toBe('petrolina-compras');
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], lastTeamUrl: 'gone' })).toBe('financeiro');
    expect(pickDocumentsTeamUrl({ organisations: [personalOrg, otherOrg], unitTeamUrl: 'gone' })).toBe('financeiro');
  });

  it('never picks the collaborator contracts team on its own', () => {
    const withContracts = {
      ...personalOrg,
      teams: [
        { id: 10, url: 'personal_abc' },
        { id: 40, url: 'contratos-colab-7' },
      ],
    };

    expect(pickDocumentsTeamUrl({ organisations: [withContracts], lastTeamUrl: 'contratos-colab-7' })).toBeNull();
    expect(pickDocumentsTeamUrl({ organisations: [withContracts, otherOrg], lastTeamUrl: 'contratos-colab-7' })).toBe(
      'financeiro',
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
