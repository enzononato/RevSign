import { describe, expect, it } from 'vitest';

import { buildUnitCnpjs, detectInvoiceUnit, findCnpjsInText } from './invoice-unit';

const units = buildUnitCnpjs([
  { organisationId: 'org-jz', hrUnitName: 'RV-JZ', name: 'Juazeiro' },
  { organisationId: 'org-bf', hrUnitName: 'RV-BF', name: 'Bonfim' },
  { organisationId: 'org-al', hrUnitName: 'Alagoinhas', name: 'Alagoinhas' },
  { organisationId: 'org-se', hrUnitName: 'RV-SE', name: 'Serrinha' },
]);

const SUPPLIER = '11.222.333/0001-81';

describe('buildUnitCnpjs', () => {
  it('liga cada unidade ao CNPJ da empresa dela, pelo código do RH ou pelo nome', () => {
    expect(units).toEqual([
      { organisationId: 'org-jz', cnpjs: ['04690106000115'] },
      { organisationId: 'org-bf', cnpjs: ['04690106000387'] },
      { organisationId: 'org-al', cnpjs: ['54677520000162'] },
      { organisationId: 'org-se', cnpjs: ['54677520000243'] },
    ]);
  });

  it('deixa de fora a unidade sem empresa', () => {
    expect(buildUnitCnpjs([{ organisationId: 'x', hrUnitName: 'Teste', name: 'Unidade Teste' }])).toEqual([]);
  });
});

describe('findCnpjsInText', () => {
  it('acha com e sem pontuação, sem repetir', () => {
    expect([...findCnpjsInText(['CNPJ 04.690.106/0001-15 e 04690106000115', 'outro 54677520000162'])]).toEqual([
      '04690106000115',
      '54677520000162',
    ]);
  });

  it('não pega 14 números no meio de uma sequência maior (a chave de acesso)', () => {
    expect([...findCnpjsInText(['29241004690106000115550010000012341000012345'])]).toEqual([]);
  });
});

describe('detectInvoiceUnit', () => {
  it('a unidade da tomadora (com pontuação)', () => {
    expect(detectInvoiceUnit({ pages: [`Emitente ${SUPPLIER}`, 'Destinatário 54.677.520/0001-62'], units })).toBe(
      'org-al',
    );
  });

  it('sem pontuação também', () => {
    expect(detectInvoiceUnit({ pages: [`${SUPPLIER} tomador 54677520000243`], units })).toBe('org-se');
  });

  it('Juazeiro e Bonfim têm a mesma raiz: vale o CNPJ completo', () => {
    expect(detectInvoiceUnit({ pages: ['Destinatário 04.690.106/0003-87'], units })).toBe('org-bf');
    expect(detectInvoiceUnit({ pages: ['Destinatário 04.690.106/0001-15'], units })).toBe('org-jz');
  });

  it('nenhuma unidade no texto: nulo', () => {
    expect(detectInvoiceUnit({ pages: [`Emitente ${SUPPLIER}`], units })).toBeNull();
  });

  it('duas unidades no texto: nulo (não dá para saber qual)', () => {
    expect(detectInvoiceUnit({ pages: ['04.690.106/0001-15 e 54.677.520/0001-62'], units })).toBeNull();
  });

  it('o mesmo CNPJ duas vezes conta uma unidade só', () => {
    expect(detectInvoiceUnit({ pages: ['54.677.520/0001-62', '54677520000162'], units })).toBe('org-al');
  });

  it('o CNPJ do emitente não conta (nota emitida pela própria Revalle)', () => {
    expect(
      detectInvoiceUnit({
        pages: ['Emitente 04.690.106/0001-15 Destinatário 54.677.520/0002-43'],
        units,
        issuerCnpjs: ['04690106000115'],
      }),
    ).toBe('org-se');
    expect(
      detectInvoiceUnit({ pages: ['Emitente 04.690.106/0001-15'], units, issuerCnpjs: ['04690106000115', null] }),
    ).toBeNull();
  });

  it('sem texto (escaneado) ou sem unidades: nulo', () => {
    expect(detectInvoiceUnit({ pages: [], units })).toBeNull();
    expect(detectInvoiceUnit({ pages: ['54.677.520/0001-62'], units: [] })).toBeNull();
  });

  it('duas unidades com a mesma empresa (cadastro errado): nulo', () => {
    const twice = [...units, { organisationId: 'org-al-2', cnpjs: ['54677520000162'] }];

    expect(detectInvoiceUnit({ pages: ['54.677.520/0001-62'], units: twice })).toBeNull();
  });
});
