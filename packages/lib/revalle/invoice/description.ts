/**
 * v.50: "Descrição da nota": o que quem enviou escreve sobre a nota ou o boleto (do que se trata), para o Financeiro
 * entender quando o fornecedor não descreve na nota. Texto livre, de uma ou mais linhas.
 */
export const INVOICE_DESCRIPTION_MAX_LENGTH = 500;

export const INVOICE_DESCRIPTION_TOO_LONG_MESSAGE = `A descrição pode ter até ${INVOICE_DESCRIPTION_MAX_LENGTH} caracteres.`;

// Caracteres de controle (menos a quebra de linha e a tabulação): colados de outro programa, não aparecem na tela e
// quebrariam a planilha.
const isControlChar = (char: string) => {
  const code = char.charCodeAt(0);

  return (code < 32 && char !== '\n' && char !== '\t') || code === 127;
};

/** A descrição como é gravada: quebras de linha em `\n`, sem caracteres de controle e sem espaços nas pontas; vazia = nulo. */
export const normalizeInvoiceDescription = (value: string | null | undefined): string | null => {
  const text = [...(value ?? '').replace(/\r\n?/g, '\n')]
    .filter((char) => !isControlChar(char))
    .join('')
    .trim();

  return text.length > 0 ? text : null;
};

/** Passa do limite depois de normalizada (a tela corta antes; a API pode mandar mais). */
export const isInvoiceDescriptionTooLong = (value: string | null) =>
  value !== null && value.length > INVOICE_DESCRIPTION_MAX_LENGTH;

/**
 * Uma linha só, para a planilha: as quebras viram " / " (uma nota continua numa linha do Excel, mesmo em quem abre o
 * CSV num leitor simples).
 */
export const invoiceDescriptionOneLine = (value: string | null | undefined): string =>
  (value ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' / ');
