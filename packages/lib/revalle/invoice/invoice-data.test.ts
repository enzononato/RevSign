import { describe, expect, it } from 'vitest';

import {
  displayAmountCents,
  EMPTY_INVOICE_DATA,
  formatInvoiceAmount,
  formatInvoiceAmountCsv,
  formatInvoiceAmountsLine,
  formatInvoiceDataLine,
  invoiceAmountsOf,
  normalizeInvoiceData,
} from './invoice-data';

// Chave fictícia de 44 dígitos com UF, mês, CNPJ, modelo 55 e dígito verificador certos.
const VALID_KEY = '29241012345678000195550010000123451123456784';

// Troca o modelo (posições 20 e 21) e recalcula o dígito verificador.
const withModel = (model: string) => {
  const first43 = `${VALID_KEY.slice(0, 20)}${model}${VALID_KEY.slice(22, 43)}`;
  let total = 0;

  for (let position = 0; position < 43; position++) {
    total += Number(first43[position]) * (2 + ((42 - position) % 8));
  }

  const rest = total % 11;

  return `${first43}${rest < 2 ? 0 : 11 - rest}`;
};

describe('normalizeInvoiceData', () => {
  it('aparam o texto, aceitam o número da nota como número e guardam o valor em centavos', () => {
    expect(
      normalizeInvoiceData({ supplierName: '  ACME LTDA ', invoiceNumber: 123, totalAmount: 1234.56, accessKey: null }),
    ).toEqual({
      ...EMPTY_INVOICE_DATA,
      supplierName: 'ACME LTDA',
      invoiceNumber: '123',
      totalAmountCents: 123456,
      payableAmountCents: 123456,
    });
  });

  it('v.61: com retenção, o valor da nota é o líquido; sem ele, o total; o bruto só quando é o único', () => {
    // NFS-e de R$ 1.000,00 com ISS retido de R$ 50,00: o boleto cobra R$ 950,00.
    expect(normalizeInvoiceData({ grossAmount: 1000, netAmount: 950, totalAmount: 1000 })).toMatchObject({
      grossAmountCents: 100000,
      netAmountCents: 95000,
      payableAmountCents: 100000,
      totalAmountCents: 95000,
    });
    expect(normalizeInvoiceData({ grossAmount: 1000, netAmount: null, totalAmount: 1100 }).totalAmountCents).toBe(
      110000,
    );
    expect(normalizeInvoiceData({ grossAmount: 1000 }).totalAmountCents).toBe(100000);
    expect(normalizeInvoiceData({ grossAmount: 'mil', netAmount: -1, totalAmount: 0 }).totalAmountCents).toBeNull();
  });

  it('valor fora do que é possível pagar fica vazio', () => {
    for (const totalAmount of ['abc', '1234.56', -5, 0, 0.004, 21474836.48, Number.NaN, Number.POSITIVE_INFINITY, {}]) {
      expect(normalizeInvoiceData({ totalAmount }).totalAmountCents).toBeNull();
    }
  });

  it('o limite de cima é o maior inteiro que a coluna guarda', () => {
    expect(normalizeInvoiceData({ totalAmount: 21474836.47 }).totalAmountCents).toBe(2147483647);
    expect(normalizeInvoiceData({ totalAmount: 0.01 }).totalAmountCents).toBe(1);
  });

  it('arredonda a conta de ponto flutuante para o centavo certo', () => {
    expect(normalizeInvoiceData({ totalAmount: 0.1 + 0.2 }).totalAmountCents).toBe(30);
    expect(normalizeInvoiceData({ totalAmount: 1234.56 }).totalAmountCents).toBe(123456);
  });

  it('corta o fornecedor em 200 e o número em 60 caracteres', () => {
    expect(normalizeInvoiceData({ supplierName: 'a'.repeat(300) }).supplierName).toHaveLength(200);
    expect(normalizeInvoiceData({ invoiceNumber: 'b'.repeat(90) }).invoiceNumber).toHaveLength(60);
  });

  it('o corte não parte um caractere de dois códigos ao meio', () => {
    const cut = normalizeInvoiceData({ supplierName: '😀'.repeat(250) }).supplierName ?? '';

    expect(Array.from(cut)).toHaveLength(200);
    expect(JSON.parse(JSON.stringify(cut))).toBe(cut);
  });

  it('tira caracteres de controle e troca quebras de linha por espaço', () => {
    expect(normalizeInvoiceData({ supplierName: 'A\u0000B\nC' }).supplierName).toBe('AB C');
    expect(normalizeInvoiceData({ supplierName: ' A \t\r\n  B ' }).supplierName).toBe('A B');
  });

  it('tira os caracteres que invertem o sentido do texto e o par solto de um caractere de dois códigos', () => {
    expect(normalizeInvoiceData({ supplierName: 'ACME‮atad' }).supplierName).toBe('ACMEatad');
    expect(normalizeInvoiceData({ supplierName: 'A\uD83DB' }).supplierName).toBe('AB');
  });

  it('o texto que parece fórmula fica como está: a planilha é quem neutraliza', () => {
    expect(normalizeInvoiceData({ supplierName: '=HYPERLINK("x")' }).supplierName).toBe('=HYPERLINK("x")');
  });

  it('texto vazio, só de espaços ou de tipo errado fica vazio', () => {
    expect(normalizeInvoiceData({ supplierName: '   ', invoiceNumber: '\u0000' })).toEqual(EMPTY_INVOICE_DATA);
    expect(normalizeInvoiceData({ supplierName: 5, invoiceNumber: {}, accessKey: 7 })).toEqual(EMPTY_INVOICE_DATA);
    expect(normalizeInvoiceData({ invoiceNumber: -3 }).invoiceNumber).toBeNull();
    expect(normalizeInvoiceData({ invoiceNumber: 1.5 }).invoiceNumber).toBeNull();
  });

  it('a palavra "null", "N/A" ou "Não informado" no lugar do dado fica vazia, em qualquer caixa', () => {
    for (const word of ['null', 'NULL', ' Null ', 'n/a', 'N/A', 'Não informado', 'NÃO INFORMADO', 'não  informado']) {
      expect(normalizeInvoiceData({ supplierName: word, invoiceNumber: word }), word).toEqual(EMPTY_INVOICE_DATA);
    }

    // Só a palavra inteira: um nome ou número que a contém continua valendo.
    expect(normalizeInvoiceData({ supplierName: 'Nullus N/A Comércio', invoiceNumber: 'N/A-12' })).toEqual({
      ...EMPTY_INVOICE_DATA,
      supplierName: 'Nullus N/A Comércio',
      invoiceNumber: 'N/A-12',
    });
  });

  it('a chave só vale com 44 dígitos e o dígito verificador certo', () => {
    expect(normalizeInvoiceData({ accessKey: '123' }).accessKey).toBeNull();
    expect(normalizeInvoiceData({ accessKey: `${VALID_KEY.slice(0, 43)}0` }).accessKey).toBeNull();
    expect(normalizeInvoiceData({ accessKey: VALID_KEY }).accessKey).toBe(VALID_KEY);
    expect(normalizeInvoiceData({ accessKey: VALID_KEY.replace(/(\d{4})(?=\d)/g, '$1 ') }).accessKey).toBe(VALID_KEY);
  });

  it('a chave aceita também CT-e (modelos 57 e 67) e continua recusando os outros modelos', () => {
    for (const model of ['57', '67']) {
      const key = withModel(model);

      expect(normalizeInvoiceData({ accessKey: key }).accessKey, `modelo ${model}`).toBe(key);
    }

    expect(normalizeInvoiceData({ accessKey: withModel('01') }).accessKey).toBeNull();
  });

  it('CPF no nome do fornecedor sai mascarado: o nome da empresa de um MEI termina no CPF do dono', () => {
    const masked = '***.***.***-**';

    for (const [raw, expected] of [
      ['JOAO DA SILVA 123.456.789-09', `JOAO DA SILVA ${masked}`],
      ['MARIA SOUZA 12345678909', `MARIA SOUZA ${masked}`],
      ['PEDRO LIMA CPF 12345678909', `PEDRO LIMA CPF ${masked}`],
      ['ANA 123\u200B45678909 ME', `ANA ${masked} ME`],
    ] as const) {
      expect(normalizeInvoiceData({ supplierName: raw }).supplierName, raw).toBe(expected);
    }
  });

  it('o CPF perto do corte de 200 caracteres não deixa dígito para trás', () => {
    const cut = normalizeInvoiceData({ supplierName: `${'A'.repeat(195)} 12345678909` }).supplierName ?? '';

    expect(cut).toHaveLength(200);
    expect(cut).not.toMatch(/\d/);
  });

  it('CNPJ, número de nota e outros números do nome do fornecedor ficam como estão', () => {
    expect(normalizeInvoiceData({ supplierName: 'ACME 12.345.678/0001-95' }).supplierName).toBe(
      'ACME 12.345.678/0001-95',
    );
    expect(normalizeInvoiceData({ supplierName: 'ACME 12345678000195' }).supplierName).toBe('ACME 12345678000195');
    expect(normalizeInvoiceData({ supplierName: 'Loja 24 Horas 2000' }).supplierName).toBe('Loja 24 Horas 2000');
    expect(normalizeInvoiceData({ invoiceNumber: '12345678909' }).invoiceNumber).toBe('12345678909');
  });

  it('nunca lança, seja qual for a entrada', () => {
    for (const raw of [null, undefined, 5, 'texto', [], [1], { totalAmount: Symbol.iterator }]) {
      expect(normalizeInvoiceData(raw)).toEqual(EMPTY_INVOICE_DATA);
    }

    expect(EMPTY_INVOICE_DATA).toEqual({
      supplierName: null,
      invoiceNumber: null,
      totalAmountCents: null,
      grossAmountCents: null,
      netAmountCents: null,
      payableAmountCents: null,
      accessKey: null,
    });
  });
});

describe('formatInvoiceAmount', () => {
  it('escreve em reais, com ponto nos milhares e vírgula nos centavos', () => {
    expect(formatInvoiceAmount(123456)).toBe('R$ 1.234,56');
    expect(formatInvoiceAmount(5)).toBe('R$ 0,05');
    expect(formatInvoiceAmount(100)).toBe('R$ 1,00');
    expect(formatInvoiceAmount(2147483647)).toBe('R$ 21.474.836,47');
  });

  it('a planilha leva só os dígitos e a vírgula', () => {
    expect(formatInvoiceAmountCsv(123456)).toBe('1234,56');
    expect(formatInvoiceAmountCsv(5)).toBe('0,05');
    expect(formatInvoiceAmountCsv(2147483647)).toBe('21474836,47');
  });
});

describe('formatInvoiceDataLine', () => {
  it('junta só o que existe', () => {
    expect(formatInvoiceDataLine({ supplierName: 'ACME', invoiceNumber: '12', totalAmountCents: 150000 })).toBe(
      'ACME · Nº 12 · R$ 1.500,00',
    );
    expect(formatInvoiceDataLine({ supplierName: null, invoiceNumber: '12', totalAmountCents: null })).toBe('Nº 12');
    expect(formatInvoiceDataLine({ supplierName: 'ACME', invoiceNumber: null, totalAmountCents: 5 })).toBe(
      'ACME · R$ 0,05',
    );
    expect(formatInvoiceDataLine({ supplierName: null, invoiceNumber: null, totalAmountCents: null })).toBeNull();
    expect(formatInvoiceDataLine(null)).toBeNull();
  });
});

describe('invoiceAmountsOf e displayAmountCents (v.61)', () => {
  it('a nota lida antes da v.61 só tem o valor total de então: vale como o total', () => {
    expect(
      invoiceAmountsOf({
        totalAmountCents: 150000,
        grossAmountCents: null,
        netAmountCents: null,
        payableAmountCents: null,
      }),
    ).toEqual({ grossAmountCents: null, netAmountCents: null, payableAmountCents: 150000 });
  });

  it('a nota da v.61 leva os três valores como foram lidos', () => {
    const amounts = { grossAmountCents: 100000, netAmountCents: 95000, payableAmountCents: null };

    expect(invoiceAmountsOf({ totalAmountCents: 95000, ...amounts })).toEqual(amounts);
    expect(displayAmountCents(amounts)).toBe(95000);
  });
});

describe('formatInvoiceAmountsLine (v.61)', () => {
  it('com retenção mostra os valores lidos, na ordem bruto, líquido, total', () => {
    expect(
      formatInvoiceAmountsLine({ grossAmountCents: 100000, netAmountCents: 94000, payableAmountCents: 100000 }),
    ).toBe('Bruto R$ 1.000,00 · Líquido R$ 940,00 · Total R$ 1.000,00');
    expect(
      formatInvoiceAmountsLine({ grossAmountCents: 100000, netAmountCents: 94000, payableAmountCents: null }),
    ).toBe('Bruto R$ 1.000,00 · Líquido R$ 940,00');
  });

  it('um valor só, valores iguais ou nada lido: nulo', () => {
    expect(
      formatInvoiceAmountsLine({ grossAmountCents: null, netAmountCents: null, payableAmountCents: 5000 }),
    ).toBeNull();
    expect(
      formatInvoiceAmountsLine({ grossAmountCents: 5000, netAmountCents: null, payableAmountCents: 5000 }),
    ).toBeNull();
    expect(
      formatInvoiceAmountsLine({ grossAmountCents: null, netAmountCents: null, payableAmountCents: null }),
    ).toBeNull();
    expect(formatInvoiceAmountsLine(null)).toBeNull();
  });
});
