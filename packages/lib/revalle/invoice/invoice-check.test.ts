import { describe, expect, it } from 'vitest';

import {
  accessKeyCnpj,
  accessKeyUf,
  buildInvoiceCheckItems,
  type CnpjLookup,
  companyNamesMatch,
  findCompanyCnpjInText,
  formatCnpj,
  type InvoiceCheckInput,
  invoiceCheckMark,
  invoiceCheckMessage,
  invoiceCheckStatus,
  invoiceNumberFromAccessKey,
  isCnpjLookupEnabled,
  isPersonIssuer,
  normalizeReadInvoiceNumber,
  parseCnpjLookupResponse,
  parseCompanyCnpjs,
  RECEITA_PORTAL_LINKS,
  readStoredCheckItems,
  receitaPortalFor,
  receitaProblemLabel,
  visibleInvoiceCheckItems,
} from './invoice-check';

const checkDigitOf = (first43: string): number => {
  let total = 0;

  for (let position = 0; position < 43; position++) {
    total += Number(first43[position]) * (2 + ((42 - position) % 8));
  }

  const rest = total % 11;

  return rest < 2 ? 0 : 11 - rest;
};

// UF 29 (BA), 10/2024, CNPJ 12.345.678/0001-95, modelo 55, série 001, número 000012345.
const NFE_KEY = '29241012345678000195550010000123451123456784';
const withModel = (model: string) => {
  const first43 = `${NFE_KEY.slice(0, 20)}${model}${NFE_KEY.slice(22, 43)}`;

  return `${first43}${checkDigitOf(first43)}`;
};

const ISSUER_CNPJ = '12345678000195';
// CNPJs válidos da "Revalle" de teste (dígitos verificadores certos).
const REVALLE_A = '11222333000181';
const REVALLE_B = '11444777000161';

const active: CnpjLookup = {
  status: 'FOUND',
  legalName: 'FORNECEDOR FALSO LTDA',
  tradeName: 'LOJA DO FORNECEDOR',
  situation: 'ATIVA',
};

const input = (overrides: Partial<InvoiceCheckInput> = {}): InvoiceCheckInput => ({
  accessKeys: [NFE_KEY],
  invoiceNumber: '12345',
  supplierName: 'Fornecedor Falso Ltda.',
  pages: [`DANFE destinatário REVALLE CNPJ ${formatCnpj(REVALLE_A)}`],
  isSparse: false,
  companyCnpjs: [REVALLE_A],
  issuer: active,
  ...overrides,
});

const byCode = (items: ReturnType<typeof buildInvoiceCheckItems>) =>
  Object.fromEntries(items.map((item) => [item.code, item]));

describe('chave de acesso', () => {
  it('lê o número (posições 26 a 34, sem zeros à esquerda), o CNPJ e a UF', () => {
    expect(invoiceNumberFromAccessKey(NFE_KEY)).toBe('12345');
    expect(accessKeyCnpj(NFE_KEY)).toBe(ISSUER_CNPJ);
    expect(accessKeyUf(NFE_KEY)).toBe('BA');
    expect(invoiceNumberFromAccessKey('123')).toBeNull();
  });

  it('número zero fica "0"', () => {
    const first43 = `${NFE_KEY.slice(0, 25)}000000000${NFE_KEY.slice(34, 43)}`;

    expect(invoiceNumberFromAccessKey(`${first43}${checkDigitOf(first43)}`)).toBe('0');
  });
});

describe('número lido × número da chave', () => {
  it('normaliza o lido só com os dígitos, sem zeros à esquerda', () => {
    expect(normalizeReadInvoiceNumber('000.012.345')).toBe('12345');
    expect(normalizeReadInvoiceNumber('Nº 12345')).toBe('12345');
    expect(normalizeReadInvoiceNumber('sem número')).toBeNull();
    expect(normalizeReadInvoiceNumber(null)).toBeNull();
  });

  it('confere, avisa ou fica sem comparação', () => {
    expect(byCode(buildInvoiceCheckItems(input())).NUMBER.result).toBe('OK');
    expect(byCode(buildInvoiceCheckItems(input({ invoiceNumber: '000012345' }))).NUMBER.result).toBe('OK');

    const wrong = byCode(buildInvoiceCheckItems(input({ invoiceNumber: '123' }))).NUMBER;

    expect(wrong.result).toBe('WARN');
    expect(invoiceCheckMessage(wrong)).toBe('O número lido (123) não é o da chave (12345)');

    const unread = byCode(buildInvoiceCheckItems(input({ invoiceNumber: null }))).NUMBER;

    expect(unread.result).toBe('NONE');
  });
});

describe('nome do fornecedor × razão social', () => {
  it('ignora acento, caixa e LTDA/ME/EIRELI/S.A.', () => {
    expect(companyNamesMatch('Fornecedor Falso Ltda.', 'FORNECEDOR FALSO LTDA')).toBe(true);
    expect(companyNamesMatch('Comércio São João ME', 'COMERCIO SAO JOAO EIRELI')).toBe(true);
    expect(companyNamesMatch('Acme S.A.', 'ACME SA')).toBe(true);
    expect(companyNamesMatch('Acme S/A', 'ACME')).toBe(true);
  });

  it('metade das palavras do nome mais curto em comum basta', () => {
    expect(companyNamesMatch('Posto Ipiranga', 'COMPANHIA BRASILEIRA DE PETROLEO IPIRANGA')).toBe(true);
  });

  it('uma palavra comum sozinha não basta, e a comparação é por palavra inteira', () => {
    expect(companyNamesMatch('Comercial Silva', 'COMERCIAL SOUZA LTDA')).toBe(false);
    expect(companyNamesMatch('Posto Central', 'POSTO PARQUE LTDA')).toBe(false);
    expect(companyNamesMatch('Acme', 'ACMEX COMERCIO LTDA')).toBe(false);
    expect(companyNamesMatch('Distribuidora Nordeste', 'DISTRIBUIDORA NORDESTE LTDA')).toBe(true);
  });

  it('diferença forte não bate; sem um dos nomes, não compara', () => {
    expect(companyNamesMatch('Padaria Pão Quente', 'TRANSPORTADORA RAPIDA LTDA')).toBe(false);
    expect(companyNamesMatch(null, 'ACME')).toBeNull();
    expect(companyNamesMatch('LTDA', 'ACME')).toBeNull();
  });

  it('vale o nome fantasia quando a razão social não bate', () => {
    const items = byCode(buildInvoiceCheckItems(input({ supplierName: 'Loja do Fornecedor' })));

    expect(items.SUPPLIER_NAME.result).toBe('OK');
  });

  it('avisa quando nenhum dos dois bate', () => {
    const item = byCode(buildInvoiceCheckItems(input({ supplierName: 'Padaria Pão Quente' }))).SUPPLIER_NAME;

    expect(item.result).toBe('WARN');
    expect(invoiceCheckMessage(item)).toBe('O fornecedor lido não parece ser o dono do CNPJ da chave');
  });
});

describe('CNPJs da Revalle (variável)', () => {
  it('aceita com ou sem pontuação, separados por vírgula, e tira repetidos e inválidos', () => {
    expect(parseCompanyCnpjs(`${formatCnpj(REVALLE_A)}, ${REVALLE_B} ,${REVALLE_A}`)).toEqual([REVALLE_A, REVALLE_B]);
    expect(parseCompanyCnpjs('11.222.333/0001-80, 123')).toEqual([]);
    expect(parseCompanyCnpjs(undefined)).toEqual([]);
    expect(parseCompanyCnpjs('')).toEqual([]);
  });

  it('acha o CNPJ no texto com ou sem pontuação, fora da chave de 44 dígitos', () => {
    expect(findCompanyCnpjInText([`Tomador CNPJ: ${formatCnpj(REVALLE_B)}.`], [REVALLE_A, REVALLE_B])).toBe(REVALLE_B);
    expect(findCompanyCnpjInText([`CNPJ ${REVALLE_A}`], [REVALLE_A])).toBe(REVALLE_A);
    expect(findCompanyCnpjInText([`9${REVALLE_A}9`], [REVALLE_A])).toBeNull();
    expect(findCompanyCnpjInText(['nada aqui'], [REVALLE_A])).toBeNull();
    // Nota emitida pela própria Revalle: o CNPJ do emitente não conta como destinatária.
    expect(findCompanyCnpjInText([`Emitente CNPJ ${REVALLE_A}`], [REVALLE_A], REVALLE_A)).toBeNull();
  });

  it('destinatária: achou, não achou, sem lista ou nota sem texto', () => {
    const found = byCode(buildInvoiceCheckItems(input())).RECIPIENT;

    expect(found.result).toBe('OK');
    expect(invoiceCheckMessage(found)).toBe('Destinatária: Revalle (11.222.333/0001-81)');

    const missing = byCode(buildInvoiceCheckItems(input({ pages: ['DANFE sem a Revalle'] }))).RECIPIENT;

    expect(missing.result).toBe('WARN');
    expect(invoiceCheckMessage(missing)).toBe('Nenhum CNPJ da Revalle aparece na nota');

    const unset = byCode(buildInvoiceCheckItems(input({ companyCnpjs: [] }))).RECIPIENT;

    expect(unset.result).toBe('NONE');
    expect(invoiceCheckMessage(unset)).toBe('Configure os CNPJs da Revalle');

    expect(byCode(buildInvoiceCheckItems(input({ isSparse: true, pages: [] }))).RECIPIENT.result).toBe('NONE');
  });
});

describe('CNPJ do emitente na Receita', () => {
  it('ativo, baixado, não encontrado, sem resposta e desligado', () => {
    const ok = byCode(buildInvoiceCheckItems(input())).ISSUER;

    expect(ok.result).toBe('OK');
    expect(invoiceCheckMessage(ok)).toBe('Fornecedor ativo na Receita: FORNECEDOR FALSO LTDA');

    const closed = byCode(
      buildInvoiceCheckItems(input({ issuer: { ...active, situation: 'BAIXADA' } as CnpjLookup })),
    ).ISSUER;

    expect(closed.result).toBe('WARN');
    expect(invoiceCheckMessage(closed)).toBe('CNPJ baixada na Receita');

    const missing = byCode(buildInvoiceCheckItems(input({ issuer: { status: 'NOT_FOUND' } }))).ISSUER;

    expect(missing.result).toBe('WARN');

    const down = byCode(buildInvoiceCheckItems(input({ issuer: { status: 'UNAVAILABLE' } }))).ISSUER;

    expect(down.result).toBe('NONE');
    expect(invoiceCheckMessage(down)).toBe('Não foi possível consultar agora');
    expect(byCode(buildInvoiceCheckItems(input({ issuer: { status: 'UNAVAILABLE' } }))).SUPPLIER_NAME.result).toBe(
      'NONE',
    );

    expect(byCode(buildInvoiceCheckItems(input({ issuer: { status: 'DISABLED' } }))).ISSUER.result).toBe('NONE');
  });

  it('lê a resposta da BrasilAPI e a variável de desligar', () => {
    expect(
      parseCnpjLookupResponse({
        cnpj: ISSUER_CNPJ,
        razao_social: ' ACME  LTDA ',
        nome_fantasia: null,
        descricao_situacao_cadastral: 'Ativa',
      }),
    ).toEqual({ legalName: 'ACME LTDA', tradeName: null, situation: 'ATIVA' });
    expect(parseCnpjLookupResponse('x')).toBeNull();
    // MEI: o CPF do dono no fim da razão social sai.
    expect(
      parseCnpjLookupResponse({ razao_social: 'JOAO DA SILVA 12345678909', nome_fantasia: 'JOAO 123.456.789-09' }),
    ).toEqual({ legalName: 'JOAO DA SILVA', tradeName: 'JOAO', situation: null });
    expect(isCnpjLookupEnabled(undefined)).toBe(true);
    expect(isCnpjLookupEnabled(' Disabled ')).toBe(false);
  });
});

describe('emitente pessoa física', () => {
  it('"000" + CPF válido não é consultado e fica "—"', () => {
    expect(isPersonIssuer('00012345678909')).toBe(true);
    expect(isPersonIssuer(ISSUER_CNPJ)).toBe(false);

    const item = byCode(buildInvoiceCheckItems(input({ issuer: { status: 'PERSON' } }))).ISSUER;

    expect(item.result).toBe('NONE');
    expect(item.cnpj).toBeNull();
    expect(invoiceCheckMessage(item)).toBe('Emitente pessoa física: sem consulta na Receita');
  });
});

describe('nota sem chave e situação geral', () => {
  it('sem chave: "—", e a conferência fica incompleta (nunca "ok" nem atenção pela falta da chave)', () => {
    const items = buildInvoiceCheckItems(input({ accessKeys: [], companyCnpjs: [] }));
    const codes = byCode(items);

    expect(codes.ACCESS_KEY.result).toBe('NONE');
    expect(invoiceCheckMessage(codes.ACCESS_KEY)).toBe(
      'Nota sem chave de acesso no PDF (NFS-e municipal ou imagem): confira na prefeitura',
    );
    expect(codes.ISSUER.result).toBe('NONE');
    expect(invoiceCheckStatus(items)).toBe('INCOMPLETE');
  });

  it('consulta sem resposta ou lista de CNPJs vazia: incompleta; um ⚠ vence', () => {
    expect(invoiceCheckStatus(buildInvoiceCheckItems(input({ issuer: { status: 'UNAVAILABLE' } })))).toBe('INCOMPLETE');
    expect(invoiceCheckStatus(buildInvoiceCheckItems(input({ companyCnpjs: [] })))).toBe('INCOMPLETE');
    expect(
      invoiceCheckStatus(buildInvoiceCheckItems(input({ issuer: { status: 'UNAVAILABLE' }, invoiceNumber: '9' }))),
    ).toBe('ATTENTION');
    expect(invoiceCheckStatus([])).toBe('INCOMPLETE');
  });

  it('chave válida: frase com o modelo; atenção com qualquer ⚠', () => {
    const items = buildInvoiceCheckItems(input());

    expect(invoiceCheckMessage(byCode(items).ACCESS_KEY)).toBe('Chave de acesso válida (NF-e, modelo 55)');
    expect(invoiceCheckStatus(items)).toBe('OK');
    expect(invoiceCheckStatus(buildInvoiceCheckItems(input({ invoiceNumber: '9' })))).toBe('ATTENTION');
  });

  it('o gravado volta igual, e o desconhecido sai', () => {
    const items = buildInvoiceCheckItems(input());

    expect(readStoredCheckItems(JSON.parse(JSON.stringify(items)))).toEqual(items);
    expect(readStoredCheckItems([{ code: 'X' }, null])).toEqual([]);
    expect(readStoredCheckItems(null)).toEqual([]);
  });
});

describe('links por modelo', () => {
  it('NF-e, CT-e, CT-e OS, NFC-e e NFS-e', () => {
    expect(receitaPortalFor([NFE_KEY])).toEqual({ kind: 'NFE', url: RECEITA_PORTAL_LINKS.NFE, accessKey: NFE_KEY });
    expect(receitaPortalFor([withModel('57')]).kind).toBe('CTE');
    expect(receitaPortalFor([withModel('67')]).url).toBe(RECEITA_PORTAL_LINKS.CTE);
    expect(receitaPortalFor([withModel('65')])).toEqual({
      kind: 'NFCE',
      url: null,
      accessKey: withModel('65'),
      uf: 'BA',
    });
    expect(receitaPortalFor([])).toEqual({ kind: 'NFSE', url: RECEITA_PORTAL_LINKS.NFSE, accessKey: null });
  });

  it('os portais oficiais', () => {
    expect(RECEITA_PORTAL_LINKS.NFE).toBe(
      'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g=',
    );
    expect(RECEITA_PORTAL_LINKS.CTE).toBe(
      'https://www.cte.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=mCK/KoCqru0=',
    );
    expect(RECEITA_PORTAL_LINKS.NFSE).toBe('https://www.nfse.gov.br/consultapublica');
  });
});

describe('marca da lista e motivo', () => {
  it('a marcação na Receita vence a automática', () => {
    expect(invoiceCheckMark({ status: 'ATTENTION', receitaResult: 'VALID' })).toBe('RECEITA_VALID');
    expect(invoiceCheckMark({ status: 'OK', receitaResult: 'PROBLEM' })).toBe('RECEITA_PROBLEM');
    expect(invoiceCheckMark({ status: 'ATTENTION', receitaResult: null })).toBe('ATTENTION');
    expect(invoiceCheckMark({ status: 'OK', receitaResult: null })).toBe('OK');
    expect(invoiceCheckMark({ status: 'INCOMPLETE', receitaResult: null })).toBe('INCOMPLETE');
    expect(invoiceCheckMark({ status: 'INCOMPLETE', receitaResult: 'VALID' })).toBe('RECEITA_VALID');
    expect(invoiceCheckMark({ status: 'PENDING', receitaResult: null })).toBeNull();
    expect(invoiceCheckMark({ status: null, receitaResult: null })).toBeNull();
  });

  it('motivo com o detalhe', () => {
    expect(receitaProblemLabel('CANCELLED', null)).toBe('cancelada');
    expect(receitaProblemLabel('OTHER', ' carimbo ilegível ')).toBe('outro: carimbo ilegível');
  });
});

describe('conferências visíveis na página (v.31)', () => {
  const codesOf = (items: ReturnType<typeof visibleInvoiceCheckItems>) =>
    items.map((item) => `${item.code}:${item.result}`);

  it('sem chave: nenhuma linha "—" que só repete a falta da chave; o ⚠ continua', () => {
    const noKey = buildInvoiceCheckItems(input({ accessKeys: [] }));

    expect(codesOf(visibleInvoiceCheckItems(noKey))).toEqual([]);

    const noKeyWithoutRevalle = buildInvoiceCheckItems(input({ accessKeys: [], pages: ['NFS-e sem a Revalle'] }));

    expect(codesOf(visibleInvoiceCheckItems(noKeyWithoutRevalle))).toEqual(['RECIPIENT:WARN']);

    const scanned = buildInvoiceCheckItems(input({ accessKeys: [], isSparse: true, pages: [] }));

    expect(codesOf(visibleInvoiceCheckItems(scanned))).toEqual(['RECIPIENT:NONE']);
    expect(visibleInvoiceCheckItems(buildInvoiceCheckItems(input({ accessKeys: [], companyCnpjs: [] })))).toEqual([]);
  });

  it('com chave: todas, salvo o fornecedor sem comparação quando a linha do CNPJ já explica', () => {
    expect(codesOf(visibleInvoiceCheckItems(buildInvoiceCheckItems(input())))).toEqual([
      'ACCESS_KEY:OK',
      'NUMBER:OK',
      'ISSUER:OK',
      'SUPPLIER_NAME:OK',
      'RECIPIENT:OK',
    ]);

    const down = visibleInvoiceCheckItems(buildInvoiceCheckItems(input({ issuer: { status: 'UNAVAILABLE' } })));

    expect(codesOf(down)).toEqual(['ACCESS_KEY:OK', 'NUMBER:OK', 'ISSUER:NONE', 'RECIPIENT:OK']);

    const unread = visibleInvoiceCheckItems(buildInvoiceCheckItems(input({ supplierName: null, invoiceNumber: null })));

    expect(codesOf(unread)).toEqual([
      'ACCESS_KEY:OK',
      'NUMBER:NONE',
      'ISSUER:OK',
      'SUPPLIER_NAME:NONE',
      'RECIPIENT:OK',
    ]);
  });
});
