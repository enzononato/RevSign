import { describe, expect, it } from 'vitest';

import {
  brasiliaToday,
  INVOICE_DATE_ORDER_MESSAGE,
  invoiceDayRange,
  invoiceFiltersError,
  invoiceFiltersToParams,
  invoicesDefaultFilters,
  isOverInvoiceExportLimit,
  parseInvoiceFilterParams,
  readInvoiceFilterParams,
} from './invoice-filters';

describe('filtros da página de notas fiscais', () => {
  it('lê os filtros da URL e volta para a mesma URL', () => {
    const params = new URLSearchParams('de=2026-10-01&ate=2026-10-30&status=COMPLETED&conta=2.1.03');
    const parsed = parseInvoiceFilterParams(params);

    expect(parsed.success && parsed.data).toEqual({
      from: '2026-10-01',
      to: '2026-10-30',
      status: 'COMPLETED',
      accountCode: '2.1.03',
    });
    expect(invoiceFiltersToParams(parsed.success ? parsed.data : {}).toString()).toBe(params.toString());
  });

  it('v.41: lê e escreve a busca (`busca`); 1 letra é ignorada na tela e recusada na planilha', () => {
    const parsed = parseInvoiceFilterParams(new URLSearchParams('busca=%20Acme%20Ltda%20'));

    expect(parsed.success && parsed.data).toEqual({ query: 'Acme Ltda' });
    expect(invoiceFiltersToParams({ query: 'Acme Ltda' }).toString()).toBe('busca=Acme+Ltda');
    expect(parseInvoiceFilterParams(new URLSearchParams('busca=a')).success).toBe(false);
    expect(readInvoiceFilterParams(new URLSearchParams('busca=a&status=PENDING'))).toEqual({ status: 'PENDING' });
  });

  it('Fase 6: lê e escreve o filtro do Financeiro (`financeiro`); valor desconhecido é recusado ou ignorado', () => {
    const params = new URLSearchParams('financeiro=pendentes');
    const parsed = parseInvoiceFilterParams(params);

    expect(parsed.success && parsed.data).toEqual({ finance: 'pendentes' });
    expect(invoiceFiltersToParams({ finance: 'substituidas' }).toString()).toBe('financeiro=substituidas');
    expect(parseInvoiceFilterParams(new URLSearchParams('financeiro=qualquer')).success).toBe(false);
    expect(readInvoiceFilterParams(new URLSearchParams('financeiro=qualquer'))).toEqual({});
  });

  it('v.41: o filtro da Contabilidade saiu: o link antigo (`contabilidade=`) é ignorado na tela e na planilha', () => {
    for (const query of ['contabilidade=pendentes', 'contabilidade=qualquer']) {
      const parsed = parseInvoiceFilterParams(new URLSearchParams(`financeiro=todas&${query}`));

      expect(parsed.success && parsed.data, query).toEqual({ finance: 'todas' });
      expect(readInvoiceFilterParams(new URLSearchParams(`financeiro=todas&${query}`)), query).toEqual({
        finance: 'todas',
      });
    }

    expect(
      invoiceFiltersToParams(readInvoiceFilterParams(new URLSearchParams('contabilidade=validadas'))).toString(),
    ).toBe('');
  });

  it('v.29: lê e escreve o filtro "Com atenção na conferência" (`conferencia=atencao`)', () => {
    const parsed = parseInvoiceFilterParams(new URLSearchParams('conferencia=atencao'));

    expect(parsed.success && parsed.data).toEqual({ check: 'atencao' });
    expect(invoiceFiltersToParams({ check: 'atencao' }).toString()).toBe('conferencia=atencao');
    expect(parseInvoiceFilterParams(new URLSearchParams('conferencia=ok')).success).toBe(false);
    expect(readInvoiceFilterParams(new URLSearchParams('conferencia=ok'))).toEqual({});
  });

  it('recusa data, status ou conta inválidos para a planilha e os ignora na tela', () => {
    for (const query of ['de=ontem', 'ate=2026-02-30', 'status=DRAFT', `conta=${'9'.repeat(65)}`]) {
      const params = new URLSearchParams(query);

      expect(parseInvoiceFilterParams(params).success, query).toBe(false);
      expect(readInvoiceFilterParams(params), query).toEqual({});
    }
  });

  it('o filtro "deixadas" saiu: o link antigo (`deixadas=1`) é ignorado', () => {
    const params = new URLSearchParams('status=COMPLETED&deixadas=1');

    expect(readInvoiceFilterParams(params)).toEqual({ status: 'COMPLETED' });
    expect(invoiceFiltersToParams(readInvoiceFilterParams(params)).toString()).toBe('status=COMPLETED');
  });

  it('período em dias de Brasília: de 00:00 até o fim do dia final', () => {
    expect(invoiceDayRange({ from: '2026-10-30', to: '2026-10-30' })).toEqual({
      gte: new Date('2026-10-30T03:00:00.000Z'),
      lt: new Date('2026-10-31T03:00:00.000Z'),
    });
    expect(invoiceDayRange({ to: '2026-10-30' })).toEqual({ lt: new Date('2026-10-31T03:00:00.000Z') });
    expect(invoiceDayRange({})).toBeNull();
  });

  it('o dia do nome da planilha é o de Brasília', () => {
    expect(brasiliaToday(new Date('2026-10-31T02:30:00.000Z'))).toBe('2026-10-30');
    expect(brasiliaToday(new Date('2026-10-31T03:00:00.000Z'))).toBe('2026-10-31');
  });

  it('data inicial depois da final é erro; mesmo dia ou só uma das datas, não', () => {
    expect(invoiceFiltersError({ from: '2026-10-31', to: '2026-10-30' })).toBe(INVOICE_DATE_ORDER_MESSAGE);
    expect(invoiceFiltersError({ from: '2026-10-30', to: '2026-10-30' })).toBeNull();
    expect(invoiceFiltersError({ from: '2026-10-31' })).toBeNull();
  });

  it('planilha: até 10.000 linhas sai; acima, não', () => {
    expect(isOverInvoiceExportLimit(10_000)).toBe(false);
    expect(isOverInvoiceExportLimit(10_001)).toBe(true);
  });
});

describe('invoicesDefaultFilters', () => {
  it('Financeiro abre na fila do Financeiro, com ou sem a Contabilidade', () => {
    expect(invoicesDefaultFilters({ isFinance: true, isAccounting: false })).toEqual({ financeiro: 'pendentes' });
    expect(invoicesDefaultFilters({ isFinance: true, isAccounting: true })).toEqual({ financeiro: 'pendentes' });
  });

  it('v.41: só a Contabilidade (ou sem perfil) abre sem filtro', () => {
    expect(invoicesDefaultFilters({ isFinance: false, isAccounting: true })).toEqual({});
    expect(invoicesDefaultFilters({ isFinance: false, isAccounting: false })).toEqual({});
  });
});

describe('v.50: filtro "Revenda"', () => {
  it('lê os ids separados por vírgula, sem vazios nem repetidos', () => {
    expect(readInvoiceFilterParams(new URLSearchParams('revenda=a, b,,a'))).toEqual({ units: ['a', 'b'] });
    expect(readInvoiceFilterParams(new URLSearchParams('revenda=,'))).toEqual({});
  });

  it('volta para o endereço juntando com vírgula', () => {
    expect(invoiceFiltersToParams({ units: ['a', 'b'] }).toString()).toBe('revenda=a%2Cb');
    expect(invoiceFiltersToParams({ units: [] }).toString()).toBe('');
  });

  it('a planilha aceita o filtro', () => {
    const parsed = parseInvoiceFilterParams(new URLSearchParams('revenda=org1,org2'));

    expect(parsed.success && parsed.data.units).toEqual(['org1', 'org2']);
  });
});
