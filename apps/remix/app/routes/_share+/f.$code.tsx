// REVALLE (v.57): a página pública de um formulário (/f/<código>), sem login. A pessoa confirma CPF e data de nascimento
// (conferidos na base do RH, mesma mensagem para qualquer recusa), responde uma vez e recebe um protocolo. No termo com
// assinatura, segue direto para assinar no RevSign, já identificada (o portão não pede CPF de novo); v.58: depois de
// assinar, baixa o PDF assinado aqui mesmo (sem e-mail digitado: o destinatário é o e-mail da empresa no RH, ou nenhum).

import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { assertFormIpRateLimit, getPublicForm } from '@documenso/lib/server-only/revalle/forms/public';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import { trpc } from '@documenso/trpc/react';
import { TriangleAlertIcon } from 'lucide-react';
import { data, useLoaderData, useSearchParams } from 'react-router';

import { Card, PUBLIC_FORM_PROTOCOL, PublicFormFlow, Shell } from '~/components/revalle/forms/public-form-flow';

import type { Route } from './+types/f.$code';

export function meta({ data: loaderData }: Route.MetaArgs) {
  const title = loaderData && 'form' in loaderData && loaderData.form ? loaderData.form.title : 'Formulário';

  return [{ title: `${title} · RevSign` }, { name: 'robots', content: 'noindex' }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    await assertFormIpRateLimit(extractRequestMetadata(request));

    const form = await getPublicForm(params.code);

    return { form };
  } catch (error) {
    if (error instanceof AppError && error.code === AppErrorCode.TOO_MANY_REQUESTS) {
      return data({ form: null, problem: 'limited' as const }, { status: 429 });
    }

    if (error instanceof AppError && error.code === AppErrorCode.NOT_FOUND) {
      return data({ form: null, problem: 'not-found' as const }, { status: 404 });
    }

    throw error;
  }
}

export default function PublicFormPage() {
  const loaderData = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const form = loaderData.form;

  const verify = trpc.revalle.forms.public.verify.useMutation();
  const submit = trpc.revalle.forms.public.submit.useMutation();
  const sendCode = trpc.revalle.forms.public.sendCode.useMutation();
  const confirmCode = trpc.revalle.forms.public.confirmCode.useMutation();

  if (!form) {
    return (
      <Shell title="Formulário">
        <Card>
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlertIcon className="h-5 w-5 text-warning" />
            {'problem' in loaderData && loaderData.problem === 'limited'
              ? 'Muitas tentativas agora. Espere alguns minutos e tente de novo.'
              : 'Formulário não encontrado. Confira o link.'}
          </p>
        </Card>
      </Shell>
    );
  }

  const signedProtocol = searchParams.get('protocolo')?.toUpperCase() ?? '';
  const downloadPass = searchParams.get('t') ?? '';

  return (
    <PublicFormFlow
      form={form}
      initialStep={
        PUBLIC_FORM_PROTOCOL.test(signedProtocol)
          ? {
              kind: 'done',
              protocol: signedProtocol,
              downloadUrl: downloadPass ? `/f/${form.code}/assinado?t=${encodeURIComponent(downloadPass)}` : null,
            }
          : { kind: 'identify' }
      }
      api={{
        verify: async ({ cpf, birthDate }) => await verify.mutateAsync({ code: form.code, cpf, birthDate }),
        sendCode: async ({ pass, choice }) => await sendCode.mutateAsync({ code: form.code, pass, choice }),
        confirmCode: async ({ pass, otp }) => await confirmCode.mutateAsync({ code: form.code, pass, otp }),
        submit: async ({ pass, answers, accepted }) =>
          await submit.mutateAsync({ code: form.code, pass, answers, accepted, version: form.version }),
      }}
    />
  );
}
