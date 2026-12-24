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
import { CheckCircle2Icon, MailIcon, TriangleAlertIcon } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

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
  /**
   * v.60: o código no e-mail pessoal. `ask`: "é o seu e-mail?"; `type`: digitar o e-mail; `code`: digitar o código.
   * `resendAt`: quando dá para pedir outro (ms).
   */
  | {
      kind: 'email';
      pass: string;
      person: Person;
      maskedEmail: string | null;
      mode: 'ask' | 'type' | 'code';
      sentTo: string | null;
      /** A última escolha (o "Reenviar" repete ela). */
      choice: PublicFormEmailChoice | null;
      resendAt: number;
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
  emailCode: boolean;
};

export type PublicFormIdentityResult =
  | { status: 'OK'; pass: string; person: Person }
  | (Omit<Extract<Step, { kind: 'already' }>, 'kind'> & { status: 'ALREADY' });

export type PublicFormVerifyResult =
  | PublicFormIdentityResult
  | { status: 'EMAIL'; pass: string; person: Person; maskedEmail: string | null };

export type PublicFormEmailChoice = { target: 'SOLIDES' } | { target: 'OTHER'; email: string };

export type PublicFormApi = {
  verify: (input: { cpf: string; birthDate: string }) => Promise<PublicFormVerifyResult>;
  sendCode: (input: {
    pass: string;
    choice: PublicFormEmailChoice;
  }) => Promise<{ sentTo: string; resendInSeconds: number }>;
  confirmCode: (input: { pass: string; otp: string }) => Promise<PublicFormIdentityResult>;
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
  codeHint,
}: {
  form: PublicFormData;
  api: PublicFormApi;
  initialStep?: Step;
  preview?: boolean;
  /** Pré-visualização: o texto de ajuda da conferência e o botão "Usar dados de exemplo". */
  identityHint?: string;
  onFillSample?: () => { cpf: string; birthDate: string };
  /** Pré-visualização: a ajuda do passo do código. */
  codeHint?: string;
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
  const [typedEmail, setTypedEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const isTerm = form.kind !== 'FORM';
  const waitingCode = step.kind === 'email' && step.mode === 'code';

  // O relógio do "Reenviar em N s".
  useEffect(() => {
    if (!waitingCode) {
      return;
    }

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [waitingCode]);

  const goIdentity = (result: PublicFormIdentityResult) => {
    if (result.status === 'OK') {
      setStep({ kind: 'answer', pass: result.pass, person: result.person });
    } else {
      setStep({ kind: 'already', ...result });
    }
  };

  const onSendCode = async (choice: PublicFormEmailChoice) => {
    if (step.kind !== 'email') {
      return;
    }

    setError(null);
    setSending(true);

    try {
      const sent = await api.sendCode({ pass: step.pass, choice });

      setOtp('');
      setStep({
        ...step,
        mode: 'code',
        sentTo: sent.sentTo,
        choice,
        resendAt: Date.now() + sent.resendInSeconds * 1000,
      });
      setNow(Date.now());
    } catch (err) {
      setError(errorText(err, 'Não foi possível enviar o código. Tente de novo.'));
    } finally {
      setSending(false);
    }
  };

  const onConfirmCode = async (event: FormEvent) => {
    event.preventDefault();

    if (step.kind !== 'email') {
      return;
    }

    setError(null);
    setConfirming(true);

    try {
      goIdentity(await api.confirmCode({ pass: step.pass, otp }));
    } catch (err) {
      setError(errorText(err, 'Não foi possível conferir o código. Tente de novo.'));
    } finally {
      setConfirming(false);
    }
  };

  const onVerify = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    setVerifying(true);

    try {
      const result = await api.verify({ cpf, birthDate });

      if (result.status === 'EMAIL') {
        setStep({
          kind: 'email',
          pass: result.pass,
          person: result.person,
          maskedEmail: result.maskedEmail,
          mode: result.maskedEmail ? 'ask' : 'type',
          sentTo: null,
          choice: null,
          resendAt: 0,
        });
      } else {
        goIdentity(result);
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
                  setTypedEmail('');
                  setOtp('');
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

          {step.kind === 'email' && (
            <EmailCodeCard
              step={step}
              typedEmail={typedEmail}
              onTypedEmail={setTypedEmail}
              otp={otp}
              onOtp={setOtp}
              resendIn={Math.max(0, Math.ceil((step.resendAt - now) / 1000))}
              sending={sending}
              confirming={confirming}
              error={error}
              hint={codeHint}
              onMode={(mode) => {
                setError(null);
                setStep({ ...step, mode });
              }}
              onSend={(choice) => void onSendCode(choice)}
              onConfirm={(event) => void onConfirmCode(event)}
            />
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

type EmailStep = Extract<Step, { kind: 'email' }>;

/** v.60: "é o seu e-mail?", digitar o e-mail e digitar o código. */
const EmailCodeCard = ({
  step,
  typedEmail,
  onTypedEmail,
  otp,
  onOtp,
  resendIn,
  sending,
  confirming,
  error,
  hint,
  onMode,
  onSend,
  onConfirm,
}: {
  step: EmailStep;
  typedEmail: string;
  onTypedEmail: (value: string) => void;
  otp: string;
  onOtp: (value: string) => void;
  resendIn: number;
  sending: boolean;
  confirming: boolean;
  error: string | null;
  hint?: string;
  onMode: (mode: EmailStep['mode']) => void;
  onSend: (choice: PublicFormEmailChoice) => void;
  onConfirm: (event: FormEvent) => void;
}) => {
  const errorLine = error && (
    <p className="font-medium text-destructive" role="alert" data-testid="form-error">
      {error}
    </p>
  );
  const hintLine = hint && (
    <p className="rounded-lg bg-muted/60 p-3 text-sm" data-testid="form-preview-code-hint">
      {hint}
    </p>
  );

  return (
    <Card testId="form-email" className="flex flex-col gap-4">
      <PersonLine person={step.person} />

      {step.mode === 'ask' && (
        <>
          <div className="flex flex-col gap-2">
            <h2 className="font-bold font-display text-lg">Confirme que é você</h2>
            <p>Vamos mandar um código de 6 números para o seu e-mail pessoal do cadastro do RH:</p>
            <p
              className="flex items-center gap-2 break-all rounded-lg border p-3 font-mono font-semibold"
              data-testid="form-masked-email"
            >
              <MailIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              {step.maskedEmail}
            </p>
            <p className="font-semibold">Este e-mail é seu?</p>
          </div>
          {errorLine}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              size="lg"
              className="sm:flex-1"
              loading={sending}
              onClick={() => onSend({ target: 'SOLIDES' })}
              data-testid="form-email-mine"
            >
              Sim, é meu
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="sm:flex-1"
              disabled={sending}
              onClick={() => onMode('type')}
              data-testid="form-email-not-mine"
            >
              Não é meu e-mail
            </Button>
          </div>
        </>
      )}

      {step.mode === 'type' && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSend({ target: 'OTHER', email: typedEmail });
          }}
        >
          <h2 className="font-bold font-display text-lg">Informe o seu e-mail pessoal</h2>
          <label className="flex flex-col gap-2 font-semibold text-sm">
            E-mail
            <Input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="voce@exemplo.com"
              value={typedEmail}
              onChange={(event) => onTypedEmail(event.target.value)}
              required
              data-testid="form-email-input"
            />
          </label>
          <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm" data-testid="form-email-warning">
            {step.maskedEmail
              ? `Este e-mail fica registrado como informado por você (não confirmado pelo RH), e o e-mail do cadastro (${step.maskedEmail}) recebe um aviso.`
              : 'Não há e-mail pessoal no seu cadastro do RH. O e-mail que você informar fica registrado como informado por você, para o RH atualizar.'}
          </p>
          {errorLine}
          <Button type="submit" size="lg" loading={sending} data-testid="form-email-send">
            Enviar o código
          </Button>
          {step.maskedEmail && (
            <Button type="button" variant="ghost" onClick={() => onMode('ask')}>
              Voltar
            </Button>
          )}
        </form>
      )}

      {step.mode === 'code' && (
        <form className="flex flex-col gap-4" onSubmit={onConfirm}>
          <h2 className="font-bold font-display text-lg">Digite o código</h2>
          <p>
            Enviamos um código de 6 números para
            <strong className="my-1 block break-all font-mono" data-testid="form-email-sent-to">
              {step.sentTo}
            </strong>
            Ele vale por 10 minutos. Confira também o spam.
          </p>
          {hintLine}
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            maxLength={7}
            className="h-14 text-center font-mono text-2xl tracking-[0.4em] sm:w-56"
            value={otp}
            onChange={(event) => onOtp(event.target.value.replace(/[^\d ]/g, ''))}
            required
            aria-label="Código de 6 números"
            data-testid="form-email-code-input"
          />
          {errorLine}
          <Button type="submit" size="lg" loading={confirming} data-testid="form-email-confirm">
            Confirmar
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={resendIn > 0 || sending || !step.choice}
              onClick={() => step.choice && onSend(step.choice)}
              data-testid="form-email-resend"
            >
              {resendIn > 0 ? `Reenviar em ${resendIn} s` : 'Reenviar o código'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onMode('type')} data-testid="form-email-other">
              Usar outro e-mail
            </Button>
          </div>
        </form>
      )}

      <p className="text-muted-foreground text-xs">
        Responder no lugar de outra pessoa não é permitido: o e-mail, a data e o endereço de acesso ficam registrados.
      </p>
    </Card>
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
