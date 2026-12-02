import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';

import { type FarolMonth, farolMonthRange } from '../../../revalle/farol/month';
import { FAROL_ALL_UNITS, FAROL_DATA_VERSION, type TFarolData, type TFarolRankRow } from '../../../revalle/farol/types';

/**
 * REVALLE (v.30): os números do farol mensal, calculados no banco (só leitura, consultas agregadas). Limites do mês em
 * America/Bahia (`farolMonthRange`). Com uma unidade escolhida, vale o que é dos times da unidade (documentos e notas) e
 * quem é membro dela (pessoas). Nada de nome, e-mail ou CPF de pessoa sai daqui: só contagens e nomes de unidade e time.
 * O que cada número quer dizer: `revalle/docs/farol.md`.
 */

export const FAROL_ALL_UNITS_LABEL = 'Todas as unidades';
export const FAROL_OUTSIDE_UNITS_KEY = 'outros';
export const FAROL_OUTSIDE_UNITS_LABEL = 'Fora das unidades';

type Range = { start: Date; end: Date };

export type FarolUnitOption = { key: string; name: string };

/** As unidades do filtro (as organizações marcadas como unidade), por nome. */
export const listFarolUnits = async (): Promise<FarolUnitOption[]> => {
  const units = await prisma.revalleUnit.findMany({
    select: { organisationId: true, organisation: { select: { name: true } } },
  });

  return units
    .map((unit) => ({ key: unit.organisationId, name: unit.organisation.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
};

// As colunas são `timestamp` sem fuso gravadas em UTC (padrão do Prisma): o limite vai como texto ISO convertido para UTC
// no próprio SQL, para não depender do fuso da sessão do banco.
const ts = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

const toNumber = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));

const toHours = (value: unknown) => {
  if (value === null || value === undefined) {
    return null;
  }

  const hours = Number(value);

  return Number.isFinite(hours) ? Math.round(hours * 10) / 10 : null;
};

// Data de envio = o primeiro evento DOCUMENT_SENT; sem ele (concluído direto no envio), a criação. É a mesma data que a
// lista "Notas fiscais" usa no filtro de datas.
const SENT_AT = Prisma.sql`COALESCE((SELECT min(l."createdAt") FROM "DocumentAuditLog" l WHERE l."envelopeId" = e.id AND l.type = 'DOCUMENT_SENT'), e."createdAt")`;

/** Filtro da unidade sobre o time do documento (`t`). */
const teamUnitFilter = (unitOrgId: string | null) =>
  unitOrgId ? Prisma.sql`AND t."organisationId" = ${unitOrgId}` : Prisma.empty;

/** Filtro da unidade sobre uma pessoa (membro da organização da unidade). */
const userUnitFilter = (column: Prisma.Sql, unitOrgId: string | null) =>
  unitOrgId
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM "OrganisationMember" om WHERE om."userId" = ${column} AND om."organisationId" = ${unitOrgId})`
    : Prisma.empty;

/**
 * Documentos enviados no mês (saíram do rascunho, qualquer tipo de documento, excluídos depois também contam). O
 * `updatedAt >= início` só corta caminho: o envio muda o documento, então quem foi enviado no mês foi alterado no mês.
 */
const sentInMonthCte = ({ start, end }: Range, unitOrgId: string | null) => Prisma.sql`
  sent AS (
    SELECT
      e.id,
      e."teamId" AS team_id,
      t."organisationId" AS org_id,
      (c."isInvoice" = 'YES') AS is_invoice,
      (c."previousEnvelopeId" IS NULL) AS is_original,
      ${SENT_AT} AS sent_at
    FROM "Envelope" e
    JOIN "Team" t ON t.id = e."teamId"
    LEFT JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = e.id
    WHERE e.type = 'DOCUMENT'
      AND e.status <> 'DRAFT'
      AND e."createdAt" < ${ts(end)}
      AND e."updatedAt" >= ${ts(start)}
      ${teamUnitFilter(unitOrgId)}
  ),
  sent_in_month AS (
    SELECT * FROM sent WHERE sent_at >= ${ts(start)} AND sent_at < ${ts(end)}
  )
`;

type SentRow = { team_id: number; org_id: string; is_invoice: boolean | null; is_original: boolean | null };

const loadSent = async (range: Range, unitOrgId: string | null) =>
  await prisma.$queryRaw<SentRow[]>`
    WITH ${sentInMonthCte(range, unitOrgId)}
    SELECT team_id, org_id, is_invoice, is_original FROM sent_in_month
  `;

const isOriginalInvoice = (row: Pick<SentRow, 'is_invoice' | 'is_original'>) =>
  row.is_invoice === true && row.is_original === true;

const loadPeople = async ({ start, end }: Range, unitOrgId: string | null) => {
  const [active, signedIn, newAccounts, inactivated] = await Promise.all([
    // Ativa no fim do mês: o último evento de inativação/reativação antes do fim diz; sem evento antes, o primeiro depois
    // (inativada depois = estava ativa); sem nenhum evento, a situação de hoje.
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "User" u
      LEFT JOIN LATERAL (
        SELECT ev.action::text AS action FROM "RevalleUserStatusEvent" ev
        WHERE ev."userId" = u.id AND ev.action IN ('INACTIVATED', 'REACTIVATED') AND ev."createdAt" < ${ts(end)}
        ORDER BY ev."createdAt" DESC LIMIT 1
      ) before_end ON true
      LEFT JOIN LATERAL (
        SELECT ev.action::text AS action FROM "RevalleUserStatusEvent" ev
        WHERE ev."userId" = u.id AND ev.action IN ('INACTIVATED', 'REACTIVATED') AND ev."createdAt" >= ${ts(end)}
        ORDER BY ev."createdAt" ASC LIMIT 1
      ) after_end ON true
      WHERE u."createdAt" < ${ts(end)}
        ${userUnitFilter(Prisma.sql`u.id`, unitOrgId)}
        AND CASE
          WHEN before_end.action IS NOT NULL THEN before_end.action = 'REACTIVATED'
          WHEN after_end.action IS NOT NULL THEN after_end.action = 'INACTIVATED'
          ELSE NOT u.disabled
        END
    `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(DISTINCT l."userId") AS count
      FROM "UserSecurityAuditLog" l
      WHERE l.type = 'SIGN_IN' AND l."createdAt" >= ${ts(start)} AND l."createdAt" < ${ts(end)}
        ${userUnitFilter(Prisma.sql`l."userId"`, unitOrgId)}
    `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "User" u
      WHERE u."createdAt" >= ${ts(start)} AND u."createdAt" < ${ts(end)}
        ${userUnitFilter(Prisma.sql`u.id`, unitOrgId)}
    `,
    prisma.$queryRaw<{ source: string; count: bigint }[]>`
      SELECT ev.source::text AS source, count(DISTINCT ev."userId") AS count
      FROM "RevalleUserStatusEvent" ev
      WHERE ev.action = 'INACTIVATED' AND ev."createdAt" >= ${ts(start)} AND ev."createdAt" < ${ts(end)}
        ${userUnitFilter(Prisma.sql`ev."userId"`, unitOrgId)}
      GROUP BY 1
    `,
  ]);

  const bySource = new Map(inactivated.map((row) => [row.source, toNumber(row.count)]));

  return {
    activeAtEnd: toNumber(active[0]?.count),
    signedIn: toNumber(signedIn[0]?.count),
    newAccounts: toNumber(newAccounts[0]?.count),
    inactivatedByHr: bySource.get('HR_SYNC') ?? 0,
    inactivatedByAdmin: bySource.get('ADMIN') ?? 0,
  };
};

const loadDocuments = async (sentRows: SentRow[], { start, end }: Range, unitOrgId: string | null) => {
  const unit = teamUnitFilter(unitOrgId);

  const [completed, rejected, cancelled] = await Promise.all([
    prisma.$queryRaw<{ count: bigint; avg_seconds: number | null }[]>`
      SELECT count(*) AS count, avg(GREATEST(0, extract(epoch FROM (e."completedAt" - ${SENT_AT}))))::float8 AS avg_seconds
      FROM "Envelope" e
      JOIN "Team" t ON t.id = e."teamId"
      WHERE e.type = 'DOCUMENT' AND e.status = 'COMPLETED'
        AND e."completedAt" >= ${ts(start)} AND e."completedAt" < ${ts(end)}
        ${unit}
    `,
    // A recusa grava `signedAt` em quem recusou.
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(DISTINCT r."envelopeId") AS count
      FROM "Recipient" r
      JOIN "Envelope" e ON e.id = r."envelopeId"
      JOIN "Team" t ON t.id = e."teamId"
      WHERE r."signingStatus" = 'REJECTED' AND r."signedAt" >= ${ts(start)} AND r."signedAt" < ${ts(end)}
        AND e.type = 'DOCUMENT'
        ${unit}
    `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "Envelope" e
      JOIN "Team" t ON t.id = e."teamId"
      WHERE e.type = 'DOCUMENT' AND e.status = 'CANCELLED' AND e."updatedAt" >= ${ts(start)}
        AND COALESCE(
          (SELECT max(l."createdAt") FROM "DocumentAuditLog" l WHERE l."envelopeId" = e.id AND l.type = 'DOCUMENT_CANCELLED'),
          e."updatedAt"
        ) >= ${ts(start)}
        AND COALESCE(
          (SELECT max(l."createdAt") FROM "DocumentAuditLog" l WHERE l."envelopeId" = e.id AND l.type = 'DOCUMENT_CANCELLED'),
          e."updatedAt"
        ) < ${ts(end)}
        ${unit}
    `,
  ]);

  const avgSeconds = completed[0]?.avg_seconds ?? null;

  return {
    sent: sentRows.length,
    completed: toNumber(completed[0]?.count),
    rejected: toNumber(rejected[0]?.count),
    cancelled: toNumber(cancelled[0]?.count),
    avgHoursToComplete: avgSeconds === null ? null : toHours(Number(avgSeconds) / 3600),
  };
};

/**
 * Sobe a cadeia de versões (`previousEnvelopeId`) de cada envio de `start_set(env_id)` até a primeira versão que ainda
 * existe: `roots(env_id, root_id)`. Vai junto num `WITH RECURSIVE`.
 */
const CHAIN_ROOTS = Prisma.sql`
  chain AS (
    SELECT s.env_id, c."envelopeId" AS cur_id, c."previousEnvelopeId" AS prev_id, 0 AS depth
    FROM start_set s
    JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = s.env_id
    UNION ALL
    SELECT ch.env_id, c."envelopeId", c."previousEnvelopeId", ch.depth + 1
    FROM chain ch
    JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = ch.prev_id
    WHERE ch.depth < 50
  ),
  roots AS (
    SELECT DISTINCT ON (env_id) env_id, cur_id AS root_id FROM chain ORDER BY env_id, depth DESC
  )
`;

/**
 * Notas fiscais. "Enviadas" conta o envio original (as novas versões de "Corrigir conta" ou do centro entram em
 * "Corrigidas"). "Aprovadas" e "Centro validado" contam cada nota uma vez, pela versão mais recente: a nota corrigida
 * antes da aprovação (a original fica substituída sem aprovação e a nova nasce aprovada) conta pela nova versão, e o tempo
 * da aprovação vai do envio da primeira versão.
 */
const loadInvoices = async (sentRows: SentRow[], range: Range, unitOrgId: string | null) => {
  const { start, end } = range;
  const unit = teamUnitFilter(unitOrgId);

  const [approved, validated, corrected, checks, receita] = await Promise.all([
    // Aprovada no mês: a versão mais recente da nota (sem sucessora), com todas as notas (arquivos NF) do envio aprovadas
    // e a última aprovação no mês. Uma cadeia tem uma versão mais recente só: nada conta duas vezes. A aprovação copiada
    // na correção do centro fica com a data antiga e não conta de novo.
    prisma.$queryRaw<{ count: bigint; avg_seconds: number | null }[]>`
      WITH RECURSIVE approvals AS (
        SELECT f."envelopeId" AS env_id, max(f."approvedAt") AS approved_at
        FROM "RevalleInvoiceFile" f
        WHERE f.kind = 'NF'
          AND f."envelopeId" IN (
            SELECT f2."envelopeId" FROM "RevalleInvoiceFile" f2
            WHERE f2.kind = 'NF' AND f2."approvedAt" >= ${ts(start)} AND f2."approvedAt" < ${ts(end)}
          )
        GROUP BY f."envelopeId"
        HAVING bool_and(f."approvedAt" IS NOT NULL) AND max(f."approvedAt") >= ${ts(start)} AND max(f."approvedAt") < ${ts(end)}
      ),
      start_set AS (
        SELECT a.env_id, a.approved_at
        FROM approvals a
        JOIN "Envelope" hv ON hv.id = a.env_id
        JOIN "Team" t ON t.id = hv."teamId"
        JOIN "RevalleInvoiceClassification" hc ON hc."envelopeId" = hv.id
        WHERE hc."isInvoice" = 'YES' AND hc."financeStatus" = 'APPROVED' AND hc."supersededByEnvelopeId" IS NULL
          ${unit}
      ),
      ${CHAIN_ROOTS}
      SELECT count(*) AS count, avg(GREATEST(0, extract(epoch FROM (s.approved_at - ${SENT_AT}))))::float8 AS avg_seconds
      FROM start_set s
      JOIN roots r ON r.env_id = s.env_id
      JOIN "Envelope" e ON e.id = r.root_id
    `,
    // Centro validado no mês: cada nota uma vez (pela primeira versão da cadeia), em qualquer versão.
    prisma.$queryRaw<{ count: bigint }[]>`
      WITH RECURSIVE start_set AS (
        SELECT DISTINCT f."envelopeId" AS env_id
        FROM "RevalleInvoiceFile" f
        JOIN "Envelope" hv ON hv.id = f."envelopeId"
        JOIN "Team" t ON t.id = hv."teamId"
        JOIN "RevalleInvoiceClassification" hc ON hc."envelopeId" = hv.id
        WHERE f.kind = 'NF' AND f."costCenterValidatedAt" >= ${ts(start)} AND f."costCenterValidatedAt" < ${ts(end)}
          AND hc."isInvoice" = 'YES'
          ${unit}
      ),
      ${CHAIN_ROOTS}
      SELECT count(DISTINCT r.root_id) AS count FROM roots r
    `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "RevalleInvoiceClassification" c
      JOIN "Envelope" e ON e.id = c."envelopeId"
      JOIN "Team" t ON t.id = e."teamId"
      WHERE c."supersededAt" >= ${ts(start)} AND c."supersededAt" < ${ts(end)}
        ${unit}
    `,
    // Conferência (v.29) das notas enviadas no mês: uma por arquivo de nota.
    prisma.$queryRaw<{ status: string; count: bigint }[]>`
      WITH ${sentInMonthCte(range, unitOrgId)}
      SELECT ch.status::text AS status, count(*) AS count
      FROM "RevalleInvoiceCheck" ch
      JOIN "RevalleInvoiceFile" f ON f.id = ch."invoiceFileId"
      JOIN sent_in_month s ON s.id = ch."envelopeId"
      WHERE f.kind = 'NF' AND s.is_invoice AND s.is_original
      GROUP BY 1
    `,
    // "Conferir na Receita": a marcação mais recente de cada nota, feita no mês.
    prisma.$queryRaw<{ result: string; count: bigint }[]>`
      SELECT ch."receitaResult"::text AS result, count(*) AS count
      FROM "RevalleInvoiceCheck" ch
      JOIN "Envelope" e ON e.id = ch."envelopeId"
      JOIN "Team" t ON t.id = e."teamId"
      WHERE ch."receitaResult" IS NOT NULL
        AND ch."receitaCheckedAt" >= ${ts(start)} AND ch."receitaCheckedAt" < ${ts(end)}
        ${unit}
      GROUP BY 1
    `,
  ]);

  const checkBy = new Map(checks.map((row) => [row.status, toNumber(row.count)]));
  const receitaBy = new Map(receita.map((row) => [row.result, toNumber(row.count)]));
  const avgSeconds = approved[0]?.avg_seconds ?? null;

  return {
    sent: sentRows.filter(isOriginalInvoice).length,
    approved: toNumber(approved[0]?.count),
    costCenterValidated: toNumber(validated[0]?.count),
    corrected: toNumber(corrected[0]?.count),
    avgHoursToApprove: avgSeconds === null ? null : toHours(Number(avgSeconds) / 3600),
    checkOk: checkBy.get('OK') ?? 0,
    checkAttention: checkBy.get('ATTENTION') ?? 0,
    checkIncomplete: checkBy.get('INCOMPLETE') ?? 0,
    receitaValid: receitaBy.get('VALID') ?? 0,
    receitaProblem: receitaBy.get('PROBLEM') ?? 0,
  };
};

const loadErrors = async ({ start, end }: Range, unitOrgId: string | null, now: Date) => {
  const unit = teamUnitFilter(unitOrgId);
  // Não selado: pronto para selar (todos assinaram, ou alguém recusou) e ainda pendente, com a última assinatura antes do
  // fim do mês e há mais de 1 hora (a selagem normal leva segundos). NF retida pelo Financeiro (aguardando aprovação ou
  // substituída) é esperada, não erro, como na página "Documentos não selados".
  const unsealedBefore = new Date(Math.min(end.getTime(), now.getTime() - 60 * 60 * 1000));

  const [email, bulk, unsealed] = await Promise.all([
    // E-mail não tem unidade: só no total.
    unitOrgId
      ? Promise.resolve(null)
      : prisma.$queryRaw<{ count: bigint }[]>`
          SELECT count(*) AS count FROM "BackgroundJob" j
          WHERE j.status = 'FAILED' AND j."jobId" LIKE 'send.%'
            AND j."submittedAt" >= ${ts(start)} AND j."submittedAt" < ${ts(end)}
        `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "RevalleBulkSendQueue" q
      JOIN "Envelope" e ON e.id = q."envelopeId"
      JOIN "Team" t ON t.id = e."teamId"
      WHERE q.status = 'FAILED' AND q."updatedAt" >= ${ts(start)} AND q."updatedAt" < ${ts(end)}
        ${unit}
    `,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      FROM "Envelope" e
      JOIN "Team" t ON t.id = e."teamId"
      LEFT JOIN "RevalleInvoiceClassification" c ON c."envelopeId" = e.id
      WHERE e.type = 'DOCUMENT' AND e.status = 'PENDING' AND e."deletedAt" IS NULL
        AND EXISTS (SELECT 1 FROM "Recipient" r WHERE r."envelopeId" = e.id)
        AND (
          NOT EXISTS (
            SELECT 1 FROM "Recipient" r
            WHERE r."envelopeId" = e.id AND r."signingStatus" <> 'SIGNED' AND r.role <> 'CC'
          )
          OR EXISTS (SELECT 1 FROM "Recipient" r WHERE r."envelopeId" = e.id AND r."signingStatus" = 'REJECTED')
        )
        AND (SELECT max(r."signedAt") FROM "Recipient" r WHERE r."envelopeId" = e.id) < ${ts(unsealedBefore)}
        AND NOT (
          c."isInvoice" IS NOT DISTINCT FROM 'YES'
          AND c."financeStatus" IN ('PENDING_APPROVAL', 'SUPERSEDED')
          AND NOT EXISTS (SELECT 1 FROM "Recipient" r WHERE r."envelopeId" = e.id AND r."signingStatus" = 'REJECTED')
        )
        ${unit}
    `,
  ]);

  return {
    emailFailed: email ? toNumber(email[0]?.count) : null,
    bulkSendFailed: toNumber(bulk[0]?.count),
    unsealed: toNumber(unsealed[0]?.count),
  };
};

type Counter = { documentsSent: number; invoicesSent: number; peopleSignedIn: number };

const emptyCounter = (): Counter => ({ documentsSent: 0, invoicesSent: 0, peopleSignedIn: 0 });

const byUsage = (a: TFarolRankRow, b: TFarolRankRow) =>
  b.documentsSent - a.documentsSent ||
  b.invoicesSent - a.invoicesSent ||
  b.peopleSignedIn - a.peopleSignedIn ||
  a.name.localeCompare(b.name, 'pt-BR');

/**
 * Ranking por unidade e por time (setor). Só unidades (organizações marcadas como unidade) e os times delas, com o nome;
 * documentos de fora das unidades somam numa linha só, sem nome (o nome de uma organização pessoal pode ser o de uma
 * pessoa). Pessoas que acessaram: membros da unidade ou do time que entraram no mês.
 */
const loadRanking = async (sentRows: SentRow[], { start, end }: Range, unitOrgId: string | null) => {
  const [units, teams, unitPeople, teamPeople] = await Promise.all([
    prisma.revalleUnit.findMany({
      where: unitOrgId ? { organisationId: unitOrgId } : {},
      select: { organisationId: true, organisation: { select: { name: true } } },
    }),
    prisma.team.findMany({
      where: { organisation: { revalleUnit: { isNot: null } }, ...(unitOrgId ? { organisationId: unitOrgId } : {}) },
      select: { id: true, name: true, organisationId: true },
    }),
    prisma.$queryRaw<{ key: string; count: bigint }[]>`
      SELECT om."organisationId" AS key, count(DISTINCT om."userId") AS count
      FROM "OrganisationMember" om
      JOIN "RevalleUnit" ru ON ru."organisationId" = om."organisationId"
      WHERE om."userId" IN (
        SELECT l."userId" FROM "UserSecurityAuditLog" l
        WHERE l.type = 'SIGN_IN' AND l."createdAt" >= ${ts(start)} AND l."createdAt" < ${ts(end)}
      )
      ${unitOrgId ? Prisma.sql`AND om."organisationId" = ${unitOrgId}` : Prisma.empty}
      GROUP BY 1
    `,
    prisma.$queryRaw<{ key: number; count: bigint }[]>`
      SELECT tg."teamId" AS key, count(DISTINCT om."userId") AS count
      FROM "TeamGroup" tg
      JOIN "OrganisationGroup" og ON og.id = tg."organisationGroupId" AND og.type = 'INTERNAL_TEAM'
      JOIN "OrganisationGroupMember" ogm ON ogm."groupId" = og.id
      JOIN "OrganisationMember" om ON om.id = ogm."organisationMemberId"
      JOIN "Team" t ON t.id = tg."teamId"
      JOIN "RevalleUnit" ru ON ru."organisationId" = t."organisationId"
      WHERE om."userId" IN (
        SELECT l."userId" FROM "UserSecurityAuditLog" l
        WHERE l.type = 'SIGN_IN' AND l."createdAt" >= ${ts(start)} AND l."createdAt" < ${ts(end)}
      )
      ${teamUnitFilter(unitOrgId)}
      GROUP BY 1
    `,
  ]);

  const unitNames = new Map(units.map((unit) => [unit.organisationId, unit.organisation.name]));
  const teamInfo = new Map(teams.map((team) => [team.id, team]));

  const unitCounters = new Map<string, Counter>(units.map((unit) => [unit.organisationId, emptyCounter()]));
  const teamCounters = new Map<number, Counter>();
  const outside = emptyCounter();

  for (const row of sentRows) {
    const invoice = isOriginalInvoice(row) ? 1 : 0;
    const unitCounter = unitCounters.get(row.org_id) ?? outside;

    unitCounter.documentsSent += 1;
    unitCounter.invoicesSent += invoice;

    if (teamInfo.has(row.team_id)) {
      const teamCounter = teamCounters.get(row.team_id) ?? emptyCounter();

      teamCounter.documentsSent += 1;
      teamCounter.invoicesSent += invoice;
      teamCounters.set(row.team_id, teamCounter);
    }
  }

  for (const row of unitPeople) {
    const counter = unitCounters.get(row.key);

    if (counter) {
      counter.peopleSignedIn = toNumber(row.count);
    }
  }

  for (const row of teamPeople) {
    const teamId = Number(row.key);

    if (teamInfo.has(teamId)) {
      const counter = teamCounters.get(teamId) ?? emptyCounter();

      counter.peopleSignedIn = toNumber(row.count);
      teamCounters.set(teamId, counter);
    }
  }

  const unitRows: TFarolRankRow[] = [...unitCounters.entries()].map(([key, counter]) => ({
    key,
    name: unitNames.get(key) ?? '',
    unitName: null,
    ...counter,
  }));

  if (!unitOrgId && (outside.documentsSent > 0 || outside.invoicesSent > 0)) {
    unitRows.push({ key: FAROL_OUTSIDE_UNITS_KEY, name: FAROL_OUTSIDE_UNITS_LABEL, unitName: null, ...outside });
  }

  const teamRows: TFarolRankRow[] = [...teamCounters.entries()].map(([teamId, counter]) => {
    const team = teamInfo.get(teamId);

    return {
      key: String(teamId),
      name: team?.name ?? '',
      unitName: team ? (unitNames.get(team.organisationId) ?? null) : null,
      ...counter,
    };
  });

  return { units: unitRows.sort(byUsage), teams: teamRows.sort(byUsage) };
};

/** A unidade escolhida existe? `null` = todas. Devolve o nome para a página e a planilha. */
export const resolveFarolUnit = async (
  unitKey: string,
): Promise<{ unitOrgId: string | null; unitName: string } | null> => {
  if (unitKey === FAROL_ALL_UNITS) {
    return { unitOrgId: null, unitName: FAROL_ALL_UNITS_LABEL };
  }

  const unit = await prisma.revalleUnit.findUnique({
    where: { organisationId: unitKey },
    select: { organisation: { select: { name: true } } },
  });

  return unit ? { unitOrgId: unitKey, unitName: unit.organisation.name } : null;
};

export const computeFarolData = async ({
  month,
  unitKey,
  unitOrgId,
  unitName,
  now = new Date(),
}: {
  month: FarolMonth;
  unitKey: string;
  unitOrgId: string | null;
  unitName: string;
  now?: Date;
}): Promise<TFarolData> => {
  const range = farolMonthRange(month);
  const sentRows = await loadSent(range, unitOrgId);

  const [people, documents, invoices, errors, ranking] = await Promise.all([
    loadPeople(range, unitOrgId),
    loadDocuments(sentRows, range, unitOrgId),
    loadInvoices(sentRows, range, unitOrgId),
    loadErrors(range, unitOrgId, now),
    loadRanking(sentRows, range, unitOrgId),
  ]);

  return {
    version: FAROL_DATA_VERSION,
    month,
    unitKey,
    unitName,
    people,
    documents,
    invoices,
    errors,
    ranking,
  };
};
