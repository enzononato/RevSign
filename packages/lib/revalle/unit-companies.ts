// REVALLE (v.42): os dados da empresa de cada revenda para o contrato em Word ({{EMPRESA}}, {{CNPJ EMPRESA}},
// {{ENDEREÇO EMPRESA}} e {{CIDADE EMPRESA}}), copiados dos termos aditivos do DP. Não há cadastro: mudança de endereço é
// uma nova versão do RevSign. A revenda de cada pessoa é a `unidade` dela na base do RH (achada pelo CPF).
//
// ("LTD" em Paulo Afonso e Ribeira do Pombal está assim nos termos do DP; o termo de Senhor do Bonfim escreve
// "INTEGRACAO" sem cedilha, e a tabela usa a grafia do de Juazeiro.)

export type UnitCompany = {
  /** Palavra-chave da cidade procurada na unidade do RH (maiúsculas, sem acento). */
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
    keyword: 'JUAZEIRO',
    name: 'REVENDA VALLE DA INTEGRAÇÃO LTDA',
    cnpj: '04.690.106/0001-15',
    address: '01, 0, DISTRITO INDUSTRIAL, JUAZEIRO/BA, CEP: 48909-733',
    city: 'JUAZEIRO/BA',
  },
  {
    keyword: 'BONFIM',
    name: 'REVENDA VALLE DA INTEGRAÇÃO LTDA',
    cnpj: '04.690.106/0003-87',
    address: 'LOMANTO JUNIOR, 230, BR 407, SENHOR DO BONFIM/BA, CEP: 48970-000',
    city: 'SENHOR DO BONFIM/BA',
  },
  {
    keyword: 'ALAGOINHAS',
    name: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
    cnpj: '54.677.520/0001-62',
    address: 'GOVERNADOR MARIO COVAS, 21, DISTRITO INDUSTRIAL, ALAGOINHAS/BA, CEP: 48008-280',
    city: 'ALAGOINHAS/BA',
  },
  {
    keyword: 'SERRINHA',
    name: 'REVENDA REVALLE AGRESTE DA BAHIA LTDA',
    cnpj: '54.677.520/0002-43',
    address: 'LOMANTO JUNIOR VARGENS, 0, VAQUEJADA, SERRINHA/BA, CEP: 48700-000',
    city: 'SERRINHA/BA',
  },
  {
    keyword: 'POMBAL',
    name: 'REVENDA REVALLE DO NORDESTE DA BAHIA LTD',
    cnpj: '28.098.474/0001-37',
    address: 'EDVAL CALAZANS DE MACEDO, 363, ZONA NORTE, RIBEIRA DO POMBAL/BA, CEP: 48400-000',
    city: 'RIBEIRA DO POMBAL/BA',
  },
  {
    keyword: 'PAULO AFONSO',
    name: 'REVENDA REVALLE DO NORDESTE DA BAHIA LTD',
    cnpj: '28.098.474/0002-18',
    address: '423, 0, TANCREDO NEVES II, PAULO AFONSO/BA, CEP: 48609-275',
    city: 'PAULO AFONSO/BA',
  },
  {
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

const foldUnidade = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A empresa da unidade do RH: a única linha cuja palavra-chave está na unidade (sem acento nem maiúscula). Nenhuma ou
 * mais de uma: null.
 */
export const findUnitCompany = (hrUnidade: string | null | undefined): UnitCompany | null => {
  const folded = foldUnidade(hrUnidade ?? '');

  if (!folded) {
    return null;
  }

  const matches = UNIT_COMPANIES.filter((company) => folded.includes(company.keyword));

  return matches.length === 1 ? matches[0] : null;
};

/** Os valores dos quatro campos para o Word. */
export const unitCompanyWordValues = (company: UnitCompany): Record<string, string> => ({
  [UNIT_COMPANY_NAME_KEY]: company.name,
  [UNIT_COMPANY_CNPJ_KEY]: company.cnpj,
  [UNIT_COMPANY_ADDRESS_KEY]: company.address,
  [UNIT_COMPANY_CITY_KEY]: company.city,
});
