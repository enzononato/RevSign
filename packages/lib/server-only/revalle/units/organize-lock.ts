import { prisma } from '@documenso/prisma';

/** Chave da trava de "Organizar pelo RH" (uma por banco). */
const ORGANIZE_LOCK_KEY = 'revalle:people:organize-by-hr';

/** Até quanto tempo a trava pode ficar presa (a transação que a segura só espera o trabalho). */
const ORGANIZE_LOCK_TIMEOUT_MS = 60 * 60 * 1000;

/**
 * Uma chamada por vez no banco inteiro, entre "Organizar pelo RH", (v.30) "Reparar a mudança de 01/12" e (v.32) criar ou
 * mudar os times padrão, "Juntar em…", remover time antigo e "Levar os documentos para o time de cada pessoa": a trava
 * `pg_try_advisory_xact_lock` fica numa transação só dela, aberta até o fim; a segunda chamada (outra aba, outro admin, o
 * clique de novo depois de um tempo esgotado no proxy) volta na hora com `busy` e não faz nada.
 */
export const withOrganizeLock = async <T>(work: () => Promise<T>, busy: T, logLabel: string): Promise<T> =>
  await prisma.$transaction(
    async (lockTx) => {
      const [lock] = await lockTx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${ORGANIZE_LOCK_KEY})) AS locked
      `;

      if (!lock?.locked) {
        console.info(`[revalle] ${logLabel}: já em andamento (REVALLE_ORGANIZE_BUSY).`);

        return busy;
      }

      return await work();
    },
    { maxWait: 10_000, timeout: ORGANIZE_LOCK_TIMEOUT_MS },
  );
