import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  EnvelopeType,
  OrganisationType,
  Prisma,
  RecipientRole,
  RevalleFinanceStatus,
  RevalleInvoiceStatus,
} from '@prisma/client';

import {
  ADMIN_DOCUMENT_EXPORT_LIMIT,
  ADMIN_DOCUMENT_PERSONAL_UNIT,
  type AdminDocumentType,
  parseAdminDocumentCode,
  type TAdminDocumentFilters,
} from '../../../revalle/admin-documents/filters';
import { type AdminDocumentRow, buildAdminDocumentsCsv } from '../../../revalle/admin-documents/row';
import {
  COLLABORATOR_CONTRACT_TEAM_URL_PREFIX,
  isCollaboratorContractTeamUrl,
} from '../../../revalle/collaborator-contract-team';
import { insensitiveContains, insensitiveEquals } from '../../../revalle/insensitive-equals';
import { invoiceDayRange } from '../../../revalle/invoice/invoice-filters';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { signedDocumentWhere } from '../document-deletion/guard';
import { defaultUnitOrder } from '../units/names';

/**
 * REVALLE (v.33): Admin → Documentos, a lista de todos os documentos para todo admin do sistema: situação, quem enviou e
 * quem falta assinar. Só leitura e sem conteúdo (nem token, campo ou arquivo). Quem chama confere o papel de admin.
 */

const SENT = DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_SENT;

const contractWhere = {
  OR: [
    { revalleBulkSendQueue: { isNot: null } },
    { team: { url: { startsWith: COLLABORATOR_CONTRACT_TEAM_URL_PREFIX } } },
  ],
} satisfies Prisma.EnvelopeWhereInput;

const patrimonioWhere = { revallePatrimonioTermo: { isNot: null } } satisfies Prisma.EnvelopeWhereInput;

// v.58: termo com assinatura de um formulário (createFormTermEnvelope marca o externalId).
const FORM_EXTERNAL_ID_PREFIX = 'revalle-form:';
const formWhere = { externalId: { startsWith: FORM_EXTERNAL_ID_PREFIX } } satisfies Prisma.EnvelopeWhereInput;
// "NOT" do Prisma deixa de fora o externalId nulo: o "não é formulário" diz o nulo à parte.
const notFormWhere = {
  OR: [{ externalId: null }, { NOT: formWhere }],
} satisfies Prisma.EnvelopeWhereInput;
const invoiceWhere = { revalleInvoice: { isInvoice: RevalleInvoiceStatus.YES } } satisfies Prisma.EnvelopeWhereInput;

/** Um tipo por documento, na ordem de `documentTypeOf`: Patrimônio, formulário, contrato, nota fiscal e o resto. */
const typeWhere: Record<AdminDocumentType, Prisma.EnvelopeWhereInput> = {
  PATRIMONIO: patrimonioWhere,
  FORMULARIO: { AND: [formWhere, { NOT: patrimonioWhere }] },
  CONTRATO: { AND: [contractWhere, { NOT: patrimonioWhere }, notFormWhere] },
  NOTA_FISCAL: { AND: [invoiceWhere, { NOT: patrimonioWhere }, { NOT: contractWhere }] },
  APENAS_ASSINAR: { AND: [{ NOT: patrimonioWhere }, { NOT: contractWhere }, { NOT: invoiceWhere }] },
};

const recipientText = (value: string): Prisma.EnvelopeWhereInput => ({
  recipients: { some: { OR: [{ name: insensitiveContains(value) }, { email: insensitiveContains(value) }] } },
});

/** Título, nome ou e-mail de quem enviou ou assina; ou um dos códigos de sempre. `null`: código que não existe. */
const queryWhere = (query: string): Prisma.EnvelopeWhereInput | null => {
  const code = parseAdminDocumentCode(query);

  switch (code?.kind) {
    case 'NOTHING':
      return null;
    case 'USER':
      return { userId: code.id };
    case 'TEAM':
      return { teamId: code.id };
    case 'RECIPIENT_ID':
      return { recipients: { some: { id: code.id } } };
    case 'RECIPIENT_TEXT':
      return recipientText(code.value);
    case 'ENVELOPE':
      return { id: code.value };
    case 'DOCUMENT':
      return { secondaryId: code.value };
    default:
      return {
        OR: [
          { title: insensitiveContains(query) },
          { user: { OR: [{ name: insensitiveContains(query) }, { email: insensitiveContains(query) }] } },
          recipientText(query),
          // Só números: também o código do documento, como antes.
          ...(/^\d+$/.test(query) ? [{ secondaryId: `document_${query}` }] : []),
        ],
      };
  }
};

/**
 * v.69: assinado e com `deletedAt`: excluído antes da trava. A versão de nota substituída também tem `deletedAt`, mas quem a
 * escondeu foi a troca pelo Financeiro, e ela segue na página da nota.
 */
const deletedSignedWhere = {
  deletedAt: { not: null },
  AND: [
    signedDocumentWhere,
    {
      OR: [
        { revalleInvoice: { is: null } },
        {
          revalleInvoice: {
            is: { OR: [{ financeStatus: null }, { financeStatus: { not: RevalleFinanceStatus.SUPERSEDED } }] },
          },
        },
      ],
    },
  ],
} satisfies Prisma.EnvelopeWhereInput;

const situationWhere = (filters: TAdminDocumentFilters): Prisma.EnvelopeWhereInput => {
  switch (filters.situation) {
    case 'TODOS':
      return {};
    case 'DELETED':
      return { deletedAt: { not: null } };
    case 'DELETED_SIGNED':
      return deletedSignedWhere;
    case undefined:
      // Uma busca por código acha o documento em qualquer situação, como antes.
      return filters.query && parseAdminDocumentCode(filters.query)
        ? {}
        : { deletedAt: null, status: { not: DocumentStatus.DRAFT } };
    default:
      return { deletedAt: null, status: filters.situation };
  }
};

/** Exportado para os testes (v.60). `null`: nada pode combinar (código que não existe). */
export const buildAdminDocumentsWhere = (filters: TAdminDocumentFilters): Prisma.EnvelopeWhereInput | null => {
  const conditions: Prisma.EnvelopeWhereInput[] = [situationWhere(filters)];

  if (filters.query) {
    const where = queryWhere(filters.query);

    if (!where) {
      return null;
    }

    conditions.push(where);
  }

  if (filters.type) {
    conditions.push(typeWhere[filters.type]);
  }

  if (filters.organisationId === ADMIN_DOCUMENT_PERSONAL_UNIT) {
    conditions.push({ team: { organisation: { type: OrganisationType.PERSONAL, revalleUnit: { is: null } } } });
  } else if (filters.organisationId) {
    // v.60: "Revenda" pelo id ou pelo `url` da organização (os dois são únicos). A lista, a contagem e a planilha.
    conditions.push({
      team: { organisation: { OR: [{ id: filters.organisationId }, { url: filters.organisationId }] } },
    });
  }

  if (filters.team) {
    conditions.push({ team: { name: insensitiveEquals(filters.team) } });
  }

  const range = invoiceDayRange(filters);

  // A mesma data da lista: o envio; sem o evento de envio (rascunho), a criação.
  if (range) {
    conditions.push({
      OR: [
        { auditLogs: { some: { type: SENT, createdAt: range } } },
        { auditLogs: { none: { type: SENT } }, createdAt: range },
      ],
    });
  }

  return { type: EnvelopeType.DOCUMENT, AND: conditions };
};

const utc = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

/**
 * Do mais recente para o mais antigo, pelo primeiro envio (rascunho: pela criação); a ordem de empate é fixa. O período
 * vale para essa mesma data: o `where` só adianta (aceita qualquer evento de envio) e aqui fica o corte exato.
 */
const findOrderedIds = async (
  where: Prisma.EnvelopeWhereInput,
  filters: TAdminDocumentFilters,
  page: { skip: number; take: number },
) => {
  const matching = (await prisma.envelope.findMany({ where, select: { id: true } })).map((row) => row.id);

  if (matching.length === 0) {
    return { rows: [], count: 0 };
  }

  const range = invoiceDayRange(filters);
  const from = range?.gte ? Prisma.sql`AND d.date >= ${utc(range.gte)}` : Prisma.empty;
  const to = range?.lt ? Prisma.sql`AND d.date < ${utc(range.lt)}` : Prisma.empty;
  const dated = Prisma.sql`
    FROM (
      SELECT e.id, COALESCE(
        (SELECT MIN(l."createdAt") FROM "DocumentAuditLog" l WHERE l."envelopeId" = e.id AND l.type = ${SENT}),
        e."createdAt"
      ) AS date
      FROM "Envelope" e
      WHERE e.id = ANY(${matching})
    ) d
    WHERE TRUE ${from} ${to}`;

  const [rows, counted] = await Promise.all([
    prisma.$queryRaw<{ id: string; date: Date }[]>`
      SELECT d.id, d.date ${dated} ORDER BY d.date DESC, d.id COLLATE "C" DESC LIMIT ${page.take} OFFSET ${page.skip}`,
    range ? prisma.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count ${dated}` : null,
  ]);

  return { rows, count: counted ? (counted[0]?.count ?? 0) : matching.length };
};

const rowSelect = {
  id: true,
  title: true,
  status: true,
  deletedAt: true,
  externalId: true,
  user: { select: { name: true, email: true } },
  team: {
    select: {
      name: true,
      url: true,
      organisation: { select: { name: true, type: true, revalleUnit: { select: { organisationId: true } } } },
    },
  },
  recipients: {
    where: { role: { notIn: [RecipientRole.CC, RecipientRole.VIEWER] } },
    orderBy: [{ signingOrder: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    select: { name: true, email: true, signingStatus: true },
  },
  revalleInvoice: { select: { isInvoice: true } },
  revallePatrimonioTermo: { select: { envelopeId: true } },
  revalleBulkSendQueue: { select: { id: true } },
} satisfies Prisma.EnvelopeSelect;

type SelectedEnvelope = Prisma.EnvelopeGetPayload<{ select: typeof rowSelect }>;

const documentTypeOf = (envelope: SelectedEnvelope): AdminDocumentType => {
  if (envelope.revallePatrimonioTermo) {
    return 'PATRIMONIO';
  }

  if (envelope.externalId?.startsWith(FORM_EXTERNAL_ID_PREFIX)) {
    return 'FORMULARIO';
  }

  if (envelope.revalleBulkSendQueue || isCollaboratorContractTeamUrl(envelope.team.url)) {
    return 'CONTRATO';
  }

  return envelope.revalleInvoice?.isInvoice === RevalleInvoiceStatus.YES ? 'NOTA_FISCAL' : 'APENAS_ASSINAR';
};

const toRow = (envelope: SelectedEnvelope, date: Date): AdminDocumentRow => {
  const { organisation } = envelope.team;
  const isPersonal = organisation.type === OrganisationType.PERSONAL && organisation.revalleUnit === null;

  return {
    id: envelope.id,
    title: envelope.title,
    date,
    type: documentTypeOf(envelope),
    senderName: envelope.user.name,
    senderEmail: envelope.user.email,
    unitName: isPersonal ? null : organisation.name,
    teamName: envelope.team.name,
    situation: envelope.deletedAt ? 'DELETED' : envelope.status,
    signers: envelope.recipients,
  };
};

const findRows = async (filters: TAdminDocumentFilters, page: { skip: number; take: number }) => {
  const where = buildAdminDocumentsWhere(filters);

  if (!where) {
    return { rows: [], count: 0 };
  }

  const { rows: ordered, count } = await findOrderedIds(where, filters, page);
  const envelopes = new Map(
    (await prisma.envelope.findMany({ where: { id: { in: ordered.map((row) => row.id) } }, select: rowSelect })).map(
      (envelope) => [envelope.id, envelope],
    ),
  );

  return {
    rows: ordered.flatMap(({ id, date }) => {
      const envelope = envelopes.get(id);

      return envelope ? [toRow(envelope, date)] : [];
    }),
    count,
  };
};

export const findAdminDocuments = async ({
  filters,
  page,
  perPage,
}: {
  filters: TAdminDocumentFilters;
  page: number;
  perPage: number;
}) => {
  const { rows, count } = await findRows(filters, { skip: (page - 1) * perPage, take: perPage });

  return { rows, count, page, perPage, pageCount: Math.max(1, Math.ceil(count / perPage)) };
};

/** A planilha com os filtros da tela. Acima do limite, nada é montado. */
export const exportAdminDocumentsCsv = async (filters: TAdminDocumentFilters): Promise<string | null> => {
  const { count } = await findRows(filters, { skip: 0, take: 1 });

  if (count > ADMIN_DOCUMENT_EXPORT_LIMIT) {
    return null;
  }

  return buildAdminDocumentsCsv((await findRows(filters, { skip: 0, take: ADMIN_DOCUMENT_EXPORT_LIMIT })).rows);
};

/**
 * As unidades e os nomes de time dos filtros (um nome por linha, o mesmo time em várias unidades aparece uma vez). v.60:
 * com o `url` (o filtro "Revenda" aceita os dois) e na ordem das 7 unidades, como o filtro das Notas fiscais.
 */
export const getAdminDocumentFilterOptions = async () => {
  const units = await prisma.revalleUnit.findMany({
    select: {
      organisationId: true,
      hrUnitName: true,
      organisation: { select: { name: true, url: true, teams: { select: { name: true } } } },
    },
  });

  return {
    units: units
      .map((unit) => ({
        organisationId: unit.organisationId,
        name: unit.organisation.name,
        url: unit.organisation.url,
        hrUnitName: unit.hrUnitName,
        teams: [...new Set(unit.organisation.teams.map((team) => team.name))].sort((a, b) =>
          a.localeCompare(b, 'pt-BR'),
        ),
      }))
      .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'))
      .map(({ hrUnitName: _hrUnitName, ...unit }) => unit),
  };
};
