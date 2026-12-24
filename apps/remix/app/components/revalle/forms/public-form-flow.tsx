// REVALLE (v.57, separado na v.59): as telas da página pública de um formulário, usadas pela página /f/<código> e pela
// pré-visualização do construtor (/f/pre-visualizar), para as duas nunca ficarem diferentes.

import { AppError } from '@documenso/lib/errors/app-error';
import { validateAnswers } from '@documenso/lib/revalle/forms/rules';
import type { RevalleFormAnswerValue, RevalleFormKind, RevalleFormQuestion } from '@documenso/lib/revalle/forms/types';
import { formatBirthDateInput, formatCpfInput } from '@documenso/lib/revalle/input-masks';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { CheckCircle2Icon, TriangleAlertIcon } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { BrandBand } from '~/components/general/background';
import { RevsignWordmark } from '~/components/revalle/shell/revsign-wordmark';

export type Person = {
  name: string;
  position: string | null;
  sector: string | null;
  unit: string | null;
};

export type Step =
  | { kind: 'identify' }
  | { kind: 'answer'; pass: string; person: Person }
  | {
      kind: 'already';
      person: Person;
      protocol: string;
      respondedAt: Date | string;
      signUrl: string | null;
      signed: boolean;
      downloadUrl: string | null;
    }
  | { kind: 'done'; protocol: string; downloadUrl: string | null }
  /** Só na pré-visualização: o lugar da tela de assinar do termo com assinatura. */
  | { kind: 'sign-preview'; protocol: string };

export const PUBLIC_FORM_PROTOCOL = /^F-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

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

export const Card = ({
  children,
  className,
  testId,
}: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) => (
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

export type PublicFormData = {
  code: string;
  kind: RevalleFormKind;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
  isOpen: boolean;
  version: string;
};

export type PublicFormVerifyResult =
  | { status: 'OK'; pass: string; person: Person }
  | (Omit<Extract<Step, { kind: 'already' }>, 'kind'> & { status: 'ALREADY' });

export type PublicFormApi = {
  verify: (input: { cpf: string; birthDate: string }) => Promise<PublicFormVerifyResult>;
  submit: (input: {
    pass: string;
    answers: Record<string, RevalleFormAnswerValue>;
    accepted: boolean | undefined;
  }) => Promise<{ protocol: string; signUrl: string | null }>;
};

/**
 * REVALLE (v.57/v.59): a página pública do formulário, passo a passo (conferência, respostas e termo, protocolo). A
 * página /f/<código> liga no servidor; a pré-visualização (v.59) passa um `api` que não sai do navegador e `preview`, que
 * mostra a faixa "Pré-visualização" e, no termo com assinatura, um aviso no lugar da tela de assinar.
 */
export const PublicFormFlow = ({
  form,
  api,
  initialStep = { kind: 'identify' },
  preview = false,
  identityHint,
  onFillSample,
}: {
  form: PublicFormData;
  api: PublicFormApi;
  initialStep?: Step;
  preview?: boolean;
  /** Pré-visualização: o texto de ajuda da conferência e o botão "Usar dados de exemplo". */
  identityHint?: string;
  onFillSample?: () => { cpf: string; birthDate: string };
}) => {
  const [step, setStep] = useState<Step>(initialStep);
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [answers, setAnswers] = useState<Record<string, RevalleFormAnswerValue>>({});
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [redirecting, setRedirecting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isTerm = form.kind !== 'FORM';

  const onVerify = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    setVerifying(true);

    try {
      const result = await api.verify({ cpf, birthDate });

      if (result.status === 'OK') {
        setStep({ kind: 'answer', pass: result.pass, person: result.person });
      } else {
        setStep({ kind: 'already', ...result });
      }
    } catch (err) {
      setError(errorText(err, 'Não foi possível confirmar seus dados. Tente de novo.'));
    } finally {
      setVerifying(false);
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

    setSubmitting(true);

    try {
      const result = await api.submit({
        pass: step.pass,
        answers: checked.answers as Record<string, RevalleFormAnswerValue>,
        accepted: isTerm ? accepted : undefined,
      });

      if (result.signUrl && preview) {
        setStep({ kind: 'sign-preview', protocol: result.protocol });

        return;
      }

      if (result.signUrl) {
        setRedirecting(true);
        window.location.assign(result.signUrl);

        return;
      }

      setStep({ kind: 'done', protocol: result.protocol, downloadUrl: null });
    } catch (err) {
      setError(errorText(err, 'Não foi possível enviar. Tente de novo.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Shell title={form.title} preview={preview}>
      {step.kind === 'sign-preview' ? (
        <Card testId="form-sign-preview" className="flex flex-col gap-4">
          <div className="rounded-lg border-2 border-primary/40 border-dashed p-5 text-center">
            <p className="font-bold font-display text-lg">Aqui a pessoa assina no RevSign</p>
            <p className="mt-2 text-muted-foreground text-sm">
              Ela segue direto para a tela de assinar, já identificada (não informa o CPF de novo), aceita o termo da
              assinatura eletrônica e assina. Depois volta para esta página com o protocolo.
            </p>
          </div>
          <Button
            size="lg"
            onClick={() => setStep({ kind: 'done', protocol: step.protocol, downloadUrl: '#' })}
            data-testid="form-preview-signed"
          >
            Ver a tela depois de assinar
          </Button>
        </Card>
      ) : step.kind === 'done' ? (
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
            {form.kind === 'TERM_SIGN' &&
              step.downloadUrl &&
              (preview ? (
                <Button size="lg" variant="outline" disabled data-testid="form-download-signed">
                  Baixar o termo assinado
                </Button>
              ) : (
                <Button asChild size="lg" variant="outline">
                  <a href={step.downloadUrl} data-testid="form-download-signed">
                    Baixar o termo assinado
                  </a>
                </Button>
              ))}
            {preview && (
              <Button
                variant="ghost"
                onClick={() => {
                  setStep({ kind: 'identify' });
                  setAnswers({});
                  setAccepted(false);
                  setError(null);
                  setFieldErrors({});
                }}
                data-testid="form-preview-restart"
              >
                Recomeçar a pré-visualização
              </Button>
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
              <div className="flex flex-col gap-3">
                <p className="text-muted-foreground text-sm">O termo já está assinado.</p>
                {step.downloadUrl && (
                  <Button asChild size="lg" variant="outline">
                    <a href={step.downloadUrl} data-testid="form-download-signed">
                      Baixar o termo assinado
                    </a>
                  </Button>
                )}
              </div>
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
                {identityHint && (
                  <div
                    className="flex flex-col gap-2 rounded-lg bg-muted/60 p-3 text-sm"
                    data-testid="form-preview-hint"
                  >
                    <span>{identityHint}</span>
                    {onFillSample && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                          const sample = onFillSample();

                          setCpf(sample.cpf);
                          setBirthDate(sample.birthDate);
                        }}
                        data-testid="form-preview-sample"
                      >
                        Usar dados de exemplo
                      </Button>
                    )}
                  </div>
                )}
                {error && (
                  <p className="font-medium text-destructive" role="alert" data-testid="form-error">
                    {error}
                  </p>
                )}
                <Button type="submit" size="lg" loading={verifying} data-testid="form-verify">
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

                {error && (
                  <p className="font-medium text-destructive" role="alert" data-testid="form-error">
                    {error}
                  </p>
                )}

                <Button type="submit" size="lg" loading={submitting || redirecting} data-testid="form-submit">
                  {form.kind === 'TERM_SIGN' ? 'Continuar para assinar' : 'Enviar'}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}
    </Shell>
  );
};

export const Shell = ({
  title,
  children,
  preview = false,
}: {
  title: string;
  children: React.ReactNode;
  preview?: boolean;
}) => (
  <div className="-mx-4 -my-12 min-h-screen text-foreground md:-mx-12 md:-my-12 lg:-mx-24 lg:-my-24">
    {preview && (
      // Fixa no topo (a página rola dentro do iframe); o espaço embaixo guarda o lugar dela.
      <>
        <div
          className="fixed inset-x-0 top-0 z-50 bg-warning px-4 py-2 text-center font-semibold text-sm text-warning-foreground"
          role="status"
          data-testid="form-preview-banner"
        >
          Pré-visualização — nenhuma resposta é gravada
        </div>
        <div className="h-9" aria-hidden />
      </>
    )}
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
