// REVALLE (v.42): os dados da empresa de cada revenda para o contrato em Word ({{EMPRESA}}, {{CNPJ EMPRESA}},
// {{ENDEREÇO EMPRESA}} e {{CIDADE EMPRESA}}), copiados dos termos aditivos do DP. Não há cadastro: mudança de endereço é
// uma nova versão do RevSign. A revenda de cada pessoa sai da `unidade` dela na base do RH (achada pelo CPF), que na
// base real é um código ("RV-JZ"): veja `findUnitCompany`.
//
// (v.43: Paulo Afonso e Ribeira do Pombal usam a razão social da Receita, "...DA BAHIA LTDA"; os termos do DP traziam
// "LTD", cortado em 40 letras pelo sistema de onde saíram. v.44: o número "0" dos termos do DP (Juazeiro, Serrinha e
// Paulo Afonso) vira "S/N", sem número, como na Receita; o resto dos endereços fica como nos termos. O termo de Senhor
// do Bonfim escreve "INTEGRACAO" sem cedilha, e a tabela usa a grafia do de Juazeiro.)

export type UnitCompany = {
  /** O fim do código da unidade no RH ("RV-JZ"), o mesmo dos nomes dos termos do DP. */
  code: string;
  /** Palavra-chave da cidade (maiúsculas, sem acento), no fim do nome da unidade. */
  keyword: string;
  /** Razão social. */
  name: string;
  cnpj: string;
  /** Endereço da sede, com cidade e CEP, como está nos termos. */
  address: string;
  /** Cidade/UF (o local da data). */
  city: string;
};

export const UNIT_COMPANIES: readonly UnitCompany[] = [
  {
    code: 'JZ',
    keyword: 'JUAZEIRO',
    name: 'REVENDA VALLE DA INTEGRAÇÃO LTDA',
    cnpj: '04.690.106/0001-15',
    address: '01, S/N, DISTRITO INDUSTRIAL, JUAZEIRO/BA, CEP: 48909-733',
    city: 'JUAZEIRO/BA',
  },
  {
    code: 'BF',
    keyword: 'BONFIM',
    name: 'REVENDA VALLE DA INTEGRAÇÃO LTDA',
    cnpj: '04.690.106/0003-87',
    address: 'LOMANTO JUNIOR, 230, BR 407, SENHOR DO BONFIM/BA, CEP: 48970-000',
    city: 'SENHOR DO BONFIM/BA',
  },
  {
    code: 'AL',
    keyword: 'ALAGOINHAS',
    name: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
    cnpj: '54.677.520/0001-62',
    address: 'GOVERNADOR MARIO COVAS, 21, DISTRITO INDUSTRIAL, ALAGOINHAS/BA, CEP: 48008-280',
    city: 'ALAGOINHAS/BA',
  },
  {
    code: 'SE',
    keyword: 'SERRINHA',
    name: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
    cnpj: '54.677.520/0002-43',
    address: 'LOMANTO JUNIOR VARGENS, S/N, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
    city: 'SERRINHA/BA',
  },
  {
    code: 'RP',
    keyword: 'POMBAL',
    name: 'REVENDA REVALLE DO NORDESTE DA BAHIA LTDA',
    cnpj: '28.098.474/0001-37',
    address: 'EDVAL CALAZANS DE MACEDO, 363, ZONA NORTE, RIBEIRA DO POMBAL/BA, CEP: 48400-000',
    city: 'RIBEIRA DO POMBAL/BA',
  },
  {
    code: 'PA',
    keyword: 'PAULO AFONSO',
    name: 'REVENDA REVALLE DO NORDESTE DA BAHIA LTDA',
    cnpj: '28.098.474/0002-18',
    address: '423, S/N, TANCREDO NEVES II, PAULO AFONSO/BA, CEP: 48609-275',
    city: 'PAULO AFONSO/BA',
  },
  {
    code: 'PE',
    keyword: 'PETROLINA',
    name: 'BEIRA RIO REVENDA DE BEBIDAS LTDA',
    cnpj: '07.717.961/0001-60',
    address: 'AV MARIO RODRIGUES COELHO, 99, COHAB MASSANGANO, PETROLINA/PE, CEP: 56310-780',
    city: 'PETROLINA/PE',
  },
];

/** Os campos do Word que vêm da revenda do colaborador (nomes comparáveis, como `foldPlaceholderKey`). */
export const UNIT_COMPANY_NAME_KEY = 'EMPRESA';
export const UNIT_COMPANY_CNPJ_KEY = 'CNPJEMPRESA';
export const UNIT_COMPANY_ADDRESS_KEY = 'ENDERECOEMPRESA';
export const UNIT_COMPANY_CITY_KEY = 'CIDADEEMPRESA';

export const UNIT_COMPANY_WORD_KEYS = [
  UNIT_COMPANY_NAME_KEY,
  UNIT_COMPANY_CNPJ_KEY,
  UNIT_COMPANY_ADDRESS_KEY,
  UNIT_COMPANY_CITY_KEY,
] as const;

export const isUnitCompanyWordKey = (key: string) => (UNIT_COMPANY_WORD_KEYS as readonly string[]).includes(key);

/** Sem acento, maiúsculas, e o que não é letra ou número vira um espaço ("RV-JZ" → "RV JZ"). */
const foldWords = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

/**
 * Pelo nome (da unidade do RevSign ou da unidade do RH): a palavra-chave da cidade como palavra inteira no fim, como a
 * ligação da unidade ao RH (`matchesHrUnit`): "Senhor do Bonfim" e "Revalle Juazeiro" valem; "Juazeiro do Norte" não.
 */
export const findUnitCompanyByName = (name: string | null | undefined): UnitCompany | null => {
  const folded = foldWords(name ?? '');

  if (!folded) {
    return null;
  }

  const matches = UNIT_COMPANIES.filter(
    (company) => folded === company.keyword || folded.endsWith(` ${company.keyword}`),
  );

  return matches.length === 1 ? matches[0] : null;
};

/** Pelo código da unidade no RH: termina com "RV-XX" (também "RV XX" ou "RVXX"), XX de uma das 7 revendas. */
export const findUnitCompanyByCode = (hrUnidade: string | null | undefined): UnitCompany | null => {
  const code = foldWords(hrUnidade ?? '').match(/(?:^| )RV ?([A-Z]{2})$/)?.[1];

  return (code && UNIT_COMPANIES.find((company) => company.code === code)) || null;
};

/**
 * A empresa da revenda de uma pessoa, nesta ordem:
 * 1. a unidade do RevSign ligada à unidade do RH ("Unidade no RH", v.28): pelo nome dela (`linkedUnitName`);
 * 2. o código da unidade no RH ("RV-JZ");
 * 3. a palavra-chave da cidade na unidade do RH ("Revalle Juazeiro").
 * Nenhuma: null (a prévia mostra "Revenda do RH sem dados da empresa").
 */
export const findUnitCompany = (
  hrUnidade: string | null | undefined,
  linkedUnitName?: string | null,
): UnitCompany | null =>
  findUnitCompanyByName(linkedUnitName) ?? findUnitCompanyByCode(hrUnidade) ?? findUnitCompanyByName(hrUnidade);

/** Os valores dos quatro campos para o Word. */
export const unitCompanyWordValues = (company: UnitCompany): Record<string, string> => ({
  [UNIT_COMPANY_NAME_KEY]: company.name,
  [UNIT_COMPANY_CNPJ_KEY]: company.cnpj,
  [UNIT_COMPANY_ADDRESS_KEY]: company.address,
  [UNIT_COMPANY_CITY_KEY]: company.city,
});
