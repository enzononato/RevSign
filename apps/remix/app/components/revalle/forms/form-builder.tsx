import { defaultFormEmailCode } from '@documenso/lib/revalle/forms/email-code';
import { type FormPreviewData, toFormPreviewData } from '@documenso/lib/revalle/forms/preview';
import { parseCpfList } from '@documenso/lib/revalle/forms/rules';
import {
  REVALLE_FORM_KIND_LABELS,
  REVALLE_FORM_QUESTION_TYPE_LABELS,
  REVALLE_FORM_QUESTION_TYPES,
  type RevalleFormAudience,
  type RevalleFormKind,
  type RevalleFormQuestion,
  type RevalleFormQuestionType,
  ZRevalleFormDefinition,
} from '@documenso/lib/revalle/forms/types';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Switch } from '@documenso/ui/primitives/switch';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { Trans, useLingui } from '@lingui/react/macro';
import { ArrowDownIcon, ArrowUpIcon, EyeIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { errorMessage, formatCount, PageCard } from '~/components/revalle/collaborator-contract-page/contract-ui';

import { FormPreviewDialog } from './form-preview-dialog';
import { FORM_TRACKING_HINT, FormTrackingTeamsPicker } from './form-tracking-teams';
import { FORMS_PATH, formPath } from './forms-ui';

// REVALLE (v.57): o construtor de formulários (criar e editar). Com respostas, o tipo, o texto do termo e as perguntas
// ficam travados (o servidor confere de novo); título, apresentação, público e prazo continuam editáveis.

const KINDS: RevalleFormKind[] = ['FORM', 'TERM_ACCEPT', 'TERM_SIGN'];

const KIND_HINTS: Record<RevalleFormKind, string> = {
  FORM: 'Perguntas e respostas. A pessoa confirma CPF e data de nascimento e responde.',
  TERM_ACCEPT: 'Um texto para ler e marcar "li e concordo" (com perguntas, se quiser).',
  TERM_SIGN: 'Um texto que a pessoa assina com a assinatura do RevSign, na mesma visita.',
};

type DraftQuestion = RevalleFormQuestion & { optionsText: string };

const newQuestionId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const toDraftQuestion = (question: RevalleFormQuestion): DraftQuestion => ({
  ...question,
  optionsText: (question.options ?? []).join('\n'),
});

const needsOptions = (type: RevalleFormQuestionType) => type === 'SINGLE' || type === 'MULTI';

/** "2026-12-30T18:00" no fuso do navegador, para o campo de data e hora. */
const toLocalInput = (value: Date | string | null | undefined) => {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export type FormBuilderInitial = {
  id: string;
  kind: RevalleFormKind;
  title: string;
  intro: string;
  termText: string | null;
  questions: RevalleFormQuestion[];
  audience: RevalleFormAudience;
  closesAt: Date | string | null;
  emailCode: boolean;
  responseCount: number;
  /** v.63: os times que acompanham. */
  trackingTeams?: Array<{ id: string; name: string }>;
};

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h2 className="font-bold font-display text-lg tracking-[-0.01em]">{children}</h2>
);

const ValuePicker = ({
  label,
  values,
  selected,
  onChange,
  testId,
}: {
  label: string;
  values: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  testId: string;
}) => {
  const { t } = useLingui();
  const [filter, setFilter] = useState('');
  const shown = values.filter((value) => value.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (value: string) =>
    onChange(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid={testId}>
      <span className="font-semibold text-sm">
        {label} {selected.length > 0 && <span className="text-muted-foreground">({selected.length})</span>}
      </span>
      <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t`Filtrar`} />
      <div className="max-h-52 overflow-y-auto rounded-lg border p-2">
        {shown.length === 0 && (
          <p className="p-1 text-muted-foreground text-sm">
            <Trans>Nada encontrado.</Trans>
          </p>
        )}
        {shown.map((value) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted"
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-[hsl(var(--primary))]"
              checked={selected.includes(value)}
              onChange={() => toggle(value)}
            />
            <span className="min-w-0 break-words">{value}</span>
          </label>
        ))}
      </div>
    </div>
  );
};

export const FormBuilder = ({ initial }: { initial?: FormBuilderInitial }) => {
  const { t } = useLingui();
  const navigate = useNavigate();
  const utils = trpc.useUtils();

  const locked = (initial?.responseCount ?? 0) > 0;

  const [kind, setKind] = useState<RevalleFormKind>(initial?.kind ?? 'FORM');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [intro, setIntro] = useState(initial?.intro ?? '');
  const [termText, setTermText] = useState(initial?.termText ?? '');
  const [questions, setQuestions] = useState<DraftQuestion[]>(() => (initial?.questions ?? []).map(toDraftQuestion));
  const [audienceMode, setAudienceMode] = useState<RevalleFormAudience['mode']>(initial?.audience.mode ?? 'ALL');
  const [units, setUnits] = useState<string[]>(initial?.audience.mode === 'FILTER' ? initial.audience.units : []);
  const [sectors, setSectors] = useState<string[]>(initial?.audience.mode === 'FILTER' ? initial.audience.sectors : []);
  const [cpfText, setCpfText] = useState(initial?.audience.mode === 'CPFS' ? initial.audience.cpfs.join('\n') : '');
  const [closesAt, setClosesAt] = useState(toLocalInput(initial?.closesAt));
  // v.60: sem escolha no formulário novo, o padrão do tipo (ligado nos termos).
  const [emailCodeChoice, setEmailCodeChoice] = useState<boolean | null>(initial ? initial.emailCode : null);
  const emailCode = emailCodeChoice ?? defaultFormEmailCode(kind);
  const [error, setError] = useState<string | null>(null);
  // v.63: "Times que acompanham" (os ids dos times padrão marcados).
  const [trackingTeamIds, setTrackingTeamIds] = useState<string[]>(
    () => initial?.trackingTeams?.map((team) => team.id) ?? [],
  );

  // v.58 (LGPD): a lista de CPFs é só do admin (a que um admin já pôs continua visível para quem edita).
  const { data: me } = trpc.revalle.forms.me.useQuery(undefined, { refetchOnWindowFocus: false });
  const canUseCpfList = me?.isAdmin === true || initial?.audience.mode === 'CPFS';

  const { data: options, isError: optionsError } = trpc.revalle.forms.options.useQuery(undefined, {
    refetchOnWindowFocus: false,
    retry: false,
  });
  const teamOptions = trpc.revalle.forms.teamOptions.useQuery(undefined, { refetchOnWindowFocus: false });
  const { mutateAsync: save, isPending: isSaving } = trpc.revalle.forms.save.useMutation();

  const parsedCpfs = useMemo(() => parseCpfList(cpfText), [cpfText]);

  const updateQuestion = (index: number, patch: Partial<DraftQuestion>) =>
    setQuestions((current) => current.map((question, i) => (i === index ? { ...question, ...patch } : question)));

  const moveQuestion = (index: number, delta: number) =>
    setQuestions((current) => {
      const next = [...current];
      const target = index + delta;

      if (target < 0 || target >= next.length) {
        return current;
      }

      [next[index], next[target]] = [next[target], next[index]];

      return next;
    });

  const addQuestion = () =>
    setQuestions((current) => [
      ...current,
      { id: newQuestionId(), label: '', type: 'SHORT_TEXT', required: true, optionsText: '' },
    ]);

  const buildAudience = (): RevalleFormAudience => {
    if (audienceMode === 'FILTER') {
      return { mode: 'FILTER', units, sectors };
    }

    if (audienceMode === 'CPFS') {
      return { mode: 'CPFS', cpfs: parsedCpfs.cpfs };
    }

    return { mode: 'ALL' };
  };

  // O que a pessoa vê (o mesmo para salvar e para a pré-visualização).
  const buildContent = () => ({
    kind,
    emailCode,
    title,
    intro,
    termText: kind === 'FORM' ? null : termText,
    questions:
      kind === 'TERM_SIGN'
        ? []
        : questions.map(({ optionsText, ...question }) => ({
            ...question,
            options: needsOptions(question.type)
              ? optionsText
                  .split('\n')
                  .map((option) => option.trim())
                  .filter(Boolean)
              : undefined,
          })),
  });

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewForm, setPreviewForm] = useState<FormPreviewData | null>(null);

  const openPreview = () => {
    setPreviewForm(toFormPreviewData(buildContent()));
    setPreviewOpen(true);
  };

  const onSave = async () => {
    setError(null);

    if (audienceMode === 'CPFS' && parsedCpfs.invalid.length > 0) {
      setError(t`Há CPFs inválidos na lista. Corrija ou apague antes de salvar.`);

      return;
    }

    const definition = {
      ...buildContent(),
      audience: buildAudience(),
      closesAt: closesAt ? new Date(closesAt) : null,
    };

    const parsed = ZRevalleFormDefinition.safeParse(definition);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t`Confira os campos.`);

      return;
    }

    if (parsed.data.closesAt && parsed.data.closesAt.getTime() <= Date.now() && !initial) {
      setError(t`O prazo precisa ser no futuro.`);

      return;
    }

    try {
      // v.63: os times só vão quando a lista carregou (sem ela, ficam como estão).
      const saved = await save({
        id: initial?.id,
        definition: parsed.data,
        ...(teamOptions.data ? { trackingTeamIds } : {}),
      });

      await utils.revalle.forms.invalidate();
      await navigate(formPath(saved.id));
    } catch (err) {
      setError(errorMessage(err, t`Não foi possível salvar. Tente de novo.`));
    }
  };

  return (
    <div className="mt-6 flex flex-col gap-5" data-testid="form-builder">
      {locked && (
        <p className="rounded-lg border border-warning/40 bg-warning-bg/60 p-3 text-sm" role="note">
          <Trans>
            Este formulário já tem respostas: o tipo, o texto do termo e as perguntas não mudam mais. Título,
            apresentação, público e prazo ainda podem ser editados.
          </Trans>
        </p>
      )}

      <PageCard>
        <SectionTitle>
          <Trans>Tipo</Trans>
        </SectionTitle>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          {KINDS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              disabled={locked && kind !== value}
              onClick={() => setKind(value)}
              className={cn(
                'flex flex-col gap-1 rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50',
                kind === value ? 'border-primary bg-primary/5 ring-2 ring-primary/30' : 'hover:bg-muted',
              )}
              data-testid={`form-kind-${value}`}
            >
              <span className="font-semibold">{REVALLE_FORM_KIND_LABELS[value]}</span>
              <span className="text-muted-foreground text-xs">{KIND_HINTS[value]}</span>
            </button>
          ))}
        </div>
      </PageCard>

      <PageCard className="flex flex-col gap-4">
        <SectionTitle>
          <Trans>Conteúdo</Trans>
        </SectionTitle>
        <div className="flex flex-col gap-2">
          <Label htmlFor="form-title" className="font-semibold">
            <Trans>Título</Trans>
          </Label>
          <Input id="form-title" value={title} maxLength={150} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="form-intro" className="font-semibold">
            <Trans>Apresentação (opcional)</Trans>
          </Label>
          <Textarea
            id="form-intro"
            rows={3}
            value={intro}
            maxLength={5000}
            onChange={(event) => setIntro(event.target.value)}
          />
        </div>
        {kind !== 'FORM' && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="form-term" className="font-semibold">
              <Trans>Texto do termo</Trans>
            </Label>
            <Textarea
              id="form-term"
              rows={10}
              value={termText}
              maxLength={20000}
              disabled={locked}
              onChange={(event) => setTermText(event.target.value)}
            />
            {kind === 'TERM_SIGN' && (
              <p className="text-muted-foreground text-xs">
                <Trans>
                  O RevSign gera um PDF com este texto e os dados da pessoa (nome, CPF, cargo, setor e unidade). A
                  pessoa assina na mesma visita e recebe o código e a cópia assinada no e-mail dela.
                </Trans>
              </p>
            )}
          </div>
        )}
      </PageCard>

      {kind !== 'TERM_SIGN' && (
        <PageCard className="flex flex-col gap-4" testId="form-questions">
          <div className="flex items-center justify-between gap-3">
            <SectionTitle>
              {kind === 'FORM' ? <Trans>Perguntas</Trans> : <Trans>Perguntas (opcional)</Trans>}
            </SectionTitle>
            <Button type="button" variant="outline" size="sm" onClick={addQuestion} disabled={locked}>
              <PlusIcon className="mr-1 h-4 w-4" />
              <Trans>Pergunta</Trans>
            </Button>
          </div>

          {questions.length === 0 && (
            <p className="text-muted-foreground text-sm">
              <Trans>Nenhuma pergunta ainda.</Trans>
            </p>
          )}

          {questions.map((question, index) => (
            <fieldset
              key={question.id}
              className="flex flex-col gap-3 rounded-lg border p-3"
              disabled={locked}
              data-testid="form-question"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-muted-foreground text-sm">
                  <Trans>Pergunta</Trans> {index + 1}
                </span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t`Subir`}
                    onClick={() => moveQuestion(index, -1)}
                  >
                    <ArrowUpIcon className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t`Descer`}
                    onClick={() => moveQuestion(index, 1)}
                  >
                    <ArrowDownIcon className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t`Apagar pergunta`}
                    onClick={() => setQuestions((current) => current.filter((_, i) => i !== index))}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <Input
                aria-label={t`Texto da pergunta`}
                placeholder={t`Texto da pergunta`}
                value={question.label}
                maxLength={300}
                onChange={(event) => updateQuestion(index, { label: event.target.value })}
              />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Select
                  value={question.type}
                  onValueChange={(value) => updateQuestion(index, { type: value as RevalleFormQuestionType })}
                  disabled={locked}
                >
                  <SelectTrigger className="sm:w-60" aria-label={t`Tipo de resposta`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REVALLE_FORM_QUESTION_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {REVALLE_FORM_QUESTION_TYPE_LABELS[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Switch
                    checked={question.required}
                    onCheckedChange={(checked) => updateQuestion(index, { required: checked })}
                  />
                  <Trans>Obrigatória</Trans>
                </label>
              </div>
              {needsOptions(question.type) && (
                <Textarea
                  rows={4}
                  aria-label={t`Opções, uma por linha`}
                  placeholder={t`Opções, uma por linha`}
                  value={question.optionsText}
                  onChange={(event) => updateQuestion(index, { optionsText: event.target.value })}
                />
              )}
            </fieldset>
          ))}
        </PageCard>
      )}

      <PageCard className="flex flex-col gap-4" testId="form-audience">
        <SectionTitle>
          <Trans>Quem responde</Trans>
        </SectionTitle>
        <p className="text-muted-foreground text-sm">
          <Trans>
            A pessoa entra pelo link com CPF e data de nascimento, conferidos na base do RH. Só quem está ativo e no
            público consegue responder, uma vez por CPF.
          </Trans>
        </p>
        <div className={cn('grid gap-2', canUseCpfList ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          {(
            [
              ['ALL', t`Todos os ativos`],
              ['FILTER', t`Unidades e setores`],
              ['CPFS', t`Lista de CPFs`],
            ] as const
          )
            .filter(([mode]) => mode !== 'CPFS' || canUseCpfList)
            .map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={audienceMode === mode}
                onClick={() => setAudienceMode(mode)}
                className={cn(
                  'rounded-lg border p-3 text-left font-semibold text-sm transition',
                  audienceMode === mode ? 'border-primary bg-primary/5 ring-2 ring-primary/30' : 'hover:bg-muted',
                )}
                data-testid={`form-audience-${mode}`}
              >
                {label}
              </button>
            ))}
        </div>

        {audienceMode === 'ALL' && options && (
          <p className="text-sm">
            <Trans>Ativos na base do RH hoje:</Trans> <strong>{formatCount(options.activeCount)}</strong>
          </p>
        )}

        {audienceMode === 'FILTER' &&
          (options ? (
            <div className="grid gap-4 md:grid-cols-2">
              <ValuePicker
                label={t`Unidades`}
                values={options.units}
                selected={units}
                onChange={setUnits}
                testId="form-audience-units"
              />
              <ValuePicker
                label={t`Setores`}
                values={options.sectors}
                selected={sectors}
                onChange={setSectors}
                testId="form-audience-sectors"
              />
              <p className="text-muted-foreground text-xs md:col-span-2">
                <Trans>Com unidades e setores marcados, responde quem está numa das unidades e num dos setores.</Trans>
              </p>
            </div>
          ) : optionsError ? (
            <p className="text-destructive text-sm" role="alert">
              <Trans>A base do RH não respondeu agora. Use a lista de CPFs ou tente de novo mais tarde.</Trans>
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">
              <Trans>Carregando unidades e setores...</Trans>
            </p>
          ))}

        {audienceMode === 'CPFS' && (
          <div className="flex flex-col gap-2">
            <Textarea
              rows={6}
              aria-label={t`CPFs, um por linha`}
              placeholder={t`Cole os CPFs, um por linha (com ou sem pontos)`}
              value={cpfText}
              onChange={(event) => setCpfText(event.target.value)}
              data-testid="form-audience-cpfs"
            />
            <p className="text-sm">
              <Trans>CPFs válidos:</Trans> <strong>{formatCount(parsedCpfs.cpfs.length)}</strong>
              {parsedCpfs.invalid.length > 0 && (
                <span className="ml-3 text-destructive">
                  <Trans>Inválidos:</Trans> {parsedCpfs.invalid.slice(0, 5).join(', ')}
                  {parsedCpfs.invalid.length > 5 && '...'}
                </span>
              )}
            </p>
          </div>
        )}
      </PageCard>

      {/* REVALLE (v.60): o código no e-mail pessoal (padrão ligado nos termos). */}
      <PageCard className="flex flex-col gap-2">
        <SectionTitle>
          <Trans>Confirmação por e-mail</Trans>
        </SectionTitle>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-[hsl(var(--primary))]"
            checked={emailCode}
            onChange={(event) => setEmailCodeChoice(event.target.checked)}
            data-testid="form-email-code"
          />
          <span className="flex flex-col gap-1">
            <span className="font-semibold">
              <Trans>Pedir um código no e-mail pessoal depois do CPF e da data de nascimento</Trans>
            </span>
            <span className="text-muted-foreground text-sm">
              <Trans>
                A pessoa confirma o e-mail do Sólides (aparece mascarado) ou informa outro, e digita o código de 6
                dígitos que chega lá. CPF e data de nascimento não são segredo: o código mostra que é ela. Quem informa
                outro e-mail responde na hora, com a marca "e-mail informado pela pessoa" e um aviso ao e-mail do
                Sólides. Recomendado nos termos.
              </Trans>
            </span>
          </span>
        </label>
      </PageCard>

      <PageCard className="flex flex-col gap-2">
        <SectionTitle>
          <Trans>Prazo (opcional)</Trans>
        </SectionTitle>
        <p className="text-muted-foreground text-sm">
          <Trans>Depois do prazo o link para de aceitar respostas. Também dá para encerrar e reabrir à mão.</Trans>
        </p>
        <Input
          type="datetime-local"
          className="sm:w-64"
          value={closesAt}
          onChange={(event) => setClosesAt(event.target.value)}
          aria-label={t`Prazo`}
          data-testid="form-closes-at"
        />
      </PageCard>

      {/* REVALLE (v.63): times que acompanham (só para ler, nas revendas de cada pessoa no time). */}
      <PageCard className="flex flex-col gap-3" testId="form-tracking-teams-field">
        <SectionTitle>
          <Trans>Times que acompanham (opcional)</Trans>
        </SectionTitle>
        <p className="text-muted-foreground text-sm">{FORM_TRACKING_HINT}</p>
        {teamOptions.data ? (
          <FormTrackingTeamsPicker
            options={teamOptions.data}
            selected={trackingTeamIds}
            onChange={setTrackingTeamIds}
          />
        ) : teamOptions.isError ? (
          <p className="text-destructive text-sm" role="alert">
            <Trans>Não foi possível carregar os times. Dá para escolher depois, na página do formulário.</Trans>
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">
            <Trans>Carregando os times...</Trans>
          </p>
        )}
      </PageCard>

      {error && (
        <p className="font-medium text-destructive" role="alert" data-testid="form-builder-error">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="outline" asChild>
          <Link to={initial ? formPath(initial.id) : FORMS_PATH}>
            <Trans>Cancelar</Trans>
          </Link>
        </Button>
        <Button variant="outline" onClick={openPreview} data-testid="form-preview">
          <EyeIcon className="mr-2 h-4 w-4" />
          <Trans>Pré-visualizar</Trans>
        </Button>
        <Button onClick={() => void onSave()} loading={isSaving} data-testid="form-save">
          {initial ? <Trans>Salvar alterações</Trans> : <Trans>Criar formulário</Trans>}
        </Button>
      </div>

      {previewForm && <FormPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} form={previewForm} />}
    </div>
  );
};
