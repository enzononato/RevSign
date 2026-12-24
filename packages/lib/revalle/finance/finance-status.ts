/**
 * Situação da NF no Financeiro (Fase 6), como a página "Notas fiscais", a página da NF e a planilha mostram. Os mesmos
 * textos nos três lugares (o app é só pt-BR).
 */
export const FINANCE_STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'SUPERSEDED', 'LEGACY', 'CANCELLED'] as const;

export type FinanceStatus = (typeof FINANCE_STATUSES)[number];

export const FINANCE_STATUS_LABELS: Record<FinanceStatus, string> = {
  PENDING_APPROVAL: 'Aguardando aprovação',
  APPROVED: 'Aprovada',
  SUPERSEDED: 'Substituída',
  LEGACY: 'Antiga, sem aprovação',
  CANCELLED: 'Cancelada pelo Financeiro',
};

/**
 * Texto da situação de uma NF. Rascunho aprovado = o envio do Financeiro (ou da nova versão) ainda não saiu; recusada
 * antes da aprovação não aguarda mais nada. Cancelada pelo Financeiro (v.41) vale sobre o estado do envio, inclusive o selado. Sem estado (NF de antes da Fase 6 em rascunho, ou não é NF): vazio.
 */
export const financeStatusLabel = (financeStatus: FinanceStatus | null, envelopeStatus: string): string => {
  if (!financeStatus) {
    return '';
  }

  if (financeStatus === 'APPROVED' && envelopeStatus === 'DRAFT') {
    return 'Aprovada, ainda não enviada';
  }

  if (financeStatus === 'PENDING_APPROVAL' && (envelopeStatus === 'REJECTED' || envelopeStatus === 'CANCELLED')) {
    return 'Sem aprovação (recusada)';
  }

  return FINANCE_STATUS_LABELS[financeStatus];
};

/**
 * Rascunho de uma nova versão (a classificação veio da versão anterior e o envio ainda não saiu): é o que fica com o
 * Financeiro, que o abre e o envia de novo, e o dono não troca nem conta nem centro. O arquivo
 * trocado zera a situação e o rascunho volta a ser comum. A lista filtra pelo mesmo `NEW_VERSION_DRAFT_STATUSES`.
 */
export const NEW_VERSION_DRAFT_STATUSES = ['APPROVED', 'PENDING_APPROVAL'] as const satisfies FinanceStatus[];

export const isNewVersionDraftRow = (row: { previousEnvelopeId: string | null; financeStatus: FinanceStatus | null }) =>
  row.previousEnvelopeId !== null &&
  NEW_VERSION_DRAFT_STATUSES.some((financeStatus) => financeStatus === row.financeStatus);

/**
 * Filtro "Situação no Financeiro" da página e da planilha (parâmetro `financeiro` da URL). `pendentes` = "Aguardando o
 * Financeiro" (aprovar a conta), o padrão da página para quem é do Financeiro (`invoicesDefaultFilters`); `todas` desliga esse padrão.
 * v.61: `a-lancar` (aprovadas e ainda não lançadas no sistema do Financeiro), `lancadas` e `boletos` ("Boletos por
 * vencimento": as notas com a forma Boleto, do vencimento mais perto ao mais longe).
 */
export const FINANCE_FILTERS = [
  'pendentes',
  'aguardando-aprovacao',
  'aprovadas',
  'a-lancar',
  'lancadas',
  'boletos',
  'substituidas',
  'antigas',
  'canceladas',
  'todas',
] as const;

export type FinanceFilter = (typeof FINANCE_FILTERS)[number];

export const FINANCE_FILTER_LABELS: Record<FinanceFilter, string> = {
  pendentes: 'Aguardando o Financeiro',
  'aguardando-aprovacao': 'Aguardando aprovação',
  aprovadas: 'Aprovadas',
  'a-lancar': 'A lançar',
  lancadas: 'Lançadas',
  boletos: 'Boletos por vencimento',
  substituidas: 'Substituídas',
  antigas: 'Antigas, sem aprovação',
  canceladas: 'Canceladas',
  todas: 'Todas',
};

/** Página da NF só de leitura (Financeiro e quem está na NF): a lista e o aviso da troca de conta levam a ela. */
export const invoiceViewPath = (envelopeId: string) => `/notas-fiscais/${envelopeId}`;
