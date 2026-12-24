import { isValidChaveDocumento } from './detect-invoice';
import { CPF_MASK, maskCpf } from './mask-cpf';

/**
 * Fase 8: o que a IA leu da nota fiscal junto com a sugestão de conta. É texto tirado de um documento qualquer, então
 * nada daqui é confiável: tudo passa por `normalizeInvoiceData`, que nunca lança e deixa vazio o que não faz sentido.
 */
export type InvoiceData = {
  supplierName: string | null;
  invoiceNumber: string | null;
  /** O "valor da nota" que a tela, a planilha e a nota repetida usam: o líquido, senão o total, senão o bruto (v.61). */
  totalAmountCents: number | null;
  /** v.61: o valor bruto (dos serviços ou dos produtos), antes das retenções. */
  grossAmountCents: number | null;
  /** v.61: o valor líquido, depois das retenções (ISS retido, IRRF, INSS, PIS/COFINS/CSLL). */
  netAmountCents: number | null;
  /** v.61: o que a IA leu como "valor total da nota" / "a pagar" (a chave `totalAmount` de antes). */
  payableAmountCents: number | null;
  accessKey: string | null;
};

export const EMPTY_INVOICE_DATA: InvoiceData = {
  supplierName: null,
  invoiceNumber: null,
  totalAmountCents: null,
  grossAmountCents: null,
  netAmountCents: null,
  payableAmountCents: null,
  accessKey: null,
};

/** As colunas da linha da NF que espelham os dados lidos pela IA, todas vazias. Vão junto de toda gravação que apaga a sugestão. */
export const NO_INVOICE_DATA_COLUMNS = {
  supplierName: null,
  invoiceNumber: null,
  totalAmountCents: null,
  grossAmountCents: null,
  netAmountCents: null,
  payableAmountCents: null,
};

/** Os valores que a nota mostra, para conferir o boleto (v.61). */
export type InvoiceAmounts = {
  grossAmountCents: number | null;
  netAmountCents: number | null;
  payableAmountCents: number | null;
};

/**
 * A nota pode mostrar mais de um valor: o bruto, o líquido das retenções e o total. O que se paga é o líquido quando a
 * nota tem retenção; sem ele, o total; o bruto só quando é o único lido.
 */
export const displayAmountCents = (amounts: InvoiceAmounts): number | null =>
  amounts.netAmountCents ?? amounts.payableAmountCents ?? amounts.grossAmountCents;

/**
 * Os valores de uma linha gravada. A nota lida antes da v.61 só tem `totalAmountCents` (o "valor total" de então): ele
 * vale como o total.
 */
export const invoiceAmountsOf = (row: InvoiceAmounts & { totalAmountCents: number | null }): InvoiceAmounts => {
  if (row.grossAmountCents === null && row.netAmountCents === null && row.payableAmountCents === null) {
    return { grossAmountCents: null, netAmountCents: null, payableAmountCents: row.totalAmountCents };
  }

  return {
    grossAmountCents: row.grossAmountCents,
    netAmountCents: row.netAmountCents,
    payableAmountCents: row.payableAmountCents,
  };
};

export const INVOICE_SUPPLIER_MAX_LENGTH = 200;
export const INVOICE_NUMBER_MAX_LENGTH = 60;

/** Maior valor que a coluna `totalAmountCents` (INTEGER do Postgres) guarda: R$ 21.474.836,47. */
export const INVOICE_AMOUNT_MAX_CENTS = 2_147_483_647;

// Caracteres de espaço e de quebra de linha viram um espaço; os demais de controle, os de formatação (entre eles os que
// invertem o sentido do texto, U+202E) e o par solto de um caractere de dois códigos saem. Quem lê o fornecedor na tela
// ou na planilha vê o que está escrito, e o JSON da coluna `suggestion` nunca recebe um par solto.
const SPACING = /[\p{White_Space}]+/gu;
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}]/gu;

// O modelo às vezes escreve a palavra no lugar do dado que não achou, em vez de devolver null: não vai para a tela nem para a
// planilha. Só a palavra inteira, sem diferenciar maiúsculas.
const PLACEHOLDER_WORDS = new Set(['null', 'n/a', 'não informado']);

// `transform` roda depois da limpeza e ANTES do corte: um CPF perto do limite não deixa dígitos para trás.
const cleanText = (value: string, maxLength: number, transform: (text: string) => string = (text) => text) => {
  const cleaned = Array.from(
    transform(value.replace(SPACING, ' ').replace(INVISIBLE, '').replace(/ {2,}/g, ' ').trim()),
  )
    .slice(0, maxLength)
    .join('')
    .trim();

  return cleaned && !PLACEHOLDER_WORDS.has(cleaned.toLowerCase()) ? cleaned : null;
};

// O nome empresarial de um MEI é o nome do dono seguido do CPF, só com dígitos ("MARIA SOUZA 12345678909"), e uma NF
// escaneada chega ao modelo sem mascarar. `maskCpf` cobre o CPF pontuado e o que vem depois de "CPF"; os 11 dígitos
// soltos (sem estar dentro de um CNPJ ou de um número maior) também saem.
const BARE_CPF = /(?<![\d.])\d{11}(?!\d)/g;

const maskSupplierCpf = (text: string) => maskCpf(text).replace(BARE_CPF, CPF_MASK);

const readSupplierName = (value: unknown) =>
  typeof value === 'string' ? cleanText(value, INVOICE_SUPPLIER_MAX_LENGTH, maskSupplierCpf) : null;

// O número da nota é número na maioria dos documentos: a IA pode devolver 123 em vez de "123".
const readInvoiceNumber = (value: unknown) => {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }

  return typeof value === 'string' ? cleanText(value, INVOICE_NUMBER_MAX_LENGTH) : null;
};

// Só número: "R$ 1.234,56" como texto fica vazio, porque 1.234 pode ser mil duzentos e trinta e quatro ou um e meio.
const readAmountCents = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }

  const cents = Math.round(value * 100);

  return cents >= 1 && cents <= INVOICE_AMOUNT_MAX_CENTS ? cents : null;
};

const readAccessKey = (value: unknown) => {
  if (typeof value !== 'string') {
    return null;
  }

  const digits = value.replace(/\s/g, '');

  return isValidChaveDocumento(digits) ? digits : null;
};

/**
 * Os campos da resposta da IA (`supplierName`, `invoiceNumber`, `totalAmount`, `grossAmount` e `netAmount` em reais,
 * `accessKey`). `totalAmountCents` sai dos três valores (`displayAmountCents`).
 */
export const normalizeInvoiceData = (raw: unknown): InvoiceData => {
  try {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ...EMPTY_INVOICE_DATA };
    }

    const fields: Record<string, unknown> = { ...raw };
    const amounts: InvoiceAmounts = {
      grossAmountCents: readAmountCents(fields.grossAmount),
      netAmountCents: readAmountCents(fields.netAmount),
      payableAmountCents: readAmountCents(fields.totalAmount),
    };

    return {
      supplierName: readSupplierName(fields.supplierName),
      invoiceNumber: readInvoiceNumber(fields.invoiceNumber),
      totalAmountCents: displayAmountCents(amounts),
      ...amounts,
      accessKey: readAccessKey(fields.accessKey),
    };
  } catch {
    return { ...EMPTY_INVOICE_DATA };
  }
};

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const splitCents = (cents: number) => ({
  reais: String(Math.floor(cents / 100)),
  centavos: String(cents % 100).padStart(2, '0'),
});

/** `R$ 1.234,56`. */
export const formatInvoiceAmount = (cents: number): string => {
  const { reais, centavos } = splitCents(cents);

  return `R$ ${groupThousands(reais)},${centavos}`;
};

/** `1234,56`: a planilha leva só os dígitos e a vírgula, sem símbolo nem ponto de milhar. */
export const formatInvoiceAmountCsv = (cents: number): string => {
  const { reais, centavos } = splitCents(cents);

  return `${reais},${centavos}`;
};

export type InvoiceDataSummary = Pick<InvoiceData, 'supplierName' | 'invoiceNumber' | 'totalAmountCents'>;

/** `Fornecedor · Nº 12345 · R$ 1.234,56`, só com o que existe; `null` quando não há nada. */
export const formatInvoiceDataLine = (data: InvoiceDataSummary | null | undefined): string | null => {
  if (!data) {
    return null;
  }

  const parts = [
    data.supplierName,
    data.invoiceNumber ? `Nº ${data.invoiceNumber}` : null,
    data.totalAmountCents === null ? null : formatInvoiceAmount(data.totalAmountCents),
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(' · ') : null;
};

/**
 * v.61: "Bruto R$ … · Líquido R$ … · Total R$ …", só os valores lidos, para quem confere a nota ver de onde veio o valor
 * mostrado. Nulo quando há um valor só (ou todos iguais): a linha de dados da nota já mostra ele.
 */
export const formatInvoiceAmountsLine = (amounts: InvoiceAmounts | null | undefined): string | null => {
  if (!amounts) {
    return null;
  }

  const parts = [
    { label: 'Bruto', cents: amounts.grossAmountCents },
    { label: 'Líquido', cents: amounts.netAmountCents },
    { label: 'Total', cents: amounts.payableAmountCents },
  ].filter((part): part is { label: string; cents: number } => part.cents !== null);

  if (new Set(parts.map((part) => part.cents)).size < 2) {
    return null;
  }

  return parts.map((part) => `${part.label} ${formatInvoiceAmount(part.cents)}`).join(' · ');
};

/** Os três dados que ficam na linha da NF, ou `null` quando os três estão vazios. */
export const toInvoiceDataSummary = (data: InvoiceDataSummary): InvoiceDataSummary | null =>
  data.supplierName === null && data.invoiceNumber === null && data.totalAmountCents === null
    ? null
    : { supplierName: data.supplierName, invoiceNumber: data.invoiceNumber, totalAmountCents: data.totalAmountCents };
