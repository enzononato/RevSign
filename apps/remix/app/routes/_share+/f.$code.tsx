// REVALLE (v.57): a página pública de um formulário (/f/<código>), sem login. A pessoa confirma CPF e data de nascimento
// (conferidos na base do RH, mesma mensagem para qualquer recusa), responde uma vez e recebe um protocolo. No termo com
// assinatura, segue direto para assinar no RevSign, já identificada (o portão não pede CPF de novo).

import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { validateAnswers } from '@documenso/lib/revalle/forms/rules';
import type { RevalleFormAnswerValue, RevalleFormQuestion } from '@documenso/lib/revalle/forms/types';
import { formatBirthDateInput, formatCpfInput } from '@documenso/lib/revalle/input-masks';
import { assertFormIpRateLimit, getPublicForm } from '@documenso/lib/server-only/revalle/forms/public';
import { extractRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { CheckCircle2Icon, TriangleAlertIcon } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { data, useLoaderData, useSearchParams } from 'react-router';

import { BrandBand } from '~/components/general/background';
import { RevsignWordmark } from '~/components/revalle/shell/revsign-wordmark';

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

type Person = {
  name: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
  email: string | null;
};

type Step =
  | { kind: 'identify' }
  | { kind: 'answer'; pass: string; person: Person }
  | {
      kind: 'already';
      person: Person;
      protocol: string;
      respondedAt: Date | string;
      signUrl: string | null;
      signed: boolean;
    }
  | { kind: 'done'; protocol: string };

const PROTOCOL = /^F-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const errorText = (error: unknown, fallback: string) => {
  const parsed = AppError.parseError(error);

  return parsed.userMessage || parsed.message || fallback;
};

const formatDate = (value: Date | string) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));

const Card = ({ children, className, testId }: { children: React.ReactNode; className?: string; testId?: string }) => (
  <section className={cn('rounded-card bg-card p-5 shadow-card sm:p-6', className)} data-testid={testId}>
    {children}
  </section>
);

const Paragraphs = ({ text }: { text: string }) => (
  <div className="flex flex-col gap-3 whitespace-pre-wrap break-words leading-relaxed">{text}</div>
);

const PersonLine = ({ person }: { person: Person }) => (
  <div className="rounded-lg bg-muted/60 p-3 text-sm" data-testid="form-person">
    <span className="block font-semibold">{person.name}</span>
    <span className="block text-muted-foreground">
      {[person.position, person.sector, person.unit].filter(Boolean).join(' · ')}
    </span>
  </div>
);

const QuestionInput = ({
  question,
  value,
  onChange,
}: {
  question: RevalleFormQuestion;
  value: RevalleFormAnswerValue | undefined;
  onChange: (value: RevalleFormAnswerValue) => void;
}) => {
  const name = `q-${question.id}`;

  switch (question.type) {
    case 'SHORT_TEXT':
      return (
        <Input id={name} maxLength={300} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
      );
    case 'LONG_TEXT':
      return (
        <Textarea
          id={name}
          rows={4}
          maxLength={5000}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'DATE':
      return (
        <Input
          id={name}
          type="date"
          className="sm:w-56"
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'SINGLE':
      return (
        <div className="flex flex-col gap-1">
          {(question.options ?? []).map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 hover:bg-muted">
              <input
                type="radio"
                name={name}
                className="h-4 w-4 accent-[hsl(var(--primary))]"
                checked={value === option}
                onChange={() => onChange(option)}
              />
              <span className="break-words">{option}</span>
            </label>
          ))}
        </div>
      );
    case 'MULTI': {
      const selected = Array.isArray(value) ? value : [];

      return (
        <div className="flex flex-col gap-1">
          {(question.options ?? []).map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 hover:bg-muted">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[hsl(var(--primary))]"
                checked={selected.includes(option)}
                onChange={() =>
                  onChange(
                    selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option],
                  )
                }
              />
              <span className="break-words">{option}</span>
            </label>
          ))}
        </div>
      );
    }
    case 'SCORE':
      return (
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 11 }, (_, score) => (
            <button
              key={score}
              type="button"
              aria-pressed={value === score}
              onClick={() => onChange(score)}
              className={cn(
                'h-10 w-10 rounded-lg border font-semibold transition',
                value === score ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
            >
              {score}
            </button>
          ))}
        </div>
      );
  }
};

export default function PublicFormPage() {
  const loaderData = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const form = loaderData.form;

  const signedProtocol = searchParams.get('protocolo')?.toUpperCase() ?? '';
  const [step, setStep] = useState<Step>(() =>
    PROTOCOL.test(signedProtocol) ? { kind: 'done', protocol: signedProtocol } : { kind: 'identify' },
  );
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [answers, setAnswers] = useState<Record<string, RevalleFormAnswerValue>>({});
  const [accepted, setAccepted] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [redirecting, setRedirecting] = useState(false);

  const verify = trpc.revalle.forms.public.verify.useMutation();
  const submit = trpc.revalle.forms.public.submit.useMutation();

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

  const isTerm = form.kind !== 'FORM';

  const onVerify = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    try {
      const result = await verify.mutateAsync({ code: form.code, cpf, birthDate });

      if (result.status === 'OK') {
        setEmail(result.person.email ?? '');
        setStep({ kind: 'answer', pass: result.pass, person: result.person });
      } else {
        setStep({ kind: 'already', ...result });
      }
    } catch (err) {
      setError(errorText(err, 'Não foi possível confirmar seus dados. Tente de novo.'));
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (step.kind !== 'answer') {
      return;
    }

    setError(null);

    const checked = validateAnswers(form.questions, answers);

    if (!checked.ok) {
      setFieldErrors(Object.fromEntries(checked.errors.map((item) => [item.questionId, item.message])));
      setError('Confira as respostas marcadas.');

      return;
    }

    setFieldErrors({});

    if (isTerm && !accepted) {
      setError('Marque "Li e concordo" para continuar.');

      return;
    }

    if (form.kind === 'TERM_SIGN' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Informe um e-mail válido: o código para assinar e a cópia assinada vão para ele.');

      return;
    }

    try {
      const result = await submit.mutateAsync({
        code: form.code,
        pass: step.pass,
        answers: checked.answers,
        accepted: isTerm ? accepted : undefined,
        email: form.kind === 'TERM_SIGN' ? email.trim() : undefined,
      });

      if (result.signUrl) {
        setRedirecting(true);
        window.location.assign(result.signUrl);

        return;
      }

      setStep({ kind: 'done', protocol: result.protocol });
    } catch (err) {
      setError(errorText(err, 'Não foi possível enviar. Tente de novo.'));
    }
  };

  return (
    <Shell title={form.title}>
      {step.kind === 'done' ? (
        <Card testId="form-done">
          <div className="flex flex-col items-center gap-3 text-center">
            <CheckCircle2Icon className="h-12 w-12 text-success" />
            <h2 className="font-bold font-display text-xl">
              {form.kind === 'TERM_SIGN' ? 'Termo assinado. Obrigado!' : 'Resposta enviada. Obrigado!'}
            </h2>
            <p className="text-muted-foreground">Guarde o protocolo:</p>
            <p className="font-bold font-mono text-2xl tracking-wider" data-testid="form-protocol">
              {step.protocol}
            </p>
            {form.kind === 'TERM_SIGN' && (
              <p className="text-muted-foreground text-sm">A cópia assinada vai para o seu e-mail.</p>
            )}
          </div>
        </Card>
      ) : step.kind === 'already' ? (
        <Card testId="form-already" className="flex flex-col gap-4">
          <PersonLine person={step.person} />
          <p>
            Você já respondeu este formulário em {formatDate(step.respondedAt)}. Protocolo{' '}
            <strong className="font-mono" data-testid="form-protocol">
              {step.protocol}
            </strong>
            .
          </p>
          {step.signUrl ? (
            <Button asChild size="lg">
              <a href={step.signUrl} data-testid="form-continue-sign">
                Continuar para assinar
              </a>
            </Button>
          ) : (
            form.kind === 'TERM_SIGN' &&
            (step.signed ? (
              <p className="text-muted-foreground text-sm">O termo já está assinado.</p>
            ) : (
              <p className="text-muted-foreground text-sm">
                O termo não está mais aguardando assinatura. Fale com quem mandou o link.
              </p>
            ))
          )}
        </Card>
      ) : (
        <>
          {form.intro && (
            <Card>
              <Paragraphs text={form.intro} />
            </Card>
          )}

          {!form.isOpen && step.kind === 'identify' && (
            <Card testId="form-closed">
              <p className="flex items-center gap-2 font-semibold">
                <TriangleAlertIcon className="h-5 w-5 text-warning" />
                Este formulário está encerrado e não aceita mais respostas.
              </p>
              <p className="mt-2 text-muted-foreground text-sm">
                Se você já respondeu, confirme seus dados abaixo para ver o protocolo.
              </p>
            </Card>
          )}

          {step.kind === 'identify' && (
            <Card testId="form-identify">
              <form className="flex flex-col gap-4" onSubmit={(event) => void onVerify(event)}>
                <h2 className="font-bold font-display text-lg">Confirme seus dados</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-2 font-semibold text-sm">
                    CPF
                    <Input
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="000.000.000-00"
                      value={cpf}
                      onChange={(event) => setCpf(formatCpfInput(event.target.value))}
                      required
                      data-testid="form-cpf"
                    />
                  </label>
                  <label className="flex flex-col gap-2 font-semibold text-sm">
                    Data de nascimento
                    <Input
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="dd/mm/aaaa"
                      value={birthDate}
                      onChange={(event) => setBirthDate(formatBirthDateInput(event.target.value))}
                      required
                      data-testid="form-birth"
                    />
                  </label>
                </div>
                <p className="text-muted-foreground text-xs">
                  Seus dados são conferidos na base do RH da Revalle e não aparecem para outras pessoas.
                </p>
                {error && (
                  <p className="font-medium text-destructive" role="alert" data-testid="form-error">
                    {error}
                  </p>
                )}
                <Button type="submit" size="lg" loading={verify.isPending} data-testid="form-verify">
                  Continuar
                </Button>
              </form>
            </Card>
          )}

          {step.kind === 'answer' && (
            <Card testId="form-answer">
              <form className="flex flex-col gap-5" onSubmit={(event) => void onSubmit(event)}>
                <PersonLine person={step.person} />

                {form.questions.map((question, index) => (
                  <div key={question.id} className="flex flex-col gap-2" data-testid="form-question">
                    <label htmlFor={`q-${question.id}`} className="font-semibold">
                      {index + 1}. {question.label}
                      {question.required && <span className="text-destructive"> *</span>}
                    </label>
                    <QuestionInput
                      question={question}
                      value={answers[question.id]}
                      onChange={(value) => setAnswers((current) => ({ ...current, [question.id]: value }))}
                    />
                    {fieldErrors[question.id] && (
                      <p className="text-destructive text-sm" role="alert">
                        {fieldErrors[question.id]}
                      </p>
                    )}
                  </div>
                ))}

                {isTerm && form.termText && (
                  <div className="flex flex-col gap-3">
                    <h2 className="font-bold font-display text-lg">Termo</h2>
                    <div className="max-h-[50vh] overflow-y-auto rounded-lg border p-4 text-sm" data-testid="form-term">
                      <Paragraphs text={form.termText} />
                    </div>
                    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 accent-[hsl(var(--primary))]"
                        checked={accepted}
                        onChange={(event) => setAccepted(event.target.checked)}
                        data-testid="form-accept"
                      />
                      <span className="font-semibold">Li e concordo com o termo acima.</span>
                    </label>
                  </div>
                )}

                {form.kind === 'TERM_SIGN' && (
                  <label className="flex flex-col gap-2 font-semibold text-sm">
                    Seu e-mail
                    <Input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      data-testid="form-email"
                    />
                    <span className="font-normal text-muted-foreground text-xs">
                      O código para assinar e a cópia assinada vão para este e-mail.
                    </span>
                  </label>
                )}

                {error && (
                  <p className="font-medium text-destructive" role="alert" data-testid="form-error">
                    {error}
                  </p>
                )}

                <Button type="submit" size="lg" loading={submit.isPending || redirecting} data-testid="form-submit">
                  {form.kind === 'TERM_SIGN' ? 'Continuar para assinar' : 'Enviar'}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}
    </Shell>
  );
}

const Shell = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="-mx-4 -my-12 min-h-screen text-foreground md:-mx-12 md:-my-12 lg:-mx-24 lg:-my-24">
    <BrandBand className="rounded-b-[26px] lg:pb-16">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <RevsignWordmark variant="onBrand" size="lg" />
        <h1 className="break-words text-[28px] text-white leading-tight" data-testid="form-title">
          {title}
        </h1>
      </div>
    </BrandBand>
    <div className="mx-auto -mt-8 w-full max-w-2xl space-y-4 px-4 pb-12 sm:px-0">{children}</div>
  </div>
);
