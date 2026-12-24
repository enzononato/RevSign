// REVALLE (v.59): a pré-visualização de um formulário, aberta num iframe pelo construtor e pelos resultados. Recebe o
// formulário (salvo ou não) por mensagem da janela que abriu, só da mesma origem, e mostra a mesma página pública
// (PublicFormFlow), com a faixa "Pré-visualização". Nada aqui fala com o servidor: a conferência só olha o formato do
// CPF e da data, a pessoa é "Nome de exemplo", o protocolo é de exemplo e nenhum documento é criado.

import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { maskFormEmail, normalizeFormEmailCode } from '@documenso/lib/revalle/forms/email-code';
import {
  FORM_PREVIEW_CODE_HINT,
  FORM_PREVIEW_IDENTITY_HINT,
  FORM_PREVIEW_MASKED_EMAIL,
  FORM_PREVIEW_MESSAGE,
  FORM_PREVIEW_PERSON,
  FORM_PREVIEW_PROTOCOL,
  FORM_PREVIEW_READY,
  FORM_PREVIEW_SAMPLE_IDENTITY,
  type FormPreviewData,
  formPreviewIdentityError,
  toFormPreviewData,
} from '@documenso/lib/revalle/forms/preview';
import { useEffect, useState } from 'react';

import { Card, PublicFormFlow, Shell } from '~/components/revalle/forms/public-form-flow';

export function meta() {
  return [{ title: 'Pré-visualização · RevSign' }, { name: 'robots', content: 'noindex' }];
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

export default function FormPreviewPage() {
  const [form, setForm] = useState<FormPreviewData | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== FORM_PREVIEW_MESSAGE) {
        return;
      }

      const next = toFormPreviewData(event.data.form);

      if (next) {
        setForm(next);
        // Formulário novo (ou "Recomeçar" lá fora): a página volta para a conferência.
        setRevision((current) => current + 1);
        window.scrollTo(0, 0);
      }
    };

    window.addEventListener('message', onMessage);

    if (window.parent !== window) {
      window.parent.postMessage({ type: FORM_PREVIEW_READY }, window.location.origin);
    }

    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!form) {
    return (
      <Shell title="Pré-visualização" preview>
        <Card>
          <p className="text-muted-foreground">Abra a pré-visualização pelo construtor da aba Formulários.</p>
        </Card>
      </Shell>
    );
  }

  return (
    <PublicFormFlow
      key={revision}
      preview
      form={{ ...form, code: 'pre-visualizar', isOpen: true, version: '' }}
      identityHint={FORM_PREVIEW_IDENTITY_HINT}
      codeHint={FORM_PREVIEW_CODE_HINT}
      onFillSample={() => ({ ...FORM_PREVIEW_SAMPLE_IDENTITY })}
      api={{
        verify: async ({ cpf, birthDate }) => {
          await pause();

          const problem = formPreviewIdentityError(cpf, birthDate);

          if (problem) {
            throw new AppError(AppErrorCode.INVALID_BODY, { message: problem, userMessage: problem });
          }

          const person = { ...FORM_PREVIEW_PERSON };

          // v.60: com o código ligado, o passo do e-mail (com um e-mail do Sólides de mentira).
          return form.emailCode
            ? { status: 'EMAIL', pass: 'pre-visualizar', person, maskedEmail: FORM_PREVIEW_MASKED_EMAIL }
            : { status: 'OK', pass: 'pre-visualizar', person };
        },
        sendCode: async ({ choice }) => {
          await pause();

          const sentTo = choice.target === 'SOLIDES' ? FORM_PREVIEW_MASKED_EMAIL : maskFormEmail(choice.email);

          if (!sentTo) {
            throw new AppError(AppErrorCode.INVALID_BODY, {
              message: 'Confira o e-mail digitado.',
              userMessage: 'Confira o e-mail digitado.',
            });
          }

          return { sentTo, resendInSeconds: 60 };
        },
        confirmCode: async ({ otp }) => {
          await pause();

          if (!normalizeFormEmailCode(otp)) {
            throw new AppError(AppErrorCode.INVALID_BODY, {
              message: 'O código tem 6 números.',
              userMessage: 'O código tem 6 números.',
            });
          }

          return { status: 'OK', pass: 'pre-visualizar', person: { ...FORM_PREVIEW_PERSON } };
        },
        submit: async () => {
          await pause();

          return { protocol: FORM_PREVIEW_PROTOCOL, signUrl: form.kind === 'TERM_SIGN' ? '#assinar' : null };
        },
      }}
    />
  );
}
