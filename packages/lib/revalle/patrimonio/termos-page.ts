import type { Prisma } from '@prisma/client';

import type { PatrimonioTermoStatus } from '../../server-only/revalle/patrimonio/webhook';
import { formatRevalleDateTime } from '../date-format';
import { escapeCsvCell } from '../invoice/export-csv';

// REVALLE (v.51): página "Termos de equipamento" (os termos do Patrimônio). Rótulos, filtro de situação no banco (a
// mesma regra de `computeTermoStatus`) e a planilha "Baixar situação". Nunca leva CPF.

export type PatrimonioTermoKind = 'ENTREGA' | 'DEVOLUCAO';

export type PatrimonioTermoKindFilter = 'ALL' | PatrimonioTermoKind;

export type PatrimonioTermoStatusFilter = 'ALL' | PatrimonioTermoStatus;

export const PATRIMONIO_TERMO_KINDS = ['ENTREGA', 'DEVOLUCAO'] as const;

export const PATRIMONIO_TERMO_STATUSES = ['PENDING', 'SIGNED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as const;

export const PATRIMONIO_TERMO_KIND_LABELS: Record<PatrimonioTermoKind, string> = {
  ENTREGA: 'Empréstimo',
  DEVOLUCAO: 'Devolução',
};

export const PATRIMONIO_TERMO_STATUS_LABELS: Record<PatrimonioTermoStatus, string> = {
  PENDING: 'Aguardando',
  SIGNED: 'Assinado',
  REJECTED: 'Recusado',
  CANCELLED: 'Cancelado',
  EXPIRED: 'Vencido',
};

/** Rótulo do tipo; um tipo desconhecido sai como veio. */
export const patrimonioKindLabel = (kind: string) =>
  kind in PATRIMONIO_TERMO_KIND_LABELS ? PATRIMONIO_TERMO_KIND_LABELS[kind as PatrimonioTermoKind] : kind;

export type PatrimonioTermoRow = {
  termoId: string;
  kind: string;
  title: string;
  signerName: string;
  signerEmail: string;
  createdAt: string;
  /** Quando o e-mail saiu; null se ainda não saiu (usa `createdAt`). */
  sentAt: string | null;
  status: PatrimonioTermoStatus;
  signedAt: string | null;
  /** Motivo da recusa ou do cancelamento. */
  reason: string | null;
};

/**
 * O filtro de uma situação no banco, na ordem de `computeTermoStatus`: concluído = Assinado (mesmo excluído depois);
 * recusado; excluído ou cancelado = Cancelado; quem assina recusou = Recusado; link vencido sem assinar = Vencido; o resto
 * = Aguardando. Rascunho fica fora (quem chama exclui).
 */
export const patrimonioStatusWhere = (
  status: PatrimonioTermoStatus,
  now: Date,
): Prisma.RevallePatrimonioTermoWhereInput => {
  const expired = { role: 'SIGNER', signingStatus: 'NOT_SIGNED', expiresAt: { lte: now } } as const;
  const open = {
    status: { notIn: ['COMPLETED', 'REJECTED', 'CANCELLED', 'DRAFT'] },
    deletedAt: null,
    recipients: { none: { role: 'SIGNER', signingStatus: 'REJECTED' } },
  } satisfies Prisma.EnvelopeWhereInput;

  switch (status) {
    case 'SIGNED':
      return { envelope: { status: 'COMPLETED' } };
    case 'REJECTED':
      return {
        OR: [
          { envelope: { status: 'REJECTED' } },
          {
            envelope: {
              status: { notIn: ['COMPLETED', 'REJECTED', 'CANCELLED'] },
              deletedAt: null,
              recipients: { some: { role: 'SIGNER', signingStatus: 'REJECTED' } },
            },
          },
        ],
      };
    case 'CANCELLED':
      return {
        envelope: {
          status: { notIn: ['COMPLETED', 'REJECTED'] },
          OR: [{ deletedAt: { not: null } }, { status: 'CANCELLED' }],
        },
      };
    case 'EXPIRED':
      return { envelope: { ...open, recipients: { ...open.recipients, some: expired } } };
    case 'PENDING':
      return { envelope: { ...open, NOT: { recipients: { some: expired } } } };
  }
};

export const PATRIMONIO_TERMO_CSV_HEADER = 'tipo;titulo;colaborador;email;enviado_em;situacao;assinado_em;motivo';

/** "Baixar situação": `;`, BOM, `\r\n`, datas no horário de Brasília, fórmulas neutralizadas. Sem CPF. */
export const patrimonioTermosCsv = (rows: PatrimonioTermoRow[]) => {
  const lines = [
    PATRIMONIO_TERMO_CSV_HEADER,
    ...rows.map((row) =>
      [
        patrimonioKindLabel(row.kind),
        row.title,
        row.signerName,
        row.signerEmail,
        formatRevalleDateTime(row.sentAt ?? row.createdAt),
        PATRIMONIO_TERMO_STATUS_LABELS[row.status],
        row.signedAt ? formatRevalleDateTime(row.signedAt) : '',
        row.reason ?? '',
      ]
        .map(escapeCsvCell)
        .join(';'),
    ),
  ];

  return `\uFEFF${lines.join('\r\n')}\r\n`;
};
