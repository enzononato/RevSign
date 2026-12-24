import type { BoletoData } from './boleto';
import { displayAmountCents, formatInvoiceAmount, type InvoiceAmounts, invoiceAmountsOf } from './invoice-data';

/**
 * Fase 9: conferência do boleto com as notas do mesmo envio. Divergência é só aviso (como a nota duplicada): nunca trava
 * o envio nem a aprovação.
 */
export type BoletoWarning =
  | { code: 'AMOUNT_MISMATCH'; amountCents: number }
  /** v.62: o boleto bateu com o bruto (ou o total) de nota com retenção: o líquido é menor que o cobrado. */
  | { code: 'GROSS_WITH_WITHHOLDING'; netAmountCents: number }
  | { code: 'BENEFICIARY_MISMATCH' }
  | { code: 'OVERDUE'; dueDate: string };

export type BoletoCheckInvoice = {
  totalAmountCents: number | null;
  /** v.61: os valores que a nota mostra. Sem eles (a nota lida antes), `totalAmountCents` vale como o total. */
  grossAmountCents?: number | null;
  netAmountCents?: number | null;
  payableAmountCents?: number | null;
  issuerCnpj: string | null;
  supplierName: string | null;
};

/** CNPJ do emitente gravado na chave de acesso (posições 7 a 20). `null` se não é uma chave de 44 dígitos. */
export const issuerCnpjFromAccessKey = (key: string): string | null => (/^\d{44}$/.test(key) ? key.slice(6, 20) : null);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Com qual valor da nota o boleto bateu (v.61). `DISPLAY` = a soma de notas que mostram valores de tipos diferentes. */
export type BoletoAmountKind = 'NET' | 'PAYABLE' | 'GROSS' | 'DISPLAY';

/** `NOTE` = uma nota; `SUM` = a soma das notas; `INSTALLMENTS` = este boleto mais os outros do envio (parcelas). */
export type BoletoAmountMatch = { kind: BoletoAmountKind; via: 'NOTE' | 'SUM' | 'INSTALLMENTS' };

const AMOUNT_KEYS: Array<[BoletoAmountKind, keyof InvoiceAmounts]> = [
  ['NET', 'netAmountCents'],
  ['PAYABLE', 'payableAmountCents'],
  ['GROSS', 'grossAmountCents'],
];

const matchAgainst = (
  kind: BoletoAmountKind,
  values: number[],
  amountCents: number,
  otherBoletoAmounts: number[],
): BoletoAmountMatch | null => {
  if (values.length === 0) {
    return null;
  }

  const total = sum(values);

  if (values.includes(amountCents)) {
    return { kind, via: 'NOTE' };
  }

  if (values.length > 1 && total === amountCents) {
    return { kind, via: 'SUM' };
  }

  const installments = amountCents + sum(otherBoletoAmounts);

  if (
    otherBoletoAmounts.length > 0 &&
    (values.includes(installments) || (values.length > 1 && total === installments))
  ) {
    return { kind, via: 'INSTALLMENTS' };
  }

  return null;
};

const nonNull = (values: Array<number | null>) => values.filter((value): value is number => value !== null);

/**
 * v.61: a nota pode mostrar o bruto, o líquido das retenções (ISS retido, IRRF, INSS, PIS/COFINS/CSLL) e o total. O
 * boleto cobra o líquido quando há retenção, então ele é conferido primeiro, depois o total e o bruto. Para cada um: uma
 * nota, a soma das notas, ou a soma dos boletos do envio (parcelas) contra uma nota ou a soma. Por fim, a soma dos
 * "valores da nota" quando as notas mostram valores de tipos diferentes. Nulo = não bateu com nada.
 */
export const matchBoletoAmount = (
  amountCents: number,
  otherBoletoAmounts: number[],
  invoices: InvoiceAmounts[],
): BoletoAmountMatch | null => {
  for (const [kind, key] of AMOUNT_KEYS) {
    const match = matchAgainst(kind, nonNull(invoices.map((invoice) => invoice[key])), amountCents, otherBoletoAmounts);

    if (match) {
      return match;
    }
  }

  const displayed = nonNull(invoices.map(displayAmountCents));

  if (displayed.length < 2) {
    return null;
  }

  const total = matchAgainst('DISPLAY', [sum(displayed)], amountCents, otherBoletoAmounts);

  return total && { kind: 'DISPLAY', via: total.via === 'NOTE' ? 'SUM' : total.via };
};

const checkAmounts = (invoice: BoletoCheckInvoice): InvoiceAmounts =>
  invoiceAmountsOf({
    totalAmountCents: invoice.totalAmountCents,
    grossAmountCents: invoice.grossAmountCents ?? null,
    netAmountCents: invoice.netAmountCents ?? null,
    payableAmountCents: invoice.payableAmountCents ?? null,
  });

/** O resultado da conferência do valor: nulo quando falta valor no boleto ou em todas as notas. */
export const boletoAmountMatchFor = ({
  boleto,
  otherBoletoAmounts,
  invoices,
}: {
  boleto: BoletoData;
  otherBoletoAmounts: number[];
  invoices: BoletoCheckInvoice[];
}): { checked: boolean; match: BoletoAmountMatch | null } => {
  const amounts = invoices.map(checkAmounts);
  const hasInvoiceAmount = amounts.some((amount) => displayAmountCents(amount) !== null);

  if (boleto.amountCents === null || !hasInvoiceAmount) {
    return { checked: false, match: null };
  }

  return { checked: true, match: matchBoletoAmount(boleto.amountCents, otherBoletoAmounts, amounts) };
};

/**
 * v.62: o boleto bateu com o BRUTO ou com o TOTAL (não com o líquido) e a nota tem o líquido menor que esse valor: as
 * retenções (ISS, IRRF, INSS, PIS/COFINS/CSLL) não foram descontadas e o boleto cobra a mais. Devolve o líquido das notas
 * que entraram na conta (a soma, quando o boleto paga mais de uma), ou nulo quando não há o que avisar.
 */
export const withheldNetCharged = ({
  match,
  amountCents,
  otherBoletoAmounts,
  invoices,
}: {
  match: BoletoAmountMatch | null;
  amountCents: number;
  otherBoletoAmounts: number[];
  invoices: InvoiceAmounts[];
}): number | null => {
  if (!match || (match.kind !== 'GROSS' && match.kind !== 'PAYABLE')) {
    return null;
  }

  const key: keyof InvoiceAmounts = match.kind === 'GROSS' ? 'grossAmountCents' : 'payableAmountCents';
  const charged = match.via === 'INSTALLMENTS' ? amountCents + sum(otherBoletoAmounts) : amountCents;
  const withValue = invoices.filter((invoice) => invoice[key] !== null);
  const single = withValue.filter((invoice) => invoice[key] === charged);
  // Uma nota quando o valor cobrado é o dela; senão (a soma das notas), todas as que têm esse valor.
  const counted = single.length > 0 ? single.slice(0, 1) : withValue;
  const withheld = counted.some(
    (invoice) => invoice.netAmountCents !== null && invoice.netAmountCents < (invoice[key] ?? 0),
  );

  return withheld ? sum(counted.map((invoice) => invoice.netAmountCents ?? invoice[key] ?? 0)) : null;
};

const AMOUNT_KIND_WORDS: Record<BoletoAmountKind, { one: string; many: string }> = {
  NET: { one: 'valor líquido', many: 'valores líquidos' },
  PAYABLE: { one: 'valor total', many: 'valores totais' },
  GROSS: { one: 'valor bruto', many: 'valores brutos' },
  DISPLAY: { one: 'valor', many: 'valores' },
};

/** "O valor do boleto bate com o valor líquido da nota.", para a tela mostrar com qual valor da nota conferiu. */
export const boletoAmountMatchMessage = (match: BoletoAmountMatch): string => {
  const words = AMOUNT_KIND_WORDS[match.kind];

  switch (match.via) {
    case 'NOTE':
      return `O valor do boleto bate com o ${words.one} da nota.`;
    case 'SUM':
      return `O valor do boleto bate com a soma dos ${words.many} das notas.`;
    case 'INSTALLMENTS':
      return `Os boletos do envio, somados, batem com o ${words.one} da nota.`;
  }
};

const normalizeName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const CNPJ_ROOT_LENGTH = 8;

/**
 * Compara o beneficiário com o emitente de uma nota: pela raiz do CNPJ (a filial é a mesma empresa) quando os dois têm
 * CNPJ; senão pelo nome normalizado (um contém o outro). `null` quando falta dado para comparar.
 */
const sameIssuer = (boleto: BoletoData, invoice: BoletoCheckInvoice): boolean | null => {
  if (boleto.beneficiaryCnpj && invoice.issuerCnpj) {
    return boleto.beneficiaryCnpj.slice(0, CNPJ_ROOT_LENGTH) === invoice.issuerCnpj.slice(0, CNPJ_ROOT_LENGTH);
  }

  const beneficiary = boleto.beneficiaryName ? normalizeName(boleto.beneficiaryName) : '';
  const supplier = invoice.supplierName ? normalizeName(invoice.supplierName) : '';

  if (!beneficiary || !supplier) {
    return null;
  }

  return beneficiary.includes(supplier) || supplier.includes(beneficiary);
};

/**
 * Os avisos de um boleto contra as notas do envio (valor, beneficiário e vencimento, nesta ordem). O beneficiário bate se
 * bater com o emitente de alguma nota; só avisa quando houve com quem comparar. Vencido = vencimento antes de `today`
 * (AAAA-MM-DD, em Brasília).
 */
export const checkBoleto = ({
  boleto,
  otherBoletoAmounts,
  invoices,
  today,
}: {
  boleto: BoletoData;
  otherBoletoAmounts: number[];
  invoices: BoletoCheckInvoice[];
  today: string;
}): BoletoWarning[] => {
  const warnings: BoletoWarning[] = [];
  const amount = boletoAmountMatchFor({ boleto, otherBoletoAmounts, invoices });

  if (amount.checked && amount.match === null && boleto.amountCents !== null) {
    warnings.push({ code: 'AMOUNT_MISMATCH', amountCents: boleto.amountCents });
  }

  // v.62: bater com o bruto de uma nota com retenção não é "tudo certo": o boleto cobra o que deveria ter sido retido.
  const netAmountCents =
    amount.checked && boleto.amountCents !== null
      ? withheldNetCharged({
          match: amount.match,
          amountCents: boleto.amountCents,
          otherBoletoAmounts,
          invoices: invoices.map(checkAmounts),
        })
      : null;

  if (netAmountCents !== null) {
    warnings.push({ code: 'GROSS_WITH_WITHHOLDING', netAmountCents });
  }

  const comparisons = invoices
    .map((invoice) => sameIssuer(boleto, invoice))
    .filter((result): result is boolean => result !== null);

  if (comparisons.length > 0 && !comparisons.includes(true)) {
    warnings.push({ code: 'BENEFICIARY_MISMATCH' });
  }

  if (boleto.dueDate !== null && boleto.dueDate < today) {
    warnings.push({ code: 'OVERDUE', dueDate: boleto.dueDate });
  }

  return warnings;
};

const formatDay = (isoDay: string) => isoDay.split('-').reverse().join('/');

export const boletoWarningMessage = (warning: BoletoWarning): string => {
  switch (warning.code) {
    case 'AMOUNT_MISMATCH':
      return `O valor do boleto (${formatInvoiceAmount(warning.amountCents)}) não bate com nenhuma nota do envio.`;
    case 'GROSS_WITH_WITHHOLDING':
      return `O boleto cobra o valor bruto; a nota tem retenção de impostos (líquido ${formatInvoiceAmount(warning.netAmountCents)}).`;
    case 'BENEFICIARY_MISMATCH':
      return 'O beneficiário do boleto é diferente do emitente das notas.';
    case 'OVERDUE':
      return `Boleto vencido em ${formatDay(warning.dueDate)}.`;
  }
};
