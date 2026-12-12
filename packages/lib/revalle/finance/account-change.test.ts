import { describe, expect, it } from 'vitest';

import {
  buildAccountChangeNotice,
  buildVersionChangeNotice,
  formatInvoiceAccount,
  type InvoiceFileVersionRow,
  isValidChangeReason,
  NOTHING_TO_CHANGE_MESSAGE,
  nextClassification,
  nextInvoiceFiles,
  nextVersionTitle,
  versionChangeError,
  versionChangeKind,
  versionChangeNoticeLine,
  versionChangeWhat,
} from './account-change';

describe('nextVersionTitle', () => {
  it('adds the version suffix to the base title', () => {
    expect(nextVersionTitle('NF 123.pdf', 2)).toBe('NF 123.pdf (v2)');
  });

  it('replaces an existing suffix instead of stacking it', () => {
    expect(nextVersionTitle('NF 123 (v2)', 3)).toBe('NF 123 (v3)');
    expect(nextVersionTitle('NF 123 (v12)', 13)).toBe('NF 123 (v13)');
  });

  it('keeps a "(vN)" that is not the final suffix', () => {
    expect(nextVersionTitle('Contrato (v2) anexo', 2)).toBe('Contrato (v2) anexo (v2)');
  });
});

describe('buildAccountChangeNotice', () => {
  const base = {
    title: 'NF 123',
    from: '2.1.03 – Fornecedores',
    to: '3.1.01 – Serviços de terceiros',
  };

  it('uses the exact text, with the reason', () => {
    expect(buildAccountChangeNotice({ ...base, reason: 'Conta de serviço, não de material' })).toBe(
      'A conta contábil da nota fiscal NF 123 foi alterada pelo Financeiro de 2.1.03 – Fornecedores para 3.1.01 – Serviços de terceiros. Motivo: Conta de serviço, não de material.',
    );
  });

  it('says the account was defined when the replaced version had none', () => {
    expect(buildAccountChangeNotice({ ...base, from: null, reason: 'Faltava a conta' })).toBe(
      'A conta contábil da nota fiscal NF 123 foi definida pelo Financeiro: 3.1.01 – Serviços de terceiros. Motivo: Faltava a conta.',
    );
  });

  it('does not double the final punctuation of the reason', () => {
    expect(buildAccountChangeNotice({ ...base, reason: 'Conta de serviço, não de material.' })).toMatch(
      /Motivo: Conta de serviço, não de material\.$/,
    );
    expect(buildAccountChangeNotice({ ...base, reason: 'Era serviço!' })).toMatch(/Motivo: Era serviço!$/);
  });
});

describe('versionChangeNoticeLine', () => {
  it('diz que o Financeiro corrigiu o centro (ou definiu, sem centro antes)', () => {
    expect(versionChangeNoticeLine({ title: 'NF 123', costCenter: { fromCode: '101', toCode: '201' } })).toBe(
      'O centro de custo da nota fiscal NF 123 foi corrigido pelo Financeiro de 101 – Puxada para 201 – Armazém.',
    );
    expect(versionChangeNoticeLine({ title: 'NF 123', costCenter: { fromCode: null, toCode: '201' } })).toBe(
      'O centro de custo da nota fiscal NF 123 foi definido pelo Financeiro: 201 – Armazém.',
    );
  });

  it('diz a conta e o centro numa frase só quando os dois mudaram', () => {
    expect(
      versionChangeNoticeLine({
        title: 'NF 123',
        account: { from: '2.1.03 – Fornecedores', to: '3.1.01 – Serviços' },
        costCenter: { fromCode: '101', toCode: '201' },
      }),
    ).toBe(
      'A conta contábil e o centro de custo da nota fiscal NF 123 foram corrigidos pelo Financeiro: conta de 2.1.03 – Fornecedores para 3.1.01 – Serviços; centro de custo de 101 – Puxada para 201 – Armazém.',
    );
    expect(
      versionChangeNoticeLine({
        title: 'NF 123',
        account: { from: null, to: '3.1.01' },
        costCenter: { fromCode: null, toCode: '201' },
        document: { index: 2, total: 3, title: 'nf-b.pdf' },
      }),
    ).toBe(
      'A conta contábil e o centro de custo da nota fiscal NF 123 (nota 2 de 3: nf-b.pdf) foram corrigidos pelo Financeiro: conta definida: 3.1.01; centro de custo definido: 201 – Armazém.',
    );
  });

  it('nunca fala da Contabilidade', () => {
    for (const change of [
      { title: 'NF', costCenter: { fromCode: '101', toCode: '201' } },
      { title: 'NF', account: { from: '1', to: '2' }, costCenter: { fromCode: '101', toCode: '201' } },
    ]) {
      expect(buildVersionChangeNotice(change, 'Era do armazém')).not.toContain('Contabilidade');
    }
  });

  it('adds the reason without doubling the final punctuation', () => {
    const change = { title: 'NF 123', costCenter: { fromCode: '101', toCode: '201' } };

    expect(buildVersionChangeNotice(change, 'Era do armazém')).toBe(
      'O centro de custo da nota fiscal NF 123 foi corrigido pelo Financeiro de 101 – Puxada para 201 – Armazém. Motivo: Era do armazém.',
    );
    expect(buildVersionChangeNotice(change, 'Era do armazém!')).toMatch(/Motivo: Era do armazém!$/);
  });

  it('o assunto diz o que mudou', () => {
    expect(versionChangeWhat({ account: true, costCenter: false })).toBe('ACCOUNT');
    expect(versionChangeWhat({ account: false, costCenter: true })).toBe('COST_CENTER');
    expect(versionChangeWhat({ account: true, costCenter: true })).toBe('ACCOUNT_AND_COST_CENTER');
  });
});

describe('versionChangeError e versionChangeKind', () => {
  const note = { choiceCode: '2.1.03', costCenterCode: '101' };

  it('sem nada para mudar é erro', () => {
    expect(versionChangeError({}, note)).toEqual({ code: 'INVALID', message: NOTHING_TO_CHANGE_MESSAGE });
  });

  it('cada valor que vem tem de ser diferente do atual, e o centro tem de existir', () => {
    expect(versionChangeError({ accountCode: '2.1.03' }, note)?.message).toBe('Escolha uma conta diferente da atual.');
    expect(versionChangeError({ accountCode: '3.1.01', costCenterCode: '101' }, note)?.message).toBe(
      'Escolha um centro de custo diferente do atual.',
    );
    expect(versionChangeError({ costCenterCode: '999' }, note)?.message).toBe('Centro de custo inexistente.');
  });

  it('só a conta, só o centro ou os dois passam', () => {
    expect(versionChangeError({ accountCode: '3.1.01' }, note)).toBeNull();
    expect(versionChangeError({ costCenterCode: '201' }, note)).toBeNull();
    expect(versionChangeError({ accountCode: '3.1.01', costCenterCode: '201' }, note)).toBeNull();
  });

  it('a nota sem conta ou sem centro recebe o que falta na mesma correção (a aprovação é de conta e centro)', () => {
    expect(versionChangeError({ accountCode: '3.1.01' }, { ...note, costCenterCode: null })?.code).toBe(
      'COST_CENTER_REQUIRED',
    );
    expect(
      versionChangeError({ accountCode: '3.1.01', costCenterCode: '201' }, { ...note, costCenterCode: null }),
    ).toBeNull();
    expect(versionChangeError({ costCenterCode: '201' }, { ...note, choiceCode: null })?.code).toBe('INVALID');
  });

  it('ACCOUNT quando a conta mudou, com ou sem o centro; COST_CENTER só com o centro', () => {
    expect(versionChangeKind({ accountCode: '3.1.01' })).toBe('ACCOUNT');
    expect(versionChangeKind({ accountCode: '3.1.01', costCenterCode: '201' })).toBe('ACCOUNT');
    expect(versionChangeKind({ costCenterCode: '201' })).toBe('COST_CENTER');
  });
});

describe('nextClassification', () => {
  const previousDay = new Date('2026-11-03T12:00:00.000Z');
  const now = new Date('2026-11-04T12:00:00.000Z');
  const user = { id: 9, name: '  Quem Mudou  ' };
  const row = {
    choiceCode: '2.1.03',
    choiceById: 1,
    choiceAt: previousDay,
    costCenterCode: '101',
    costCenterById: 1,
    costCenterAt: previousDay,
    costCenterValidatedAt: previousDay,
    costCenterValidatedById: 2,
    costCenterValidatedByName: 'Contabilidade',
    financeStatus: 'PENDING_APPROVAL' as const,
    approvedById: null,
    approvedAt: null,
    approvedAccountName: null,
    approvedByName: null,
  };
  const approvedByFinance = {
    financeStatus: 'APPROVED',
    approvedById: 9,
    approvedAt: now,
    approvedByName: 'Quem Mudou',
  };
  const noValidation = { costCenterValidatedAt: null, costCenterValidatedById: null, costCenterValidatedByName: null };

  it('só a conta: a conta nova por quem corrigiu, o centro fica, aprovada por quem corrigiu', () => {
    expect(nextClassification(row, { accountCode: '3.1.01' }, user, now, 'Serviços')).toEqual({
      ...row,
      choiceCode: '3.1.01',
      choiceById: 9,
      choiceAt: now,
      ...noValidation,
      ...approvedByFinance,
      approvedAccountName: 'Serviços',
    });
  });

  it('só o centro: o centro novo por quem corrigiu, a conta fica, aprovada por quem corrigiu', () => {
    expect(nextClassification(row, { costCenterCode: '201' }, user, now, 'Fornecedores')).toEqual({
      ...row,
      costCenterCode: '201',
      costCenterById: 9,
      costCenterAt: now,
      ...noValidation,
      ...approvedByFinance,
      approvedAccountName: 'Fornecedores',
    });
  });

  it('os dois: conta e centro novos numa versão só', () => {
    expect(nextClassification(row, { accountCode: '3.1.01', costCenterCode: '201' }, user, now, 'Serviços')).toEqual({
      ...row,
      choiceCode: '3.1.01',
      choiceById: 9,
      choiceAt: now,
      costCenterCode: '201',
      costCenterById: 9,
      costCenterAt: now,
      ...noValidation,
      ...approvedByFinance,
      approvedAccountName: 'Serviços',
    });
  });

  it('qualquer situação anterior (inclusive LEGACY ou já aprovada por outro) sai aprovada por quem corrigiu', () => {
    for (const financeStatus of ['LEGACY', 'APPROVED', 'SUPERSEDED'] as const) {
      const result = nextClassification(
        { ...row, financeStatus, approvedById: 3, approvedAt: previousDay, approvedByName: 'Outro' },
        { costCenterCode: '201' },
        user,
        now,
        null,
      );

      expect(result.financeStatus).toBe('APPROVED');
      expect(result.approvedById).toBe(9);
      expect(result.approvedAt).toBe(now);
    }
  });
});

describe('formatInvoiceAccount', () => {
  it('shows code and name, or only the code without a name', () => {
    expect(formatInvoiceAccount('2.1.03', 'Fornecedores')).toBe('2.1.03 – Fornecedores');
    expect(formatInvoiceAccount('2.1.03', null)).toBe('2.1.03');
  });
});

describe('isValidChangeReason', () => {
  it('requires 10 to 500 characters after trim', () => {
    expect(isValidChangeReason('   123456789   ')).toBe(false);
    expect(isValidChangeReason('  1234567890  ')).toBe(true);
    expect(isValidChangeReason('x'.repeat(500))).toBe(true);
    expect(isValidChangeReason('x'.repeat(501))).toBe(false);
  });
});

describe('versionChangeNoticeLine com várias notas', () => {
  const document = { index: 2, total: 3, title: 'nf-b.pdf' };

  it('diz a nota na troca de conta', () => {
    expect(
      versionChangeNoticeLine({
        title: 'Compra',
        account: { from: '2.1.03 – Fornecedores', to: '3.1.01 – Serviços de terceiros' },
        document,
      }),
    ).toBe(
      'A conta contábil da nota fiscal Compra (nota 2 de 3: nf-b.pdf) foi alterada pelo Financeiro de 2.1.03 – Fornecedores para 3.1.01 – Serviços de terceiros.',
    );
    expect(versionChangeNoticeLine({ title: 'Compra', account: { from: null, to: '3.1.01' }, document })).toBe(
      'A conta contábil da nota fiscal Compra (nota 2 de 3: nf-b.pdf) foi definida pelo Financeiro: 3.1.01.',
    );
  });

  it('diz a nota na correção do centro', () => {
    expect(
      versionChangeNoticeLine({
        title: 'Compra',
        costCenter: { fromCode: '101', toCode: '201' },
        document: { index: 3, total: 3, title: 'nf-c.pdf' },
      }),
    ).toBe(
      'O centro de custo da nota fiscal Compra (nota 3 de 3: nf-c.pdf) foi corrigido pelo Financeiro de 101 – Puxada para 201 – Armazém.',
    );
  });

  it('sem a nota, a frase de antes', () => {
    expect(versionChangeNoticeLine({ title: 'NF 123', account: { from: '2.1.03', to: '3.1.01' } })).toBe(
      'A conta contábil da nota fiscal NF 123 foi alterada pelo Financeiro de 2.1.03 para 3.1.01.',
    );
  });
});

describe('nextInvoiceFiles', () => {
  const previousDay = new Date('2026-11-03T12:00:00.000Z');
  const now = new Date('2026-11-04T12:00:00.000Z');
  const user = { id: 9, name: '  Quem Mudou  ' };

  const note = (id: string, choiceCode: string, costCenterCode: string, approved: boolean) => ({
    id,
    kind: 'NF' as const,
    choiceCode,
    choiceById: 1,
    choiceAt: previousDay,
    acceptedSuggestion: true,
    costCenterCode,
    costCenterById: 1,
    costCenterAt: previousDay,
    costCenterValidatedAt: previousDay,
    costCenterValidatedById: 2,
    costCenterValidatedByName: 'Contabilidade',
    approvedById: approved ? 3 : null,
    approvedAt: approved ? previousDay : null,
    approvedAccountName: approved ? 'Fornecedores' : null,
    approvedByName: approved ? 'Financeiro' : null,
  });

  const boleto = {
    ...note('boleto', '', '', false),
    kind: 'BOLETO' as const,
    choiceCode: null,
    costCenterCode: null,
    acceptedSuggestion: null,
    costCenterValidatedAt: null,
    costCenterValidatedById: null,
    costCenterValidatedByName: null,
  };

  const noValidation = { costCenterValidatedAt: null, costCenterValidatedById: null, costCenterValidatedByName: null };
  const strip = ({ id: _id, kind: _kind, ...columns }: InvoiceFileVersionRow) => ({ ...columns, ...noValidation });

  it('uma nota: igual a nextClassification (só a conta, aprovada por quem corrigiu)', () => {
    const a = note('a', '2.1.03', '101', false);
    const change = { accountCode: '3.1.01' };
    const result = nextInvoiceFiles({
      files: [a, boleto],
      targetFileId: 'a',
      change,
      user,
      now,
      accountName: 'Serviços',
    });
    const { financeStatus, ...expected } = nextClassification(
      { ...a, financeStatus: 'PENDING_APPROVAL' },
      change,
      user,
      now,
      'Serviços',
    );

    expect(financeStatus).toBe('APPROVED');
    expect(result.financeStatus).toBe('APPROVED');
    expect(result.files.get('a')).toEqual({ ...strip(a), ...expected });
    expect(result.files.get('a')?.approvedById).toBe(9);
    expect(result.files.get('boleto')).toEqual(strip(boleto));
  });

  it('uma nota, só o centro: aprovada por quem corrigiu, sem a validação de antes', () => {
    const a = note('a', '2.1.03', '101', true);
    const result = nextInvoiceFiles({
      files: [a],
      targetFileId: 'a',
      change: { costCenterCode: '201' },
      user,
      now,
      accountName: 'Fornecedores',
    });

    expect(result.financeStatus).toBe('APPROVED');
    expect(result.files.get('a')).toEqual({
      ...strip(a),
      costCenterCode: '201',
      costCenterById: 9,
      costCenterAt: now,
      approvedById: 9,
      approvedAt: now,
      approvedAccountName: 'Fornecedores',
      approvedByName: 'Quem Mudou',
    });
  });

  const three = () => [
    note('a', '2.1.03', '101', true),
    note('b', '2.1.03', '201', false),
    note('c', '2.1.03', '301', true),
    boleto,
  ];

  const noApproval = { approvedById: null, approvedAt: null, approvedAccountName: null, approvedByName: null };

  it('três notas, só a conta de b: todas aguardam o Financeiro, a e c com a conta e o centro de antes', () => {
    const files = three();
    const result = nextInvoiceFiles({
      files,
      targetFileId: 'b',
      change: { accountCode: '3.1.01' },
      user,
      now,
      accountName: 'Serviços',
    });

    expect(result.financeStatus).toBe('PENDING_APPROVAL');
    expect(result.files.get('a')).toEqual({ ...strip(files[0]), ...noApproval });
    expect(result.files.get('b')).toEqual({
      ...strip(files[1]),
      choiceCode: '3.1.01',
      choiceById: 9,
      choiceAt: now,
      ...noApproval,
    });
    expect(result.files.get('c')).toEqual({ ...strip(files[2]), ...noApproval });
    expect(result.files.get('boleto')).toEqual(strip(boleto));
  });

  it('três notas, conta e centro de c: c muda nos dois, todas aguardam o Financeiro, nenhuma validação vai junto', () => {
    const files = three();
    const result = nextInvoiceFiles({
      files,
      targetFileId: 'c',
      change: { accountCode: '3.1.01', costCenterCode: '201' },
      user,
      now,
      accountName: 'Serviços',
    });

    expect(result.financeStatus).toBe('PENDING_APPROVAL');
    expect(result.files.get('a')).toEqual({ ...strip(files[0]), ...noApproval });
    expect(result.files.get('b')).toEqual({ ...strip(files[1]), ...noApproval });
    expect(result.files.get('c')).toEqual({
      ...strip(files[2]),
      choiceCode: '3.1.01',
      choiceById: 9,
      choiceAt: now,
      costCenterCode: '201',
      costCenterById: 9,
      costCenterAt: now,
      ...noApproval,
    });

    for (const columns of result.files.values()) {
      expect(columns.costCenterValidatedAt).toBeNull();
    }
  });

  it('a saída leva só as colunas de versão, mesmo com a linha inteira do banco', () => {
    const versionKeys = Object.keys(strip(note('x', '2.1.03', '101', false))).sort();
    const extra = { envelopeId: 'env', envelopeItemId: 'item', order: 1, title: 'nf-a.pdf', createdAt: now };
    const withExtra = (file: InvoiceFileVersionRow) => ({ ...file, ...extra }) as InvoiceFileVersionRow;

    for (const files of [[note('a', '2.1.03', '101', false), boleto], three()]) {
      for (const change of [
        { accountCode: '3.1.01' },
        { costCenterCode: '401' },
        { accountCode: '3', costCenterCode: '401' },
      ]) {
        const result = nextInvoiceFiles({
          files: files.map(withExtra),
          targetFileId: 'a',
          change,
          user,
          now,
          accountName: 'Serviços',
        });

        for (const columns of result.files.values()) {
          expect(Object.keys(columns).sort()).toEqual(versionKeys);
        }
      }
    }
  });

  it('a nota alvo tem de ser uma nota do envio', () => {
    expect(() =>
      nextInvoiceFiles({
        files: three(),
        targetFileId: 'boleto',
        change: { accountCode: '3.1.01' },
        user,
        now,
        accountName: null,
      }),
    ).toThrow();
  });
});
