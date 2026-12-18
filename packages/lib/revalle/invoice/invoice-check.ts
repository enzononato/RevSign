import { z } from 'zod';

import { isValidCpf } from '../cpf';
import { isValidCnpj } from './detect-invoice';

/**
 * v.29: conferência da nota fiscal. Nível 1: cinco conferências automáticas, sem custo, gravadas por nota (chave de
 * acesso, número × chave, situação do CNPJ do emitente na Receita, fornecedor × razão social, Revalle como destinatária).
 * Nível 2: "Conferir na Receita" (o portal oficial numa nova aba) e a marcação de quem conferiu.
 *
 * Tudo aqui é puro (a tela também usa): a consulta do CNPJ e a gravação ficam em `server-only/revalle/invoice/check.ts`.
 */

export type InvoiceCheckCode = 'ACCESS_KEY' | 'NUMBER' | 'ISSUER' | 'SUPPLIER_NAME' | 'RECIPIENT';

/** ✓ / ⚠ / — */
export type InvoiceCheckResult = 'OK' | 'WARN' | 'NONE';

export const INVOICE_CHECK_CODES: InvoiceCheckCode[] = ['ACCESS_KEY', 'NUMBER', 'ISSUER', 'SUPPLIER_NAME', 'RECIPIENT'];

const ZCheckItemSchema = z.discriminatedUnion('code', [
  z.object({
    code: z.literal('ACCESS_KEY'),
    result: z.enum(['OK', 'NONE']),
    model: z.string().nullable(),
  }),
  z.object({
    code: z.literal('NUMBER'),
    result: z.enum(['OK', 'WARN', 'NONE']),
    read: z.string().nullable(),
    key: z.string().nullable(),
  }),
  z.object({
    code: z.literal('ISSUER'),
    result: z.enum(['OK', 'WARN', 'NONE']),
    reason: z.enum(['ACTIVE', 'INACTIVE', 'NOT_FOUND', 'UNAVAILABLE', 'DISABLED', 'NO_KEY', 'PERSON']),
    cnpj: z.string().nullable(),
    legalName: z.string().nullable(),
    situation: z.string().nullable(),
  }),
  z.object({
    code: z.literal('SUPPLIER_NAME'),
    result: z.enum(['OK', 'WARN', 'NONE']),
  }),
  z.object({
    code: z.literal('RECIPIENT'),
    result: z.enum(['OK', 'WARN', 'NONE']),
    reason: z.enum(['FOUND', 'MISSING', 'NOT_CONFIGURED', 'NO_TEXT']),
    cnpj: z.string().nullable(),
  }),
]);

export type InvoiceCheckItem = z.infer<typeof ZCheckItemSchema>;

/** O que ficou gravado em `RevalleInvoiceCheck.items`; o que não for reconhecido fica de fora (nunca lança). */
export const readStoredCheckItems = (value: unknown): InvoiceCheckItem[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const parsed = ZCheckItemSchema.safeParse(item);

    return parsed.success ? [parsed.data] : [];
  });
};

// ---------------------------------------------------------------------------------------------------------------------
// Chave de acesso
// ---------------------------------------------------------------------------------------------------------------------

export const ACCESS_KEY_MODEL_LABELS: Record<string, string> = {
  '55': 'NF-e, modelo 55',
  '57': 'CT-e, modelo 57',
  '65': 'NFC-e, modelo 65',
  '67': 'CT-e OS, modelo 67',
};

const UF_BY_CODE: Record<string, string> = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
};

const isAccessKey = (key: string | null | undefined): key is string => typeof key === 'string' && /^\d{44}$/.test(key);

/** Modelo do documento na chave (posições 21 e 22): 55, 57, 65 ou 67. */
export const accessKeyModel = (key: string): string | null => (isAccessKey(key) ? key.slice(20, 22) : null);

/** Sigla da UF do emitente (posições 1 e 2 da chave). */
export const accessKeyUf = (key: string): string | null =>
  isAccessKey(key) ? (UF_BY_CODE[key.slice(0, 2)] ?? null) : null;

/** CNPJ do emitente (posições 7 a 20). */
export const accessKeyCnpj = (key: string): string | null => (isAccessKey(key) ? key.slice(6, 20) : null);

/** Número da nota na chave (posições 26 a 34), sem zeros à esquerda. */
export const invoiceNumberFromAccessKey = (key: string): string | null => {
  if (!isAccessKey(key)) {
    return null;
  }

  return key.slice(25, 34).replace(/^0+(?=\d)/, '');
};

/**
 * O número lido pela IA só com os dígitos, sem zeros à esquerda ("000.001.234" → "1234"). Sem dígito, `null`. Número
 * com série junto ("1234/1", "1234-1") não é separado: a comparação avisa, e quem confere olha o PDF.
 */
export const normalizeReadInvoiceNumber = (value: string | null | undefined): string | null => {
  const digits = (value ?? '').replace(/\D/g, '');

  if (!digits) {
    return null;
  }

  return digits.replace(/^0+(?=\d)/, '');
};

// ---------------------------------------------------------------------------------------------------------------------
// CNPJ
// ---------------------------------------------------------------------------------------------------------------------

/** "12.345.678/0001-90". Fora de 14 dígitos, devolve o que recebeu. */
export const formatCnpj = (cnpj: string): string =>
  /^\d{14}$/.test(cnpj) ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : cnpj;

/**
 * `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS`: os CNPJs da Revalle, separados por vírgula (ponto e vírgula, espaço e quebra de
 * linha também valem), com ou sem pontuação. Só ficam os CNPJs válidos (dígito verificador), sem repetir.
 */
export const parseCompanyCnpjs = (raw: string | null | undefined): string[] => {
  const cnpjs = (raw ?? '')
    .split(/[,;\s]+/)
    .map((part) => part.replace(/[.\-/]/g, ''))
    .filter((part) => /^\d{14}$/.test(part) && isValidCnpj(part));

  return [...new Set(cnpjs)];
};

/** `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP`: só "disabled" desliga (padrão: ligado). */
export const isCnpjLookupEnabled = (raw: string | null | undefined): boolean =>
  (raw ?? '').trim().toLowerCase() !== 'disabled';

export const CNPJ_IN_TEXT = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g;

/**
 * O primeiro CNPJ da Revalle que aparece no texto da nota (com ou sem pontuação), ou `null`. O CNPJ do emitente (`issuer`)
 * não conta: numa nota que a própria Revalle emitiu (devolução, transferência), ele aparece no texto sem ela ser a
 * destinatária.
 */
export const findCompanyCnpjInText = (
  pages: string[],
  companyCnpjs: readonly string[],
  issuer: string | null = null,
): string | null => {
  const wanted = new Set(companyCnpjs.filter((cnpj) => cnpj !== issuer));

  if (wanted.size === 0) {
    return null;
  }

  for (const page of pages) {
    for (const match of page.matchAll(CNPJ_IN_TEXT)) {
      const digits = match[0].replace(/\D/g, '');

      if (wanted.has(digits)) {
        return digits;
      }
    }
  }

  return null;
};

/**
 * A chave de nota emitida por pessoa física (produtor rural) leva "000" + CPF no lugar do CNPJ. Quando isso também passa
 * pelo dígito do CNPJ, não dá para saber: na dúvida, não consulta (a consulta é só de empresa, nunca de CPF).
 */
export const isPersonIssuer = (cnpj: string): boolean => /^000\d{11}$/.test(cnpj) && isValidCpf(cnpj.slice(3));

/** O que a consulta do CNPJ do emitente respondeu (`PERSON`: não consultado, pode ser um CPF). */
export type CnpjLookup =
  | { status: 'FOUND'; legalName: string | null; tradeName: string | null; situation: string | null }
  | { status: 'NOT_FOUND' }
  | { status: 'UNAVAILABLE' }
  | { status: 'DISABLED' }
  | { status: 'PERSON' };

const ZBrasilApiCnpjSchema = z.object({
  razao_social: z.string().nullish(),
  nome_fantasia: z.string().nullish(),
  descricao_situacao_cadastral: z.string().nullish(),
});

const cleanText = (value: string | null | undefined, max = 200) => {
  const text = (value ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return text ? text.slice(0, max) : null;
};

// A razão social do MEI termina com o CPF do dono ("JOÃO DA SILVA 12345678900"): sai antes de gravar ou mostrar.
const withoutTrailingCpf = (name: string | null) =>
  name ? name.replace(/\s*\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/, '').trim() || null : null;

/** A resposta 200 da BrasilAPI (`/api/cnpj/v1/{cnpj}`): razão social, nome fantasia e situação. Fora do formato, `null`. */
export const parseCnpjLookupResponse = (
  json: unknown,
): { legalName: string | null; tradeName: string | null; situation: string | null } | null => {
  const parsed = ZBrasilApiCnpjSchema.safeParse(json);

  if (!parsed.success) {
    return null;
  }

  return {
    legalName: withoutTrailingCpf(cleanText(parsed.data.razao_social)),
    tradeName: withoutTrailingCpf(cleanText(parsed.data.nome_fantasia)),
    situation: cleanText(parsed.data.descricao_situacao_cadastral, 40)?.toUpperCase() ?? null,
  };
};

// ---------------------------------------------------------------------------------------------------------------------
// Nome do fornecedor × razão social
// ---------------------------------------------------------------------------------------------------------------------

// Sufixos de tipo de empresa e palavras de ligação: não dizem quem é a empresa.
const NAME_NOISE = new Set([
  'ltda',
  'limitada',
  'me',
  'epp',
  'eireli',
  'mei',
  'sa',
  'cia',
  'companhia',
  'slu',
  'ss',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
]);

/** Sem acento, sem caixa, sem pontuação e sem LTDA/ME/EIRELI/S.A. (e palavras de ligação). */
export const companyNameTokens = (name: string | null | undefined): string[] =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length > 1 && !NAME_NOISE.has(token));

// Palavras comuns a muitas empresas: sozinhas não dizem que dois nomes são da mesma ("Comercial Silva" × "Comercial
// Souza"). Só contam quando um dos nomes não tem outra palavra.
const WEAK_NAME_WORDS = new Set([
  'comercial',
  'comercio',
  'servico',
  'servicos',
  'transporte',
  'transportes',
  'transportadora',
  'distribuidora',
  'distribuicao',
  'auto',
  'industria',
  'industrial',
  'brasil',
  'brasileira',
  'nordeste',
  'posto',
  'mercado',
  'supermercado',
  'materiais',
  'construcao',
  'alimentos',
  'representacoes',
  'empreendimentos',
  'solucoes',
  'tecnologia',
  'grupo',
  'atacado',
  'varejo',
  'atacadista',
  'loja',
  'center',
  'centro',
  'importacao',
  'exportacao',
  'holding',
]);

/**
 * O fornecedor lido parece ser a empresa? Depois de tirar acento, caixa e os sufixos, e sem as palavras comuns
 * (`WEAK_NAME_WORDS`), bate quando pelo menos metade das palavras do nome mais curto está no outro (palavra inteira).
 * `null` quando falta um dos dois.
 */
export const companyNamesMatch = (read: string | null | undefined, official: string | null | undefined) => {
  const allA = new Set(companyNameTokens(read));
  const allB = new Set(companyNameTokens(official));

  if (allA.size === 0 || allB.size === 0) {
    return null;
  }

  const strongA = new Set([...allA].filter((token) => !WEAK_NAME_WORDS.has(token)));
  const strongB = new Set([...allB].filter((token) => !WEAK_NAME_WORDS.has(token)));
  const [a, b] = strongA.size > 0 && strongB.size > 0 ? [strongA, strongB] : [allA, allB];
  const shared = [...a].filter((token) => b.has(token)).length;

  return shared > 0 && shared / Math.min(a.size, b.size) >= 0.5;
};

// ---------------------------------------------------------------------------------------------------------------------
// As cinco conferências
// ---------------------------------------------------------------------------------------------------------------------

export type InvoiceCheckInput = {
  /** As chaves guardadas da nota: a primeira é a própria. */
  accessKeys: readonly string[];
  /** O que a IA leu (pode estar vazio). */
  invoiceNumber: string | null;
  supplierName: string | null;
  /** Texto das páginas (vazio na nota escaneada). */
  pages: string[];
  /** A nota não tem texto aproveitável. */
  isSparse: boolean;
  companyCnpjs: readonly string[];
  /** A consulta do CNPJ da chave (`DISABLED` desligada; sem chave, não é usada). */
  issuer: CnpjLookup;
};

const ACTIVE_SITUATION = 'ATIVA';

export const buildInvoiceCheckItems = (input: InvoiceCheckInput): InvoiceCheckItem[] => {
  const key = input.accessKeys.find((candidate) => isAccessKey(candidate)) ?? null;
  const items: InvoiceCheckItem[] = [];

  // 1. Chave de acesso.
  items.push(
    key
      ? { code: 'ACCESS_KEY', result: 'OK', model: accessKeyModel(key) }
      : { code: 'ACCESS_KEY', result: 'NONE', model: null },
  );

  // 2. Número lido × número da chave.
  const read = normalizeReadInvoiceNumber(input.invoiceNumber);
  const keyNumber = key ? invoiceNumberFromAccessKey(key) : null;

  items.push({
    code: 'NUMBER',
    result: !read || !keyNumber ? 'NONE' : read === keyNumber ? 'OK' : 'WARN',
    read: input.invoiceNumber ? (cleanText(input.invoiceNumber, 60) ?? null) : null,
    key: keyNumber,
  });

  // 3. CNPJ do emitente na Receita.
  const cnpj = key ? accessKeyCnpj(key) : null;
  const issuer = input.issuer;

  if (!cnpj) {
    items.push({ code: 'ISSUER', result: 'NONE', reason: 'NO_KEY', cnpj: null, legalName: null, situation: null });
  } else if (issuer.status === 'PERSON') {
    items.push({ code: 'ISSUER', result: 'NONE', reason: 'PERSON', cnpj: null, legalName: null, situation: null });
  } else if (issuer.status === 'FOUND') {
    const isActive = issuer.situation === ACTIVE_SITUATION;

    items.push({
      code: 'ISSUER',
      result: isActive ? 'OK' : 'WARN',
      reason: isActive ? 'ACTIVE' : 'INACTIVE',
      cnpj,
      legalName: issuer.legalName,
      situation: issuer.situation,
    });
  } else {
    items.push({
      code: 'ISSUER',
      result: issuer.status === 'NOT_FOUND' ? 'WARN' : 'NONE',
      reason: issuer.status,
      cnpj,
      legalName: null,
      situation: null,
    });
  }

  // 4. Fornecedor lido × razão social (ou nome fantasia).
  const matches =
    cnpj && issuer.status === 'FOUND'
      ? [
          companyNamesMatch(input.supplierName, issuer.legalName),
          companyNamesMatch(input.supplierName, issuer.tradeName),
        ]
      : [];
  const compared = matches.filter((match): match is boolean => match !== null);

  items.push({
    code: 'SUPPLIER_NAME',
    result: compared.length === 0 ? 'NONE' : compared.includes(true) ? 'OK' : 'WARN',
  });

  // 5. Revalle como destinatária / tomadora.
  if (input.companyCnpjs.length === 0) {
    items.push({ code: 'RECIPIENT', result: 'NONE', reason: 'NOT_CONFIGURED', cnpj: null });
  } else if (input.isSparse) {
    items.push({ code: 'RECIPIENT', result: 'NONE', reason: 'NO_TEXT', cnpj: null });
  } else {
    const found = findCompanyCnpjInText(input.pages, input.companyCnpjs, cnpj);

    items.push(
      found
        ? { code: 'RECIPIENT', result: 'OK', reason: 'FOUND', cnpj: found }
        : { code: 'RECIPIENT', result: 'WARN', reason: 'MISSING', cnpj: null },
    );
  }

  return items;
};

/**
 * Atenção quando alguma conferência deu ⚠; incompleta quando nenhuma deu ⚠ mas alguma não pôde ser feita (—: sem chave,
 * sem número ou fornecedor lido, consulta sem resposta ou desligada, lista de CNPJs vazia, nota sem texto); ok só com as
 * cinco ✓.
 */
export const invoiceCheckStatus = (items: readonly InvoiceCheckItem[]): 'OK' | 'ATTENTION' | 'INCOMPLETE' => {
  if (items.some((item) => item.result === 'WARN')) {
    return 'ATTENTION';
  }

  return items.length === 0 || items.some((item) => item.result === 'NONE') ? 'INCOMPLETE' : 'OK';
};

/** A frase de cada conferência (pt-BR, como os avisos do boleto). */
export const invoiceCheckMessage = (item: InvoiceCheckItem): string => {
  switch (item.code) {
    case 'ACCESS_KEY': {
      const label = item.model ? ACCESS_KEY_MODEL_LABELS[item.model] : null;

      return item.result === 'OK'
        ? `Chave de acesso válida (${label ?? `modelo ${item.model ?? '?'}`})`
        : 'Nota sem chave de acesso no PDF (NFS-e municipal ou imagem): confira na prefeitura';
    }
    case 'NUMBER':
      if (item.result === 'OK') {
        return 'Número confere com a chave';
      }

      if (item.result === 'WARN') {
        return `O número lido (${item.read ?? ''}) não é o da chave (${item.key ?? ''})`;
      }

      return item.key ? 'Sem número lido para comparar com a chave' : 'Sem chave de acesso para comparar o número';
    case 'ISSUER':
      switch (item.reason) {
        case 'ACTIVE':
          return `Fornecedor ativo na Receita: ${item.legalName ?? formatCnpj(item.cnpj ?? '')}`;
        case 'INACTIVE':
          return `CNPJ ${(item.situation ?? 'irregular').toLowerCase()} na Receita`;
        case 'NOT_FOUND':
          return `CNPJ ${formatCnpj(item.cnpj ?? '')} não encontrado na consulta pública da Receita`;
        case 'DISABLED':
          return 'Consulta do CNPJ na Receita desligada';
        case 'NO_KEY':
          return 'Sem chave de acesso: o CNPJ do emitente não foi consultado';
        case 'PERSON':
          return 'Emitente pessoa física: sem consulta na Receita';
        default:
          return 'Não foi possível consultar agora';
      }
    case 'SUPPLIER_NAME':
      if (item.result === 'OK') {
        return 'O fornecedor lido confere com o dono do CNPJ da chave';
      }

      return item.result === 'WARN'
        ? 'O fornecedor lido não parece ser o dono do CNPJ da chave'
        : 'Sem fornecedor lido ou sem resposta da Receita para comparar';
    case 'RECIPIENT':
      switch (item.reason) {
        case 'FOUND':
          return `Destinatária: Revalle (${formatCnpj(item.cnpj ?? '')})`;
        case 'MISSING':
          return 'Nenhum CNPJ da Revalle aparece na nota';
        case 'NO_TEXT':
          return 'Nota sem texto: confira o destinatário no PDF';
        default:
          return 'Configure os CNPJs da Revalle';
      }
  }
};

/** v.31: a nota tem uma chave de acesso válida (a primeira conferência deu ✓). */
export const hasCheckedAccessKey = (items: readonly InvoiceCheckItem[]): boolean =>
  items.some((item) => item.code === 'ACCESS_KEY' && item.result === 'OK');

/**
 * v.31: as conferências que a página mostra. Sem chave, número, CNPJ e fornecedor não se aplicam (a página diz uma vez
 * "Sem chave de acesso"); ficam só o ⚠ e o aviso da nota sem texto, que não depende da chave. Com chave, o fornecedor sem comparação sai quando a linha do CNPJ já
 * explica por quê (consulta desligada, sem resposta, pessoa física). O que sobra com "—" diz algo útil.
 */
export const visibleInvoiceCheckItems = (items: readonly InvoiceCheckItem[]): InvoiceCheckItem[] => {
  if (!hasCheckedAccessKey(items)) {
    return items.filter((item) => item.result === 'WARN' || (item.code === 'RECIPIENT' && item.reason === 'NO_TEXT'));
  }

  const issuer = items.find((item) => item.code === 'ISSUER');
  const isIssuerFound = issuer?.code === 'ISSUER' && (issuer.reason === 'ACTIVE' || issuer.reason === 'INACTIVE');

  return items.filter((item) => !(item.code === 'SUPPLIER_NAME' && item.result === 'NONE' && !isIssuerFound));
};

// ---------------------------------------------------------------------------------------------------------------------
// Nível 2: "Conferir na Receita"
// ---------------------------------------------------------------------------------------------------------------------

/** Os portais oficiais de consulta, num lugar só (fácil de trocar). */
export const RECEITA_PORTAL_LINKS = {
  NFE: 'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g=',
  CTE: 'https://www.cte.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=mCK/KoCqru0=',
  NFSE: 'https://www.nfse.gov.br/consultapublica',
} as const;

export type ReceitaPortal =
  | { kind: 'NFE' | 'CTE'; url: string; accessKey: string }
  | { kind: 'NFCE'; url: null; accessKey: string; uf: string | null }
  | { kind: 'NFSE'; url: string; accessKey: null };

/** Onde conferir a nota: pelo modelo da chave; sem chave, a NFS-e (Portal Nacional, ou a prefeitura). */
export const receitaPortalFor = (accessKeys: readonly string[]): ReceitaPortal => {
  const key = accessKeys.find((candidate) => isAccessKey(candidate));
  const model = key ? accessKeyModel(key) : null;

  if (key && model === '55') {
    return { kind: 'NFE', url: RECEITA_PORTAL_LINKS.NFE, accessKey: key };
  }

  if (key && (model === '57' || model === '67')) {
    return { kind: 'CTE', url: RECEITA_PORTAL_LINKS.CTE, accessKey: key };
  }

  if (key && model === '65') {
    return { kind: 'NFCE', url: null, accessKey: key, uf: accessKeyUf(key) };
  }

  return { kind: 'NFSE', url: RECEITA_PORTAL_LINKS.NFSE, accessKey: null };
};

/** A chave em grupos de 4 dígitos, como no DANFE. */
export const formatAccessKey = (key: string) => key.match(/.{1,4}/g)?.join(' ') ?? key;

export const RECEITA_PROBLEM_REASONS = ['CANCELLED', 'NOT_FOUND', 'DATA_MISMATCH', 'OTHER'] as const;

export type ReceitaProblemReason = (typeof RECEITA_PROBLEM_REASONS)[number];

export const RECEITA_PROBLEM_REASON_LABELS: Record<ReceitaProblemReason, string> = {
  CANCELLED: 'cancelada',
  NOT_FOUND: 'não encontrada',
  DATA_MISMATCH: 'dados diferentes',
  OTHER: 'outro',
};

/** Detalhe do "outro" (e opcional nos demais). */
export const RECEITA_NOTE_MAX = 200;

/** "cancelada", ou "outro: carimbo ilegível" com o detalhe. */
export const receitaProblemLabel = (reason: ReceitaProblemReason | null, note: string | null): string => {
  const label = reason ? RECEITA_PROBLEM_REASON_LABELS[reason] : 'problema';
  const detail = note?.trim();

  return detail ? `${label}: ${detail}` : label;
};

// ---------------------------------------------------------------------------------------------------------------------
// A marca curta da lista e da planilha
// ---------------------------------------------------------------------------------------------------------------------

export type InvoiceCheckMark = 'OK' | 'INCOMPLETE' | 'ATTENTION' | 'RECEITA_VALID' | 'RECEITA_PROBLEM';

export const INVOICE_CHECK_MARKS = ['OK', 'INCOMPLETE', 'ATTENTION', 'RECEITA_VALID', 'RECEITA_PROBLEM'] as const;

export const INVOICE_CHECK_MARK_LABELS: Record<InvoiceCheckMark, string> = {
  OK: 'Conferência: ok',
  INCOMPLETE: 'Conferência: incompleta',
  ATTENTION: 'Conferência: atenção',
  RECEITA_VALID: 'Conferida na Receita',
  RECEITA_PROBLEM: 'Conferida: problema',
};

/**
 * A marca da nota: a marcação de quem conferiu na Receita vence a conferência automática ("Conferida: problema" é o alerta
 * vermelho). Sem conferência pronta, nenhuma.
 */
export const invoiceCheckMark = ({
  status,
  receitaResult,
}: {
  status: 'PENDING' | 'OK' | 'ATTENTION' | 'INCOMPLETE' | null;
  receitaResult: 'VALID' | 'PROBLEM' | null;
}): InvoiceCheckMark | null => {
  if (receitaResult === 'PROBLEM') {
    return 'RECEITA_PROBLEM';
  }

  if (receitaResult === 'VALID') {
    return 'RECEITA_VALID';
  }

  if (status === 'ATTENTION' || status === 'INCOMPLETE') {
    return status;
  }

  return status === 'OK' ? 'OK' : null;
};

/** O filtro "Com atenção na conferência" (na URL: `conferencia=atencao`). */
export const INVOICE_CHECK_FILTERS = ['atencao'] as const;

export type InvoiceCheckFilter = (typeof INVOICE_CHECK_FILTERS)[number];
