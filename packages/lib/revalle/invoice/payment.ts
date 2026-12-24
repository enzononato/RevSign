import { DateTime } from 'luxon';

import { REVALLE_TIME_ZONE } from '../date-format';
import { readStoredBoletoData } from './boleto';
import { type PixKeyType, parsePixKey } from './pix-key';

/**
 * v.61: a forma de pagamento de cada nota, dita por quem envia: boleto (com o vencimento e o arquivo do boleto no envio) ou
 * PIX (com a chave). Nota de antes da v.61 não tem forma: "não informada".
 */
export const INVOICE_PAYMENT_METHODS = ['BOLETO', 'PIX'] as const;

export type InvoicePaymentMethod = (typeof INVOICE_PAYMENT_METHODS)[number];

export const INVOICE_PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = { BOLETO: 'Boleto', PIX: 'PIX' };

export const INVOICE_PAYMENT_NOT_INFORMED_LABEL = 'Não informada';

export const PAYMENT_METHOD_REQUIRED_MESSAGE = 'Escolha a forma de pagamento (boleto ou PIX).';
// v.62: o boleto é de CADA nota (não basta um boleto qualquer no envio).
export const BOLETO_FILE_REQUIRED_MESSAGE = 'Anexe o boleto desta nota ou marque que ele está no PDF da nota.';
/** v.62: o envio tem boleto, mas nenhum ficou ligado a esta nota (o valor não casou): a pessoa diz qual é o dela. */
export const BOLETO_NOT_LINKED_MESSAGE =
  'Anexe o boleto desta nota ou marque que ele está no PDF da nota. Se o boleto já está no envio, escolha em "Boleto desta nota".';
export const PAYMENT_EDIT_CANCELLED_MESSAGE = 'Nota cancelada pelo Financeiro: a forma de pagamento não muda.';
export const PAYMENT_EDIT_SUPERSEDED_MESSAGE =
  'Esta versão foi substituída: mude a forma de pagamento na versão atual.';
export const PAYMENT_EDIT_DELETED_MESSAGE = 'Esta nota foi excluída pelo remetente.';
export const DUE_DATE_REQUIRED_MESSAGE = 'Informe o vencimento do boleto.';
export const DUE_DATE_INVALID_MESSAGE = 'Vencimento inválido.';

/** "Vence logo": até 3 dias a partir de hoje (inclusive), o destaque da lista de boletos. */
export const DUE_SOON_DAYS = 3;

/** A lista "Boletos por vencimento" mostra os vencidos até 30 dias atrás; os mais antigos saem (já foram tratados). */
export const BOLETO_LIST_PAST_DAYS = 30;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** AAAA-MM-DD de um dia que existe no calendário (31/02 não). */
export const isIsoDay = (value: unknown): value is string =>
  typeof value === 'string' && ISO_DAY.test(value) && DateTime.fromISO(value, { zone: 'utc' }).isValid;

/** O dia na coluna `@db.Date` (meia-noite UTC, que o Postgres grava como a data pura). */
export const isoDayToDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

export const dateToIsoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** `10/01/2027`. */
export const formatIsoDay = (day: string): string => day.split('-').reverse().join('/');

export const addDaysToIsoDay = (day: string, days: number): string =>
  DateTime.fromISO(day, { zone: 'utc' }).plus({ days }).toISODate() ?? day;

/** Hoje em Brasília, AAAA-MM-DD. */
export const brasiliaIsoDay = (now: Date = new Date()): string =>
  DateTime.fromJSDate(now).setZone(REVALLE_TIME_ZONE).toFormat('yyyy-MM-dd');

export type DueDateTone = 'OVERDUE' | 'SOON' | 'LATER';

/** Vencido (antes de hoje), vence logo (hoje até daqui a 3 dias) ou depois. Sem vencimento: nulo. */
export const dueDateTone = (dueDate: string | null, today: string): DueDateTone | null => {
  if (!dueDate) {
    return null;
  }

  if (dueDate < today) {
    return 'OVERDUE';
  }

  return dueDate <= addDaysToIsoDay(today, DUE_SOON_DAYS) ? 'SOON' : 'LATER';
};

export type InvoicePaymentInput = {
  method: InvoicePaymentMethod | null;
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  dueDate: string | null;
  /** O boleto vem no mesmo PDF da nota (não há arquivo de boleto à parte): vale como o arquivo do boleto. */
  boletoInInvoicePdf?: boolean;
};

/**
 * O que ainda impede a nota de sair (a mensagem), ou nulo. PIX precisa da chave válida; boleto, do arquivo do boleto no
 * envio (ou da marca "o boleto está no mesmo PDF da nota") e do vencimento (o digitado ou, sem ele, o lido do boleto,
 * `suggestedDueDate`).
 */
export const invoicePaymentProblem = (
  payment: InvoicePaymentInput,
  {
    hasBoletoFile,
    suggestedDueDate,
    hasUnlinkedBoleto = false,
  }: {
    /** v.62: esta nota tem boleto ligado a ela (não basta o envio ter algum). */
    hasBoletoFile: boolean;
    suggestedDueDate: string | null;
    /** v.62: o envio tem boleto que não ficou com esta nota (a mensagem manda escolher). */
    hasUnlinkedBoleto?: boolean;
  },
): string | null => {
  if (payment.method === null) {
    return PAYMENT_METHOD_REQUIRED_MESSAGE;
  }

  if (payment.method === 'PIX') {
    const parsed = parsePixKey(payment.pixKey, payment.pixKeyType);

    return parsed.ok ? null : parsed.message;
  }

  if (!hasBoletoFile && !payment.boletoInInvoicePdf) {
    return hasUnlinkedBoleto ? BOLETO_NOT_LINKED_MESSAGE : BOLETO_FILE_REQUIRED_MESSAGE;
  }

  return isIsoDay(payment.dueDate ?? suggestedDueDate) ? null : DUE_DATE_REQUIRED_MESSAGE;
};

export type LinkInvoice = {
  id: string;
  method: InvoicePaymentMethod | null;
  /** Os valores lidos da nota (líquido, total/a pagar, bruto); nulos ficam de fora. */
  amounts: Array<number | null>;
};

export type LinkBoleto = {
  id: string;
  amountCents: number | null;
  /** v.62: a nota (id da linha da NF) que quem enviou escolheu para este boleto. Vale antes do valor. */
  pickedInvoiceId?: string | null;
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const knownAmounts = (invoice: LinkInvoice) =>
  invoice.amounts.filter((amount): amount is number => amount !== null && amount > 0);

/**
 * Cada boleto do envio ligado à nota que ele paga (as notas que ele paga). Só as notas com a forma Boleto entram (sem
 * nenhuma, todas, para mostrar). Com uma nota, todo boleto é dela. Com várias: o boleto do valor de uma nota (qualquer dos
 * valores lidos) é dela; os boletos que sobraram e somam o valor de uma nota são as parcelas dela; um boleto do valor da
 * soma das notas paga todas. O que não casa fica sem nota (a tela não chuta).
 */
export const linkBoletosToInvoices = (invoices: LinkInvoice[], allBoletos: LinkBoleto[]): Map<string, string[]> => {
  const withBoleto = invoices.filter((invoice) => invoice.method === 'BOLETO');
  const candidates = withBoleto.length > 0 ? withBoleto : invoices;
  const links = new Map<string, string[]>(candidates.map((invoice) => [invoice.id, []]));
  const link = (invoiceId: string, boletoId: string) => links.get(invoiceId)?.push(boletoId);

  // v.62: o boleto que quem enviou ligou a uma nota é dela, qualquer que seja o valor (e sai do casamento pelo valor).
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const boletos: LinkBoleto[] = [];

  for (const boleto of allBoletos) {
    if (boleto.pickedInvoiceId && invoiceIds.has(boleto.pickedInvoiceId)) {
      if (!links.has(boleto.pickedInvoiceId)) {
        links.set(boleto.pickedInvoiceId, []);
      }

      link(boleto.pickedInvoiceId, boleto.id);
    } else {
      boletos.push(boleto);
    }
  }

  if (candidates.length === 0) {
    return links;
  }

  if (candidates.length === 1) {
    for (const boleto of boletos) {
      link(candidates[0].id, boleto.id);
    }

    return links;
  }

  const left: LinkBoleto[] = [];

  for (const boleto of boletos) {
    const matching =
      boleto.amountCents === null
        ? []
        : candidates.filter((invoice) => knownAmounts(invoice).includes(boleto.amountCents ?? -1));

    if (matching.length === 1) {
      link(matching[0].id, boleto.id);
    } else {
      left.push(boleto);
    }
  }

  const leftAmounts = left.map((boleto) => boleto.amountCents);

  if (left.length > 1 && leftAmounts.every((amount): amount is number => amount !== null)) {
    const installments = sum(leftAmounts as number[]);
    const owner = candidates.filter((invoice) => knownAmounts(invoice).includes(installments));

    if (owner.length === 1) {
      for (const boleto of left) {
        link(owner[0].id, boleto.id);
      }

      return links;
    }
  }

  const total = sum(candidates.map((invoice) => knownAmounts(invoice)[0] ?? 0));

  for (const boleto of left) {
    if (boleto.amountCents !== null && boleto.amountCents === total) {
      for (const invoice of candidates) {
        link(invoice.id, boleto.id);
      }
    }
  }

  return links;
};

/** O vencimento sugerido de uma nota: o mais cedo dos boletos ligados a ela. */
export const earliestDueDate = (dueDates: Array<string | null>): string | null =>
  dueDates.filter(isIsoDay).sort()[0] ?? null;

/** As colunas de um arquivo do envio que a forma de pagamento lê (`RevalleInvoiceFile`). */
export type PaymentFileRow = {
  id: string;
  envelopeItemId: string;
  kind: 'NF' | 'BOLETO' | 'OTHER' | 'UNKNOWN';
  paymentMethod: InvoicePaymentMethod | null;
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  paymentDueDate: Date | null;
  paymentDueDateFromBoleto: boolean;
  boletoInInvoicePdf: boolean;
  totalAmountCents: number | null;
  grossAmountCents: number | null;
  netAmountCents: number | null;
  payableAmountCents: number | null;
  boletoData: unknown;
  /** v.62: só BOLETO: a nota (`envelopeItemId` da NF) que quem enviou escolheu para este boleto. */
  paysInvoiceItemId: string | null;
};

/** A forma de pagamento de uma nota no estado da tela (o diálogo de envio e a página da nota). */
export type InvoicePaymentState = {
  method: InvoicePaymentMethod | null;
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  /** O vencimento gravado (digitado, ou o lido do boleto congelado no envio). */
  dueDate: string | null;
  dueDateFromBoleto: boolean;
  /**
   * O vencimento lido dos boletos ligados à nota (o mais cedo) ou, com o boleto no PDF da nota, o da linha digitável
   * achada no texto da própria nota: a tela preenche com ele.
   */
  suggestedDueDate: string | null;
  /** Os boletos (`envelopeItemId`) que pagam esta nota. */
  boletoItemIds: string[];
  /** O boleto está no mesmo PDF da nota (a pessoa marcou). */
  boletoInInvoicePdf: boolean;
  /** O envio tem algum arquivo de boleto. v.62: a exigência é por nota (`boletoItemIds`), não por este campo. */
  hasBoletoFile: boolean;
  /** v.62: os boletos (`envelopeItemId`) que quem enviou ligou a esta nota (escolha, não pelo valor). */
  pickedBoletoItemIds: string[];
  /** O que ainda impede o envio (`invoicePaymentProblem`), ou nulo. */
  problem: string | null;
};

export type InvoicePaymentStates = {
  /** Por id da linha da NF. */
  notes: Map<string, InvoicePaymentState>;
  /** Por id da linha do BOLETO: as notas (`envelopeItemId`) que ele paga. */
  boletoNotes: Map<string, string[]>;
};

const linkAmountsOf = (row: PaymentFileRow) => {
  const legacy = row.grossAmountCents === null && row.netAmountCents === null && row.payableAmountCents === null;

  return legacy
    ? [row.totalAmountCents]
    : [row.netAmountCents, row.payableAmountCents, row.grossAmountCents, row.totalAmountCents];
};

const boletoOf = (value: unknown) => {
  const data = readStoredBoletoData(value);

  return { amountCents: data?.amountCents ?? null, dueDate: data?.dueDate ?? null };
};

/**
 * A forma de pagamento de cada nota do envio e os boletos ligados a ela. O vencimento sugerido é o mais cedo dos boletos
 * ligados (com o boleto no PDF da nota e nenhum ligado, o da linha digitável do texto da nota, gravado no `boletoData`
 * dela); o problema já considera esse vencimento (a pessoa não precisa digitar o que o boleto já diz).
 */
export const invoicePaymentStates = (files: PaymentFileRow[]): InvoicePaymentStates => {
  const nfs = files.filter((file) => file.kind === 'NF');
  const boletos = files.filter((file) => file.kind === 'BOLETO');
  const boletoData = new Map(boletos.map((file) => [file.id, boletoOf(file.boletoData)]));
  const nfIdOfItem = new Map(nfs.map((file) => [file.envelopeItemId, file.id]));
  const pickedNfOf = (boleto: PaymentFileRow) =>
    boleto.paysInvoiceItemId ? (nfIdOfItem.get(boleto.paysInvoiceItemId) ?? null) : null;
  const links = linkBoletosToInvoices(
    nfs.map((file) => ({ id: file.id, method: file.paymentMethod, amounts: linkAmountsOf(file) })),
    boletos.map((file) => ({
      id: file.id,
      amountCents: boletoData.get(file.id)?.amountCents ?? null,
      pickedInvoiceId: pickedNfOf(file),
    })),
  );
  const itemIdOf = new Map(files.map((file) => [file.id, file.envelopeItemId]));
  const linkedBoletoIds = new Set([...links.values()].flat());
  const hasUnlinkedBoleto = boletos.some((file) => !linkedBoletoIds.has(file.id));
  const boletoNotes = new Map<string, string[]>(boletos.map((file) => [file.id, []]));

  for (const [nfId, boletoIds] of links) {
    for (const boletoId of boletoIds) {
      boletoNotes.get(boletoId)?.push(itemIdOf.get(nfId) ?? nfId);
    }
  }

  const notes = new Map(
    nfs.map((file) => {
      const linked = links.get(file.id) ?? [];
      const fromBoletos = earliestDueDate(linked.map((id) => boletoData.get(id)?.dueDate ?? null));
      const fromOwnPdf = file.boletoInInvoicePdf ? boletoOf(file.boletoData).dueDate : null;
      const suggestedDueDate = fromBoletos ?? (isIsoDay(fromOwnPdf) ? fromOwnPdf : null);
      const payment: InvoicePaymentInput = {
        method: file.paymentMethod,
        pixKey: file.pixKey,
        pixKeyType: file.pixKeyType,
        dueDate: file.paymentDueDate ? dateToIsoDay(file.paymentDueDate) : null,
        boletoInInvoicePdf: file.boletoInInvoicePdf,
      };
      const hasBoletoFile = boletos.length > 0;
      const pickedBoletoItemIds = boletos
        .filter((boleto) => pickedNfOf(boleto) === file.id)
        .map((boleto) => boleto.envelopeItemId);

      return [
        file.id,
        {
          method: payment.method,
          pixKey: payment.pixKey,
          pixKeyType: payment.pixKeyType,
          dueDate: payment.dueDate,
          dueDateFromBoleto: file.paymentDueDateFromBoleto,
          suggestedDueDate,
          boletoItemIds: linked.map((id) => itemIdOf.get(id) ?? id),
          boletoInInvoicePdf: file.boletoInInvoicePdf,
          hasBoletoFile,
          pickedBoletoItemIds,
          // v.62: o boleto é desta nota (ligado pelo valor ou pela escolha de quem enviou), não um qualquer do envio.
          problem: invoicePaymentProblem(payment, {
            hasBoletoFile: linked.length > 0,
            suggestedDueDate,
            hasUnlinkedBoleto,
          }),
        },
      ] as const;
    }),
  );

  return { notes, boletoNotes };
};

/**
 * v.61: o envio por quem está logado exige a forma de pagamento; o envio por token de API não (a integração não tem a
 * tela): a nota sai sem a forma, "não informada" como as antigas, e o Financeiro preenche depois na página da nota.
 *
 * v.62: vale a forma de entrar (`auth`), não o caminho (`source`): a sessão do navegador chamando `/api/v2` também exige.
 */
export const isInvoicePaymentRequiredForSend = (metadata: {
  source: 'apiV1' | 'apiV2' | 'app';
  auth: 'api' | 'session' | null;
}): boolean => metadata.auth === 'session';

/**
 * v.61: por que o Financeiro não pode mudar a forma de pagamento de uma nota já enviada (nulo = pode): nem na cancelada,
 * nem na versão substituída (a atual é que vale), nem na excluída.
 */
export const invoicePaymentEditBlocker = (state: {
  envelopeFinanceStatus: string | null;
  isDeleted: boolean;
}): string | null => {
  if (state.envelopeFinanceStatus === 'CANCELLED') {
    return PAYMENT_EDIT_CANCELLED_MESSAGE;
  }

  if (state.envelopeFinanceStatus === 'SUPERSEDED') {
    return PAYMENT_EDIT_SUPERSEDED_MESSAGE;
  }

  return state.isDeleted ? PAYMENT_EDIT_DELETED_MESSAGE : null;
};

/** "Boleto", "PIX" ou "Não informada" (a nota de antes da v.61, ou a que ainda não tem a forma). */
export const paymentMethodLabel = (method: InvoicePaymentMethod | null): string =>
  method ? INVOICE_PAYMENT_METHOD_LABELS[method] : INVOICE_PAYMENT_NOT_INFORMED_LABEL;
