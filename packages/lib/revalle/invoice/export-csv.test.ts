import { describe, expect, it } from 'vitest';

import { buildInvoiceExportCsv, type InvoiceExportRow } from './export-csv';

const baseRow: InvoiceExportRow = {
  id: 42,
  title: 'NF 123',
  senderName: 'Maria',
  sentAt: new Date('2026-10-29T17:30:00.000Z'),
  completedAt: null,
  status: 'Pendente',
  choice: '2.1.03',
  accountName: 'Fornecedores',
  accountKind: 'PAYABLE',
  suggestedCode: '2.1.03',
  confidence: 'alta',
  acceptedSuggestion: true,
  link: 'https://assinaturas.example/documents/42',
  financeStatus: 'Aguardando aprovação',
  approvedBy: null,
  costCenterCode: '101',
  costCenterName: 'Puxada',
  supplierName: null,
  invoiceNumber: null,
  totalAmountCents: null,
  accessKeys: [],
  isPossibleDuplicate: false,
};

const lines = (csv: string) => csv.split('\r\n');

describe('buildInvoiceExportCsv', () => {
  it('começa com BOM e tem o cabeçalho fixo', () => {
    const csv = buildInvoiceExportCsv([]);

    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines(csv)[0]).toBe(
      '﻿id;titulo;remetente;enviado_em;concluido_em;status;conta;nome_conta;tipo;sugestao_ia;confianca;aceitou_sugestao;link;financeiro;aprovado_por;centro_custo;nome_centro_custo;fornecedor;numero_nf;valor;chave_acesso;possivel_duplicada;conferencia;cancelada_em;cancelada_por;motivo_cancelamento;revenda;descricao;forma_pagamento;chave_pix;vencimento;lancamento;lancada_em;lancada_por',
    );
  });

  it('Fase 7: centro_custo e nome_centro_custo vêm depois de aprovado_por e as anteriores não mudam de posição', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('﻿', '').split(';') ?? [];

    expect(header.slice(0, 15)).toEqual([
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
      'financeiro',
      'aprovado_por',
    ]);
    expect(header.slice(15, 17)).toEqual(['centro_custo', 'nome_centro_custo']);
  });

  it('v.41: sem as colunas da validação da Contabilidade', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('﻿', '').split(';') ?? [];

    expect(header).not.toContain('validacao_contabilidade');
    expect(header).not.toContain('validado_por');
    expect(header).toHaveLength(34);
  });

  it('Fase 7: o centro (código e nome), vazio sem centro', () => {
    const withoutCenter = buildInvoiceExportCsv([{ ...baseRow, costCenterCode: null, costCenterName: null }]);

    expect(lines(withoutCenter)[1]?.endsWith(';Aguardando aprovação;;;;;;;;;;;;;;;;;;;;')).toBe(true);
    expect(
      lines(buildInvoiceExportCsv([baseRow]))[1]?.endsWith(';Aguardando aprovação;;101;Puxada;;;;;;;;;;;;;;;;;'),
    ).toBe(true);
  });

  it('escreve uma linha completa com datas de Brasília', () => {
    const csv = buildInvoiceExportCsv([baseRow]);

    expect(lines(csv)[1]).toBe(
      '42;NF 123;Maria;29/10/2026 14:30;;Pendente;2.1.03;Fornecedores;pagar;2.1.03;alta;sim;https://assinaturas.example/documents/42;Aguardando aprovação;;101;Puxada;;;;;;;;;;;;;;;;;',
    );
  });

  it('Fase 6: a situação no Financeiro e quem aprovou ficam no fim (nome neutralizado como texto livre)', () => {
    const csv = buildInvoiceExportCsv([{ ...baseRow, financeStatus: 'Aprovada', approvedBy: '=Ana' }]);

    expect(lines(csv)[1]).toContain(";https://assinaturas.example/documents/42;Aprovada;'=Ana;101;Puxada;");
  });

  it('coloca entre aspas o título com ponto e vírgula, aspas e quebra de linha', () => {
    const csv = buildInvoiceExportCsv([{ ...baseRow, title: 'NF; "teste"\nfim' }]);

    expect(csv).toContain('42;"NF; ""teste""\nfim";Maria');
  });

  it('NF sem conta deixa a coluna conta vazia, sem texto de "a definir"', () => {
    const csv = buildInvoiceExportCsv([
      {
        ...baseRow,
        choice: null,
        accountName: null,
        accountKind: null,
        acceptedSuggestion: null,
        financeStatus: 'Antiga, sem aprovação',
      },
    ]);

    expect(lines(csv)[1]).toContain(';Pendente;;;;2.1.03;alta;;');
    expect(csv).not.toContain('a definir');
  });

  it('neutraliza fórmulas nos textos livres e preserva códigos e links', () => {
    const csv = buildInvoiceExportCsv([
      { ...baseRow, title: '=HYPERLINK("x")', senderName: '+55 Maria', accountName: '@conta' },
      { ...baseRow, title: '-1', senderName: '\tTab', accountName: '\rCR' },
    ]);
    const [, first, second] = csv.split('\r\n');

    expect(first).toContain(';"\'=HYPERLINK(""x"")";\'+55 Maria;');
    expect(first).toContain(";'@conta;");
    expect(second).toContain(";'-1;'\tTab;");
    expect(csv).toContain(';"\'\rCR";');
    expect(first?.startsWith('42;')).toBe(true);
    expect(first).toContain(';2.1.03;');
    expect(
      first?.endsWith(';https://assinaturas.example/documents/42;Aguardando aprovação;;101;Puxada;;;;;;;;;;;;;;;;;'),
    ).toBe(true);
  });

  it('deixa vazio o que não existe', () => {
    const csv = buildInvoiceExportCsv([
      {
        ...baseRow,
        choice: null,
        accountName: null,
        accountKind: null,
        suggestedCode: null,
        confidence: null,
        acceptedSuggestion: null,
      },
    ]);

    expect(lines(csv)[1]).toBe(
      '42;NF 123;Maria;29/10/2026 14:30;;Pendente;;;;;;;https://assinaturas.example/documents/42;Aguardando aprovação;;101;Puxada;;;;;;;;;;;;;;;;;',
    );
  });

  it('Fase 8: fornecedor, número da NF e valor vêm depois do centro e as anteriores não mudam de posição', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('﻿', '').split(';') ?? [];

    expect(header).toHaveLength(34);
    expect(header.slice(15, 17)).toEqual(['centro_custo', 'nome_centro_custo']);
    expect(header.slice(17, 20)).toEqual(['fornecedor', 'numero_nf', 'valor']);
  });

  it('Fase 8: escreve o fornecedor, o número e o valor lidos da NF, com vírgula nos centavos', () => {
    const csv = buildInvoiceExportCsv([
      { ...baseRow, supplierName: 'ACME LTDA', invoiceNumber: '12345', totalAmountCents: 123456 },
    ]);

    expect(lines(csv)[1]?.endsWith(';101;Puxada;ACME LTDA;12345;1234,56;;;;;;;;;;;;;;')).toBe(true);
    expect(lines(csv)[1]?.split(';')).toHaveLength(34);
  });

  it('Fase 8: texto lido do documento com ponto e vírgula fica entre aspas', () => {
    const csv = buildInvoiceExportCsv([{ ...baseRow, supplierName: 'Comércio; "Bom" Ltda' }]);

    expect(lines(csv)[1]?.endsWith(';"Comércio; ""Bom"" Ltda";;;;;;;;;;;;;;;;')).toBe(true);
  });

  it('Fase 8: célula de texto que começa com =, +, - ou @ sai com apóstrofo, em todas as colunas de texto', () => {
    const formula = '=HYPERLINK("x")';
    const csv = buildInvoiceExportCsv([
      {
        ...baseRow,
        title: formula,
        senderName: '+1',
        status: '-status',
        choice: '@conta',
        accountName: formula,
        suggestedCode: '=1+1',
        confidence: '@alta',
        link: '=link',
        financeStatus: '+fin',
        approvedBy: '-ana',
        costCenterCode: '=1',
        costCenterName: '@c',
        supplierName: formula,
        invoiceNumber: '-123',
      },
    ]);
    const cells = (lines(csv)[1] ?? '').split(';');

    // Os textos com aspas e ponto e vírgula ficam entre aspas, então confere célula por célula pelo conteúdo.
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);

    for (const text of [
      "'+1",
      "'-status",
      "'@conta",
      "'=1+1",
      "'@alta",
      "'=link",
      "'+fin",
      "'-ana",
      "'=1",
      "'@c",
      "'-123",
    ]) {
      expect(cells, text).toContain(text);
    }

    expect(csv.match(/"'=HYPERLINK\(""x""\)"/g)).toHaveLength(3);
  });

  it('Fase 8: o valor, a data e o id nunca ganham apóstrofo', () => {
    const csv = buildInvoiceExportCsv([{ ...baseRow, totalAmountCents: 5, invoiceNumber: '000123' }]);

    expect(lines(csv)[1]?.startsWith('42;')).toBe(true);
    expect(lines(csv)[1]?.endsWith(';;000123;0,05;;;;;;;;;;;;;;')).toBe(true);
    expect(lines(csv)[1]).toContain(';29/10/2026 14:30;');
  });

  it('Fase 8: chave_acesso e possivel_duplicada vêm por último e as anteriores não mudam de posição', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('﻿', '').split(';') ?? [];

    expect(header).toHaveLength(34);
    expect(header.slice(17, 20)).toEqual(['fornecedor', 'numero_nf', 'valor']);
    expect(header.slice(20, 22)).toEqual(['chave_acesso', 'possivel_duplicada']);
  });

  it('Fase 8: a chave sai como no DANFE, em grupos de 4 dígitos, e várias chaves ficam separadas por " / "', () => {
    const one = '29241012345678000195550010000123451123456784';
    const other = '35241012345678000195550010000123461123456781';
    const csv = buildInvoiceExportCsv([
      { ...baseRow, accessKeys: [one], isPossibleDuplicate: true },
      { ...baseRow, id: 43, accessKeys: [one, other], isPossibleDuplicate: false },
      { ...baseRow, id: 44 },
    ]);
    const cells = lines(csv)
      .slice(1, 4)
      .map((line) => line.split(';').slice(20, 22));

    expect(cells[0]).toEqual(['2924 1012 3456 7800 0195 5500 1000 0123 4511 2345 6784', 'sim']);
    expect(cells[1]).toEqual([
      '2924 1012 3456 7800 0195 5500 1000 0123 4511 2345 6784 / 3524 1012 3456 7800 0195 5500 1000 0123 4611 2345 6781',
      '',
    ]);
    expect(cells[2]).toEqual(['', '']);
  });

  it('Fase 8: a chave nunca sai como 44 dígitos seguidos, que o Excel lê como número e corta no fim', () => {
    const key = '29241012345678000195550010000123451123456784';
    const cell = lines(buildInvoiceExportCsv([{ ...baseRow, accessKeys: [key] }]))[1]?.split(';')[20] ?? '';

    expect(cell).not.toMatch(/\d{5,}/);
    expect(cell.replace(/\s/g, '')).toBe(key);
  });

  it('Fase 8: possivel_duplicada nunca escreve "não": é "sim" ou vazio', () => {
    const csv = buildInvoiceExportCsv([baseRow]);

    expect(lines(csv)[1]?.endsWith(';;;;;;;;')).toBe(true);
    expect(lines(csv)[1]).not.toContain('não');
  });

  it('v.29: conferencia vem depois da duplicada, com a marca da nota ou vazia', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('\uFEFF', '').split(';') ?? [];

    expect(header.at(-12)).toBe('conferencia');
    expect(header.slice(20, 22)).toEqual(['chave_acesso', 'possivel_duplicada']);

    const csv = buildInvoiceExportCsv([
      { ...baseRow, checkMark: 'Conferência: atenção' },
      { ...baseRow, id: 43, checkMark: null },
    ]);

    expect(lines(csv)[1]?.split(';').at(-12)).toBe('Conferência: atenção');
    expect(lines(csv)[2]?.split(';').at(-12)).toBe('');
  });

  it('v.41: cancelada_em, cancelada_por e motivo_cancelamento vêm por último; as anteriores não mudam de posição', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('\uFEFF', '').split(';') ?? [];

    expect(header.slice(20, 23)).toEqual(['chave_acesso', 'possivel_duplicada', 'conferencia']);
    expect(header.slice(23, 26)).toEqual(['cancelada_em', 'cancelada_por', 'motivo_cancelamento']);
  });

  it('v.41: a nota cancelada pelo Financeiro sai com quando (Brasília), quem e o motivo; as outras, vazias', () => {
    const csv = buildInvoiceExportCsv([
      {
        ...baseRow,
        financeStatus: 'Cancelada pelo Financeiro',
        cancelledAt: new Date('2026-12-12T13:05:00.000Z'),
        cancelledBy: 'Ana Financeiro',
        cancelReason: 'Nota de teste; enviada por engano',
      },
      baseRow,
    ]);

    expect(lines(csv)[1]).toContain(';Cancelada pelo Financeiro;');
    expect(
      lines(csv)[1]?.endsWith(';12/12/2026 10:05;Ana Financeiro;"Nota de teste; enviada por engano";;;;;;;;'),
    ).toBe(true);
    expect(lines(csv)[2]?.endsWith(';;;;;;;;;;;')).toBe(true);
    expect(lines(csv)[2]?.split(';')).toHaveLength(34);
  });

  it('v.41: o motivo é texto livre e é neutralizado como fórmula', () => {
    const csv = buildInvoiceExportCsv([
      { ...baseRow, cancelledAt: new Date(), cancelledBy: '+Ana', cancelReason: '=1+1 errado' },
    ]);
    const cells = (lines(csv)[1] ?? '').split(';');

    expect(cells.at(-10)).toBe("'+Ana");
    expect(cells.at(-9)).toBe("'=1+1 errado");
  });

  it('v.50: descricao vem por último, depois do cancelamento; vazia sem descrição e neutralizada como fórmula', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('\uFEFF', '').split(';') ?? [];

    expect(header.at(-7)).toBe('descricao');
    expect(header.at(-8)).toBe('revenda');
    expect(header).toHaveLength(34);

    const csv = buildInvoiceExportCsv([
      { ...baseRow, description: 'Conserto do ar / armazém; urgente' },
      { ...baseRow, id: 43, description: '-desconto combinado' },
      { ...baseRow, id: 44 },
    ]);

    expect(lines(csv)[1]?.endsWith(';"Conserto do ar / armazém; urgente";;;;;;')).toBe(true);
    expect(lines(csv)[2]?.split(';').at(-7)).toBe("'-desconto combinado");
    expect(lines(csv)[3]?.split(';').at(-7)).toBe('');
  });
});

describe('v.50: revenda', () => {
  it('vem depois de motivo_cancelamento e antes de descricao, com o nome da unidade da nota', () => {
    const csv = buildInvoiceExportCsv([{ ...baseRow, unitName: 'Alagoinhas' }, baseRow]);
    const header = lines(csv)[0]?.replace('\uFEFF', '').split(';') ?? [];

    expect(header.slice(-9, -6)).toEqual(['motivo_cancelamento', 'revenda', 'descricao']);
    expect(header).toHaveLength(34);
    expect(lines(csv)[1]?.split(';').at(-8)).toBe('Alagoinhas');
    expect(lines(csv)[2]?.split(';').at(-8)).toBe('');
  });
});

describe('v.61: forma de pagamento e lançamento', () => {
  it('as seis colunas vêm por último, depois da descrição', () => {
    const header = lines(buildInvoiceExportCsv([]))[0]?.replace('\uFEFF', '').split(';') ?? [];

    expect(header.slice(-7)).toEqual([
      'descricao',
      'forma_pagamento',
      'chave_pix',
      'vencimento',
      'lancamento',
      'lancada_em',
      'lancada_por',
    ]);
  });

  it('escreve a forma, a chave, o vencimento (dd/mm/aaaa) e o lançamento (Brasília); vazio sem nada', () => {
    const csv = buildInvoiceExportCsv([
      {
        ...baseRow,
        paymentMethod: 'Boleto',
        dueDate: '2027-01-10',
        launchStatus: 'Lançada',
        launchedAt: new Date('2026-12-24T13:05:00Z'),
        launchedBy: 'Ana Financeiro',
      },
      { ...baseRow, id: 43, paymentMethod: 'PIX', pixKey: '***.444.777-**', launchStatus: 'A lançar' },
      baseRow,
    ]);

    expect(lines(csv)[1]?.split(';').slice(-6)).toEqual([
      'Boleto',
      '',
      '10/01/2027',
      'Lançada',
      '24/12/2026 10:05',
      'Ana Financeiro',
    ]);
    expect(lines(csv)[2]?.split(';').slice(-6)).toEqual(['PIX', '***.444.777-**', '', 'A lançar', '', '']);
    expect(lines(csv)[3]?.split(';').slice(-6)).toEqual(['', '', '', '', '', '']);
  });
});
