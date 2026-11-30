import { OrganisationType } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { hidePersonalSpace, isLockedPersonalSpaceTeam, planPersonalSpaceRedirect } from './personal-space';

describe('isLockedPersonalSpaceTeam', () => {
  it('locks every team of a personal organisation except the collaborator contracts team', () => {
    expect(isLockedPersonalSpaceTeam({ organisationType: OrganisationType.PERSONAL, teamUrl: 'personal_abc' })).toBe(
      true,
    );
    expect(isLockedPersonalSpaceTeam({ organisationType: OrganisationType.PERSONAL, teamUrl: 'ti' })).toBe(true);
    expect(
      isLockedPersonalSpaceTeam({ organisationType: OrganisationType.PERSONAL, teamUrl: 'contratos-colab-7' }),
    ).toBe(false);
    expect(
      isLockedPersonalSpaceTeam({ organisationType: OrganisationType.ORGANISATION, teamUrl: 'juazeiro-compras' }),
    ).toBe(false);
  });
});

describe('hidePersonalSpace', () => {
  it('drops the personal organisation, keeping it only for the collaborator contracts team', () => {
    const personal = { id: 'p', type: OrganisationType.PERSONAL, teams: [{ url: 'personal_abc' }, { url: 'ti' }] };
    const unit = { id: 'u', type: OrganisationType.ORGANISATION, teams: [{ url: 'juazeiro-compras' }] };
    const adminPersonal = {
      id: 'a',
      type: OrganisationType.PERSONAL,
      teams: [{ url: 'personal_adm' }, { url: 'contratos-colab-7' }],
    };

    expect(hidePersonalSpace([personal, unit])).toEqual([unit]);
    expect(hidePersonalSpace([adminPersonal, unit])).toEqual([
      { ...adminPersonal, teams: [{ url: 'contratos-colab-7' }] },
      unit,
    ]);
  });
});

describe('planPersonalSpaceRedirect', () => {
  const plan = (pathname: string) => planPersonalSpaceRedirect({ pathname, teamUrl: 'personal_abc' });

  it('keeps the team home and the documents and templates lists, with the query string', () => {
    expect(plan('/t/personal_abc')).toMatchObject({ subPath: '', keepSearch: true, entity: null });
    expect(plan('/t/personal_abc/documents')).toMatchObject({ subPath: '/documents', keepSearch: true });
    expect(plan('/t/personal_abc/templates')).toMatchObject({ subPath: '/templates', keepSearch: true });
    expect(plan('/t/personal_abc/documents/folders')).toMatchObject({ subPath: '/documents/folders' });
  });

  it('opens a document or template only when it is already in the unit team, else the section list', () => {
    expect(plan('/t/personal_abc/documents/envelope_x1/edit')).toEqual({
      subPath: '/documents/envelope_x1/edit',
      keepSearch: true,
      entity: { section: 'documents', id: 'envelope_x1' },
      fallbackSubPath: '/documents',
    });
    expect(plan('/t/personal_abc/templates/42')).toMatchObject({
      entity: { section: 'templates', id: '42' },
      fallbackSubPath: '/templates',
    });
  });

  it('sends personal folders, settings and anything else to a list, never to an error page', () => {
    expect(plan('/t/personal_abc/documents/f/folder_1')).toMatchObject({ subPath: '/documents', entity: null });
    expect(plan('/t/personal_abc/settings/members')).toMatchObject({ subPath: '/documents', keepSearch: false });
    expect(plan('/t/personal_abc/analytics')).toMatchObject({ subPath: '/documents' });
    expect(plan('/t/personal_abcdef/documents')).toMatchObject({ subPath: '', entity: null });
  });
});
