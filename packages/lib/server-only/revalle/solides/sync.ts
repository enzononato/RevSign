import { prisma } from '@documenso/prisma';

import { getAllowedSignupDomains } from '../../../constants/auth';
import { isEmailDomainAllowed } from '../../../revalle/email-domain';
import {
  HR_STATUS_ACTIVE,
  hrNameKey,
  isSuspiciousDrop,
  mapSolidesRecords,
  type SolidesPerson,
  todayInBahia,
} from '../../../revalle/solides-person';
import { env } from '../../../utils/env';
import { getHrBirthDateSecret, hrBirthDateKey } from '../colaboradores/birth-date-key';
import { fetchAllSolidesPeople, SOLIDES_DEFAULT_BASE_URL, SolidesError, type SolidesFetch } from './client';

/**
 * REVALLE (v.55): sincronização da cópia local com o Sólides. Lê a lista inteira, confere e troca tudo numa transação;
 * qualquer falha deixa a cópia anterior como estava e grava só o código do erro. Uma de cada vez (`runningSince`).
 * Nada de CPF, nome, e-mail ou token no log.
 */

const STATE_ID = 1;
// Uma sincronização presa (processo morto no meio) libera a trava depois disto.
const STALE_RUN_MS = 15 * 60 * 1000;
// Atualização pedida quando um CPF não é achado: no máximo uma a cada 10 minutos.
export const SOLIDES_ON_DEMAND_INTERVAL_MS = 10 * 60 * 1000;

export type SolidesSyncErrorCode =
  | SolidesError['code']
  | 'SOLIDES_EMPTY'
  | 'SOLIDES_SUSPICIOUS_DROP'
  | 'SOLIDES_NO_SECRET'
  | 'SOLIDES_SAVE_FAILED'
  | 'SOLIDES_UNEXPECTED';

export type SolidesSyncResult =
  | { status: 'SKIPPED'; reason: 'NOT_CONFIGURED' | 'RUNNING' | 'TOO_SOON' }
  | { status: 'OK'; people: number; active: number; skipped: number }
  | { status: 'ERROR'; code: SolidesSyncErrorCode };

export type SolidesConfig = { token: string; baseUrl: string };

/** Token e endereço do Sólides; null sem token (a base do RH continua a antiga, `COLABORADORES_DATABASE_URL`). */
export const getSolidesConfig = (): SolidesConfig | null => {
  const token = env('NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN')?.trim();

  if (!token) {
    return null;
  }

  return { token, baseUrl: env('NEXT_PRIVATE_REVALLE_SOLIDES_URL')?.trim() || SOLIDES_DEFAULT_BASE_URL };
};

export const isSolidesConfigured = () => getSolidesConfig() !== null;

const ensureState = async () => {
  await prisma.revalleHrSyncState.upsert({ where: { id: STATE_ID }, create: { id: STATE_ID }, update: {} });
};

/**
 * Pega a trava. `minIntervalMs`: só se a última tentativa for mais antiga que isto (a atualização pedida por um CPF não
 * achado). Atômico: dois processos ao mesmo tempo, só um pega.
 */
const claim = async (now: Date, minIntervalMs?: number): Promise<'CLAIMED' | 'RUNNING' | 'TOO_SOON'> => {
  await ensureState();

  const staleBefore = new Date(now.getTime() - STALE_RUN_MS);
  const { count } = await prisma.revalleHrSyncState.updateMany({
    where: {
      id: STATE_ID,
      OR: [{ runningSince: null }, { runningSince: { lt: staleBefore } }],
      ...(minIntervalMs
        ? {
            AND: [
              {
                OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: new Date(now.getTime() - minIntervalMs) } }],
              },
            ],
          }
        : {}),
    },
    data: { runningSince: now, lastAttemptAt: now },
  });

  if (count === 1) {
    return 'CLAIMED';
  }

  const state = await prisma.revalleHrSyncState.findUnique({ where: { id: STATE_ID } });

  return state?.runningSince && state.runningSince >= staleBefore ? 'RUNNING' : 'TOO_SOON';
};

/** A trava é desta rodada (`runningSince` = o início dela)? Outra pode ter pegado a trava vencida (15 min). */
const ownLock = (now: Date) => ({ id: STATE_ID, runningSince: now });

class SolidesLockLostError extends Error {}

const finishWithError = async (code: SolidesSyncErrorCode, now: Date): Promise<SolidesSyncResult> => {
  // Só solta a trava (e grava o erro) se ela ainda for desta rodada.
  await prisma.revalleHrSyncState
    .updateMany({ where: ownLock(now), data: { runningSince: null, lastErrorCode: code, lastErrorAt: now } })
    .catch(() => undefined);

  console.error(`[revalle] Sólides: sincronização não aplicada (${code}). A cópia anterior continua valendo.`);

  return { status: 'ERROR', code };
};

/** Só e-mail da empresa fica na cópia: o do Sólides é quase sempre pessoal e o portão o trata como o e-mail da empresa. */
export const companyEmailOnly = (email: string | null, allowedDomains: string[]): string | null => {
  if (!email || allowedDomains.length === 0) {
    return null;
  }

  return isEmailDomainAllowed(email, allowedDomains) ? email : null;
};

const toRow = (person: SolidesPerson, secret: string, allowedDomains: string[], now: Date) => ({
  cpf: person.cpf,
  solidesId: person.solidesId,
  name: person.name,
  nameKey: hrNameKey(person.name),
  birthDateKey: person.birthDate ? hrBirthDateKey(person.cpf, person.birthDate, secret) : null,
  position: person.position,
  sector: person.sector,
  department: person.department,
  unit: person.unit,
  registration: person.registration,
  email: companyEmailOnly(person.email, allowedDomains),
  status: person.status,
  syncedAt: now,
});

/**
 * v.60: o e-mail do Sólides como está (quase sempre pessoal), numa tabela à parte: só o código dos termos da aba
 * Formulários lê. Um por CPF.
 */
const toPersonalEmailRows = (people: SolidesPerson[], now: Date) => {
  const byCpf = new Map<string, string>();

  for (const person of people) {
    if (person.email && !byCpf.has(person.cpf)) {
      byCpf.set(person.cpf, person.email);
    }
  }

  return [...byCpf].map(([cpf, email]) => ({ cpf, email, syncedAt: now }));
};

export const syncSolides = async ({
  minIntervalMs,
  fetchImpl,
  now = new Date(),
}: {
  minIntervalMs?: number;
  fetchImpl?: SolidesFetch;
  now?: Date;
} = {}): Promise<SolidesSyncResult> => {
  const config = getSolidesConfig();

  if (!config) {
    return { status: 'SKIPPED', reason: 'NOT_CONFIGURED' };
  }

  const claimed = await claim(now, minIntervalMs);

  if (claimed !== 'CLAIMED') {
    return { status: 'SKIPPED', reason: claimed };
  }

  try {
    return await runClaimed(config, now, fetchImpl);
  } catch {
    // Qualquer erro inesperado solta a trava e aparece no quadro, em vez de deixar "Atualizando..." por 15 minutos.
    return await finishWithError('SOLIDES_UNEXPECTED', now);
  }
};

const runClaimed = async (
  config: SolidesConfig,
  now: Date,
  fetchImpl: SolidesFetch | undefined,
): Promise<SolidesSyncResult> => {
  const secret = getHrBirthDateSecret();

  if (!secret) {
    return await finishWithError('SOLIDES_NO_SECRET', now);
  }

  let records: unknown[];

  try {
    records = await fetchAllSolidesPeople({ baseUrl: config.baseUrl, token: config.token, fetchImpl });
  } catch (error) {
    return await finishWithError(error instanceof SolidesError ? error.code : 'SOLIDES_NETWORK', now);
  }

  const { people, skipped } = mapSolidesRecords(records, todayInBahia(now));
  const active = people.filter((person) => person.status === HR_STATUS_ACTIVE).length;
  const state = await prisma.revalleHrSyncState.findUnique({ where: { id: STATE_ID } });
  const previousActive = state?.lastSuccessAt ? state.activeCount : 0;

  if (people.length === 0) {
    return await finishWithError('SOLIDES_EMPTY', now);
  }

  if (isSuspiciousDrop(previousActive, active, people.length)) {
    console.error(
      `[revalle] Sólides: a leitura derrubaria os ativos de ${previousActive} para ${active}; nada foi trocado.`,
    );

    return await finishWithError('SOLIDES_SUSPICIOUS_DROP', now);
  }

  const allowedDomains = getAllowedSignupDomains();
  const rows = people.map((person) => toRow(person, secret, allowedDomains, now));
  const personalEmails = toPersonalEmailRows(people, now);

  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.revalleHrPerson.deleteMany({});

        for (let index = 0; index < rows.length; index += 1000) {
          await tx.revalleHrPerson.createMany({ data: rows.slice(index, index + 1000) });
        }

        await tx.revalleHrPersonalEmail.deleteMany({});

        for (let index = 0; index < personalEmails.length; index += 1000) {
          await tx.revalleHrPersonalEmail.createMany({ data: personalEmails.slice(index, index + 1000) });
        }

        const { count } = await tx.revalleHrSyncState.updateMany({
          where: ownLock(now),
          data: {
            runningSince: null,
            lastSuccessAt: now,
            lastErrorCode: null,
            lastErrorAt: null,
            peopleCount: rows.length,
            activeCount: active,
            skippedCount: skipped,
          },
        });

        // A trava venceu e outra rodada a pegou: desfaz tudo, a outra grava a cópia dela.
        if (count !== 1) {
          throw new SolidesLockLostError();
        }
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (error instanceof SolidesLockLostError) {
      console.error('[revalle] Sólides: a trava venceu durante a leitura; esta rodada não gravou nada.');

      return { status: 'ERROR', code: 'SOLIDES_SAVE_FAILED' };
    }

    return await finishWithError('SOLIDES_SAVE_FAILED', now);
  }

  console.info(`[revalle] Sólides: ${rows.length} pessoa(s), ${active} ativa(s), ${skipped} registro(s) pulado(s).`);

  return { status: 'OK', people: rows.length, active, skipped };
};

/**
 * Atualização em segundo plano quando um CPF não é achado (contratado hoje): no máximo uma a cada 10 minutos, sem fazer
 * quem pediu esperar. Também roda quando a cópia ainda está vazia.
 */
export const requestSolidesRefresh = () => {
  if (!isSolidesConfigured()) {
    return;
  }

  void syncSolides({ minIntervalMs: SOLIDES_ON_DEMAND_INTERVAL_MS }).catch(() => {
    console.error('[revalle] Sólides: atualização pedida falhou.');
  });
};

export type SolidesSyncStatus = {
  configured: boolean;
  running: boolean;
  lastSuccessAt: Date | null;
  lastAttemptAt: Date | null;
  lastErrorCode: string | null;
  lastErrorAt: Date | null;
  peopleCount: number;
  activeCount: number;
  skippedCount: number;
};

export const getSolidesSyncStatus = async (now: Date = new Date()): Promise<SolidesSyncStatus> => {
  const state = await prisma.revalleHrSyncState.findUnique({ where: { id: STATE_ID } });
  const staleBefore = new Date(now.getTime() - STALE_RUN_MS);

  return {
    configured: isSolidesConfigured(),
    running: Boolean(state?.runningSince && state.runningSince >= staleBefore),
    lastSuccessAt: state?.lastSuccessAt ?? null,
    lastAttemptAt: state?.lastAttemptAt ?? null,
    lastErrorCode: state?.lastErrorCode ?? null,
    lastErrorAt: state?.lastErrorAt ?? null,
    peopleCount: state?.peopleCount ?? 0,
    activeCount: state?.activeCount ?? 0,
    skippedCount: state?.skippedCount ?? 0,
  };
};

/** A cópia já foi preenchida ao menos uma vez? Antes disso o RevSign trata a base do RH como fora do ar. */
export const hasSolidesCopy = async (): Promise<boolean> => {
  const state = await prisma.revalleHrSyncState.findUnique({
    where: { id: STATE_ID },
    select: { lastSuccessAt: true },
  });

  return Boolean(state?.lastSuccessAt);
};

/** v.72: a cópia foi feita antes de existir o departamento? (a subida pede uma sincronização, sem esperar a hora). */
export const isSolidesCopyWithoutDepartment = async (): Promise<boolean> =>
  (await prisma.revalleHrPerson.findFirst({ where: { department: { not: null } }, select: { cpf: true } })) === null;
