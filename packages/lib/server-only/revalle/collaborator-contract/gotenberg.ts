import { AppError, AppErrorCode } from '../../../errors/app-error';
import { env } from '../../../utils/env';

// REVALLE (v.37): Word → PDF pelo Gotenberg (LibreOffice), um serviço à parte na rede interna, sem senha: o endereço
// nunca pode ser público. Uma conversão de cada vez por chamada; o job dos documentos faz uma pessoa por vez.

const CONVERT_TIMEOUT_MS = 60_000;

export const WORD_CONVERSION_OFF_MESSAGE =
  'A conversão de Word não está ligada neste servidor. Suba o contrato em PDF ou peça para ligar o Gotenberg.';

export const isWordConversionEnabled = () => Boolean(env('NEXT_PRIVATE_REVALLE_GOTENBERG_URL')?.trim());

const conversionError = (code: string) => Object.assign(new Error(code), { code });

/**
 * O PDF do Word. Sem o endereço configurado: AppError com a mensagem para a tela. Gotenberg fora do ar, lento ou
 * recusando o arquivo: erro com `code` (`WORD_CONVERSION_FAILED`), sem o conteúdo do arquivo.
 */
export const convertWordToPdf = async (docx: Uint8Array): Promise<Uint8Array> => {
  const baseUrl = env('NEXT_PRIVATE_REVALLE_GOTENBERG_URL')?.trim().replace(/\/+$/, '');

  if (!baseUrl) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'WORD_CONVERSION_OFF',
      userMessage: WORD_CONVERSION_OFF_MESSAGE,
      statusCode: 400,
    });
  }

  const form = new FormData();

  form.append(
    'files',
    new Blob([docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    'contrato.docx',
  );

  let response: Response;

  try {
    response = await fetch(`${baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS),
    });
  } catch {
    throw conversionError('WORD_CONVERSION_FAILED');
  }

  if (!response.ok) {
    // 400 do Gotenberg: o LibreOffice não abriu o arquivo.
    throw conversionError(response.status === 400 ? 'WORD_UNREADABLE' : 'WORD_CONVERSION_FAILED');
  }

  let pdf: Uint8Array;

  try {
    pdf = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw conversionError('WORD_CONVERSION_FAILED');
  }

  if (pdf.length < 5 || new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-') {
    throw conversionError('WORD_CONVERSION_FAILED');
  }

  return pdf;
};
