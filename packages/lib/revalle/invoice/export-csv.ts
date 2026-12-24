import { formatRevalleDateTime } from '../date-format';
import { formatInvoiceAmountCsv } from './invoice-data';

export type InvoiceExportRow = {
  id: number | string;
  title: string;
  senderName: string;
  sentAt: Date | null;
  completedAt: Date | null;
  status: string;
  choice: string | null;
  accountName: string | null;
  accountKind: 'PAYABLE' | 'RECEIVABLE' | null;
  suggestedCode: string | null;
  confidence: string | null;
  acceptedSuggestion: boolean | null;
  link: string;
  /** Fase 6: situação no Financeiro (texto da tela) e quem do Financeiro aprovou (ou definiu) a conta. */
  financeStatus: string;
  approvedBy: string | null;
  /** Fase 7: centro de custo (código e nome da lista fixa). */
  costCenterCode: string | null;
  costCenterName: string | null;
  /** Fase 8: dados lidos da NF pela IA (podem estar errados; nulos quando a IA não leu). */
  supplierName: string | null;
  invoiceNumber: string | null;
  totalAmountCents: number | null;
  /** Fase 8: chaves de acesso guardadas da NF (saem como no DANFE, em grupos de 4 dígitos, separadas por " / ") e se parece já ter sido enviada. */
  accessKeys: readonly string[];
  isPossibleDuplicate: boolean;
  /** v.29: a marca da conferência da nota ("Conferência: ok", "Conferência: atenção", "Conferida na Receita"...). */
  checkMark?: string | null;
  /** v.41: cancelada pelo Financeiro: quando, quem e o motivo (vazios se não foi cancelada). */
  cancelledAt?: Date | null;
  cancelledBy?: string | null;
  cancelReason?: string | null;
  /** v.50: a revenda (unidade efetiva) da nota; vazio fora das unidades. */
  unitName?: string | null;
  /** v.50: a "Descrição da nota" de quem enviou, numa linha só (`invoiceDescriptionOneLine`); vazia sem descrição. */
  description?: string | null;
  /** v.61: a forma de pagamento ("Boleto", "PIX" ou "Não informada"). */
  paymentMethod?: string | null;
  /** v.61: a chave PIX (inteira para o Financeiro e o admin; mascarada para os demais). */
  pixKey?: string | null;
  /** v.61: o vencimento do boleto, AAAA-MM-DD. */
  dueDate?: string | null;
  /** v.61: "A lançar", "Lançada", "Lançada (antes da v.61)" ou vazio. */
  launchStatus?: string | null;
  launchedAt?: Date | null;
  launchedBy?: string | null;
};

const HEADER = [
  'id',
  'titulo',
  'remetente',
  'enviado_em',
  'concluido_em',
  'status',
  'conta',
  'nome_conta',
  'tipo',
  'sugestao_ia',
  'confianca',
  'aceitou_sugestao',
  'link',
  // Fase 6: sempre no fim, para não deslocar as colunas que a contabilidade já usa.
  'financeiro',
  'aprovado_por',
  // Fase 7: de novo no fim (v.41: sem a validação da Contabilidade, que saiu do fluxo).
  'centro_custo',
  'nome_centro_custo',
  // Fase 8: dados lidos pela IA, de novo no fim.
  'fornecedor',
  'numero_nf',
  'valor',
  // Fase 8: a chave e a marca da duplicada, por último.
  'chave_acesso',
  'possivel_duplicada',
  // v.29: a conferência da nota.
  'conferencia',
  // v.41: o cancelamento pelo Financeiro, por último.
  'cancelada_em',
  'cancelada_por',
  'motivo_cancelamento',
  // v.50: a revenda da nota, por último.
  'revenda',
  // v.50: a descrição de quem enviou, por último.
  'descricao',
  // v.61: a forma de pagamento e o lançamento no sistema do Financeiro, por último.
  'forma_pagamento',
  'chave_pix',
  'vencimento',
  'lancamento',
  'lancada_em',
  'lancada_por',
];

const BOM = '﻿';

// Texto que começa com =, +, - ou @ (ou tabulação/CR) o Excel executa como fórmula. Como a neutralização está na função
// de todas as células, nenhuma coluna de texto escapa, nem as que um dia receberem texto lido de um documento. O que é
// número ou data (id, valor `1234,56`, `29/10/2026 14:30`) não começa com esses caracteres.
const FORMULA_START = /^[=+\-@\t\r]/;

/** v.21: também usada pela planilha de situação do contrato para colaboradores. */
export const escapeCsvCell = (value: string) => {
  const text = FORMULA_START.test(value) ? `'${value}` : value;

  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// 44 dígitos seguidos o Excel lê como número (2,92E+43) e perde o final: em grupos de 4, como no DANFE, ele mantém o texto.
const formatAccessKey = (key: string) => key.match(/.{1,4}/g)?.join(' ') ?? key;

const formatDate = (date: Date | null) => (date ? formatRevalleDateTime(date) : '');

const formatKind = (kind: InvoiceExportRow['accountKind']) => {
  if (kind === 'PAYABLE') {
    return 'pagar';
  }

  return kind === 'RECEIVABLE' ? 'receber' : '';
};

const formatBoolean = (value: boolean | null) => {
  if (value === null) {
    return '';
  }

  return value ? 'sim' : 'não';
};

export const buildInvoiceExportCsv = (rows: InvoiceExportRow[]): string => {
  const lines = rows.map((row) => {
    return [
      String(row.id),
      row.title,
      row.senderName,
      formatDate(row.sentAt),
      formatDate(row.completedAt),
      row.status,
      row.choice ?? '',
      row.accountName ?? '',
      formatKind(row.accountKind),
      row.suggestedCode ?? '',
      row.confidence ?? '',
      formatBoolean(row.acceptedSuggestion),
      row.link,
      row.financeStatus,
      row.approvedBy ?? '',
      row.costCenterCode ?? '',
      row.costCenterName ?? '',
      row.supplierName ?? '',
      row.invoiceNumber ?? '',
      row.totalAmountCents === null ? '' : formatInvoiceAmountCsv(row.totalAmountCents),
      row.accessKeys.map(formatAccessKey).join(' / '),
      row.isPossibleDuplicate ? 'sim' : '',
      row.checkMark ?? '',
      formatDate(row.cancelledAt ?? null),
      row.cancelledBy ?? '',
      row.cancelReason ?? '',
      row.unitName ?? '',
      row.description ?? '',
      row.paymentMethod ?? '',
      row.pixKey ?? '',
      row.dueDate ? row.dueDate.split('-').reverse().join('/') : '',
      row.launchStatus ?? '',
      formatDate(row.launchedAt ?? null),
      row.launchedBy ?? '',
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return `${BOM}${[HEADER.join(';'), ...lines].join('\r\n')}\r\n`;
};
