import { prisma } from '@documenso/prisma';

import { RELEASE_NOTES, releaseNotesStatus } from '../../../revalle/release-notes';

/** v.65: o selo "Novo" e o aviso das Novidades para a pessoa (a versão mais recente é a primeira do registro). */
export const getReleaseNotesStatus = async (userId: number) => {
  const seen = await prisma.revalleReleaseSeen.findUnique({
    where: { userId },
    select: { seenVersion: true, bannerDismissedVersion: true },
  });

  return releaseNotesStatus(seen);
};

const latestVersion = () => RELEASE_NOTES[0].version;

/** v.65: a pessoa abriu a página Novidades: o selo e o aviso somem até a próxima versão. */
export const markReleaseNotesSeen = async (userId: number) => {
  const version = latestVersion();
  const now = new Date();

  await prisma.revalleReleaseSeen.upsert({
    where: { userId },
    create: { userId, seenVersion: version, seenAt: now, bannerDismissedVersion: version, bannerDismissedAt: now },
    update: { seenVersion: version, seenAt: now, bannerDismissedVersion: version, bannerDismissedAt: now },
  });

  return await getReleaseNotesStatus(userId);
};

/** v.65: a pessoa fechou o aviso: ele some até a próxima versão (o selo "Novo" fica até ela abrir a página). */
export const dismissReleaseNotesBanner = async (userId: number) => {
  const version = latestVersion();
  const now = new Date();

  await prisma.revalleReleaseSeen.upsert({
    where: { userId },
    create: { userId, bannerDismissedVersion: version, bannerDismissedAt: now },
    update: { bannerDismissedVersion: version, bannerDismissedAt: now },
  });

  return await getReleaseNotesStatus(userId);
};
