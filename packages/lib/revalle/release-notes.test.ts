import { describe, expect, it } from 'vitest';

import { RELEASE_NOTES, releaseNotesStatus, releaseNumber } from './release-notes';

// v.65: o selo "Novo" e o aviso das Novidades, pela última versão que a pessoa abriu e pela última cujo aviso fechou.
describe('releaseNotesStatus', () => {
  const latest = RELEASE_NOTES[0].version;
  const previous = RELEASE_NOTES[1].version;

  it('quem nunca abriu (ou abriu a versão anterior) vê o selo e o aviso', () => {
    expect(releaseNotesStatus(null)).toMatchObject({ latestVersion: latest, isNew: true, showBanner: true });
    expect(releaseNotesStatus({ seenVersion: previous, bannerDismissedVersion: previous })).toMatchObject({
      isNew: true,
      showBanner: true,
    });
  });

  it('fechar o aviso tira só o aviso; abrir a página tira os dois', () => {
    expect(releaseNotesStatus({ seenVersion: previous, bannerDismissedVersion: latest })).toMatchObject({
      isNew: true,
      showBanner: false,
    });
    expect(releaseNotesStatus({ seenVersion: latest, bannerDismissedVersion: null })).toMatchObject({
      isNew: false,
      showBanner: false,
    });
  });

  it('a versão vista mais nova que a do código (volta para a anterior) conta como vista', () => {
    const next = `v.${releaseNumber(latest) + 1}`;

    expect(releaseNotesStatus({ seenVersion: next, bannerDismissedVersion: null }).isNew).toBe(false);
    expect(releaseNumber('v.65')).toBe(65);
    expect(releaseNumber('lixo')).toBe(0);
  });
});
