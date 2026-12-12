import { describe, expect, it } from 'vitest';

import { FINANCE_FILTER_LABELS, FINANCE_FILTERS, FINANCE_STATUSES, financeStatusLabel } from './finance-status';

describe('financeStatusLabel', () => {
  it('mostra a situação de cada estado', () => {
    expect(financeStatusLabel('PENDING_APPROVAL', 'PENDING')).toBe('Aguardando aprovação');
    expect(financeStatusLabel('PENDING_APPROVAL', 'COMPLETED')).toBe('Aguardando aprovação');
    expect(financeStatusLabel('APPROVED', 'COMPLETED')).toBe('Aprovada');
    expect(financeStatusLabel('SUPERSEDED', 'PENDING')).toBe('Substituída');
    expect(financeStatusLabel('LEGACY', 'COMPLETED')).toBe('Antiga, sem aprovação');
  });

  it('rascunho aprovado ainda não saiu; recusada não aguarda mais; sem estado, vazio', () => {
    expect(financeStatusLabel('APPROVED', 'DRAFT')).toBe('Aprovada, ainda não enviada');
    expect(financeStatusLabel('PENDING_APPROVAL', 'REJECTED')).toBe('Sem aprovação (recusada)');
    expect(financeStatusLabel(null, 'COMPLETED')).toBe('');
  });

  it('v.41: cancelada pelo Financeiro vale sobre o estado do envio (pendente cancelado ou selado)', () => {
    expect(FINANCE_STATUSES).toContain('CANCELLED');
    expect(financeStatusLabel('CANCELLED', 'CANCELLED')).toBe('Cancelada pelo Financeiro');
    expect(financeStatusLabel('CANCELLED', 'COMPLETED')).toBe('Cancelada pelo Financeiro');
  });

  it('v.41: o filtro "Canceladas" (financeiro=canceladas) vem antes de "Todas"', () => {
    expect(FINANCE_FILTERS).toContain('canceladas');
    expect(FINANCE_FILTER_LABELS.canceladas).toBe('Canceladas');
    expect(FINANCE_FILTERS.at(-1)).toBe('todas');
  });

  it('o filtro padrão do Financeiro se chama "Aguardando o Financeiro"', () => {
    expect(FINANCE_FILTER_LABELS.pendentes).toBe('Aguardando o Financeiro');
  });
});

describe('"Deixar para o Financeiro" saiu', () => {
  it('não existe mais o estado AWAITING_ACCOUNT', () => {
    expect(FINANCE_STATUSES).not.toContain('AWAITING_ACCOUNT');
  });

  it('não existe mais o filtro aguardando-conta', () => {
    expect(FINANCE_FILTERS).not.toContain('aguardando-conta');
    expect(Object.keys(FINANCE_FILTER_LABELS)).not.toContain('aguardando-conta');
  });
});
