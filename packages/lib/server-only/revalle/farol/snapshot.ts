import { prisma } from '@documenso/prisma';
import { RevalleFarolSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  type FarolMonth,
  type FarolMonthState,
  farolMonthState,
  lastClosedFarolMonth,
  previousFarolMonth,
} from '../../../revalle/farol/month';
import { FAROL_ALL_UNITS, parseFarolData, type TFarolData } from '../../../revalle/farol/types';
import { computeFarolData, listFarolUnits, resolveFarolUnit } from './compute';

/**
 * REVALLE (v.30): retratos do farol mensal. Mês fechado com retrato: os números gravados (congelados). Mês fechado sem
 * retrato (anterior à v.30, ou unidade criada depois): calculado na hora, sem gravar, até o admin clicar "Recalcular".
 * Mês corrente: sempre calculado na hora ("parcial").
 */

export type FarolSnapshotInfo = { generatedAt: Date; source: RevalleFarolSource };

export type FarolView = {
  month: FarolMonth;
  state: FarolMonthState;
  unitKey: string;
  data: TFarolData;
  previous: TFarolData | null;
  /** Retrato gravado do mês; nulo = números calculados agora. */
  snapshot: FarolSnapshotInfo | null;
};

const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Unidade não encontrada.' });

const readSnapshot = async (month: FarolMonth, unitKey: string) => {
  const row = await prisma.revalleFarolSnapshot.findUnique({
    where: { month_unitKey: { month, unitKey } },
    select: { data: true, generatedAt: true, source: true },
  });

  const data = row ? parseFarolData(row.data) : null;

  return row && data ? { data, info: { generatedAt: row.generatedAt, source: row.source } } : null;
};

/** Os números de um mês: o retrato (mês fechado) ou o cálculo agora. */
const loadMonth = async ({
  month,
  unitKey,
  unitOrgId,
  unitName,
  now,
}: {
  month: FarolMonth;
  unitKey: string;
  unitOrgId: string | null;
  unitName: string;
  now: Date;
}) => {
  if (farolMonthState(month, now) === 'closed') {
    const snapshot = await readSnapshot(month, unitKey);

    if (snapshot) {
      return { data: snapshot.data, snapshot: snapshot.info };
    }
  }

  return { data: await computeFarolData({ month, unitKey, unitOrgId, unitName, now }), snapshot: null };
};

export const getFarolView = async ({
  month,
  unitKey,
  now = new Date(),
}: {
  month: FarolMonth;
  unitKey: string;
  now?: Date;
}): Promise<FarolView> => {
  const state = farolMonthState(month, now);

  if (state === 'future') {
    throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'Esse mês ainda não começou.' });
  }

  const unit = await resolveFarolUnit(unitKey);

  if (!unit) {
    throw notFound();
  }

  const [current, previous] = await Promise.all([
    loadMonth({ month, unitKey, ...unit, now }),
    loadMonth({ month: previousFarolMonth(month), unitKey, ...unit, now }),
  ]);

  return {
    month,
    state,
    unitKey,
    data: current.data,
    previous: previous.data,
    snapshot: current.snapshot,
  };
};

/** "Recalcular" do admin: só mês fechado; grava (ou regrava) o retrato com quem pediu. */
export const recalculateFarolSnapshot = async ({
  month,
  unitKey,
  actorId,
  now = new Date(),
}: {
  month: FarolMonth;
  unitKey: string;
  actorId: number;
  now?: Date;
}): Promise<FarolSnapshotInfo> => {
  if (farolMonthState(month, now) !== 'closed') {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Só um mês fechado tem retrato. O mês corrente é calculado a cada abertura.',
    });
  }

  const unit = await resolveFarolUnit(unitKey);

  if (!unit) {
    throw notFound();
  }

  const data = await computeFarolData({ month, unitKey, ...unit, now });

  const row = await prisma.revalleFarolSnapshot.upsert({
    where: { month_unitKey: { month, unitKey } },
    create: { month, unitKey, data, source: RevalleFarolSource.ADMIN, generatedById: actorId, generatedAt: now },
    update: { data, source: RevalleFarolSource.ADMIN, generatedById: actorId, generatedAt: now },
    select: { generatedAt: true, source: true },
  });

  return { generatedAt: row.generatedAt, source: row.source };
};

/**
 * Job do dia 1: grava o retrato do mês que fechou, de todas as unidades juntas e de cada unidade. Retrato que já existe
 * não muda (o job pode rodar de novo sem mexer nos números congelados). Devolve só contagens, para o log.
 */
export const writeMonthlyFarolSnapshots = async ({ now = new Date() }: { now?: Date } = {}) => {
  const month = lastClosedFarolMonth(now);
  const units = await listFarolUnits();
  const targets = [{ key: FAROL_ALL_UNITS }, ...units];

  let written = 0;
  let skipped = 0;
  let failed = 0;

  for (const target of targets) {
    try {
      const existing = await prisma.revalleFarolSnapshot.findUnique({
        where: { month_unitKey: { month, unitKey: target.key } },
        select: { id: true },
      });

      if (existing) {
        skipped += 1;
        continue;
      }

      const unit = await resolveFarolUnit(target.key);

      if (!unit) {
        skipped += 1;
        continue;
      }

      const data = await computeFarolData({ month, unitKey: target.key, ...unit, now });

      const { count } = await prisma.revalleFarolSnapshot.createMany({
        data: [{ month, unitKey: target.key, data, source: RevalleFarolSource.JOB, generatedAt: now }],
        skipDuplicates: true,
      });

      written += count;
      skipped += 1 - count;
    } catch {
      failed += 1;
    }
  }

  return { month, written, skipped, failed };
};
