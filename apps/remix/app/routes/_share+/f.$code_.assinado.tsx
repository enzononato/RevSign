import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { assertFormIpRateLimit, openSignedTermByPass } from '@documenso/lib/server-only/revalle/forms/public';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import contentDisposition from 'content-disposition';

import type { Route } from './+types/f.$code_.assinado';

// REVALLE (v.58): "Baixar o termo assinado" na página pública do formulário (sem login). Vale com o passe de baixar
// (2 horas, só aquele formulário e aquele CPF), que a página recebe depois de assinar ou de conferir os dados de novo.

const page = (body: string, status: number, refresh = false) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">${
      refresh ? '<meta http-equiv="refresh" content="3">' : ''
    }<title>Termo assinado · RevSign</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5;color:#171a21"><p>${body}</p></body></html>`,
    {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    },
  );

export async function loader({ request, params }: Route.LoaderArgs) {
  const pass = new URL(request.url).searchParams.get('t') ?? '';

  try {
    await assertFormIpRateLimit(extractRequestMetadata(request));

    const file = await openSignedTermByPass({ code: params.code, pass });

    if (file.status === 'PROCESSING') {
      return page(
        'O termo assinado está sendo finalizado. Esta página se atualiza sozinha em alguns segundos.',
        202,
        true,
      );
    }

    if (file.status === 'NOT_FOUND') {
      return page(
        'Este link de download venceu ou não é válido. Abra o link do formulário, informe CPF e data de nascimento e baixe de novo.',
        404,
      );
    }

    return new Response(file.bytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(file.bytes.byteLength),
        'Content-Disposition': contentDisposition(file.fileName, { type: 'attachment' }),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.TOO_MANY_REQUESTS) {
      return page('Muitas tentativas agora. Espere alguns minutos e tente de novo.', 429);
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return page('Formulário não encontrado. Confira o link.', 404);
    }

    console.error('REVALLE_FORM_SIGNED_DOWNLOAD_FAILED', error instanceof Error ? error.name : 'unknown');

    return page('Não foi possível baixar o documento agora. Tente de novo em instantes.', 500);
  }
}
