import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { AppError } from '@documenso/lib/errors/app-error';
import { findMissingSignaturesPerItem, getRevalleSignerLabel } from '@documenso/lib/revalle/signature-only'; // REVALLE:
import { extractDocumentAuthMethods } from '@documenso/lib/utils/document-auth';
import { hasOverlappingFields } from '@documenso/lib/utils/fields-overlap';
import { getRecipientsWithMissingFields } from '@documenso/lib/utils/recipients';
import { zEmail } from '@documenso/lib/utils/zod';
import { trpc, trpc as trpcReact } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@documenso/ui/primitives/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { RadioGroup, RadioGroupItem } from '@documenso/ui/primitives/radio-group'; // REVALLE:
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { SpinnerBox } from '@documenso/ui/primitives/spinner';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import { DocumentDistributionMethod, DocumentStatus, EnvelopeType } from '@prisma/client';
import { AlertTriangleIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { match } from 'ts-pattern';
import * as z from 'zod';
import { InvoiceAccountPanel } from '~/components/revalle/invoice/invoice-account-panel'; // REVALLE:
import { flushInvoiceDescriptionSaves } from '~/components/revalle/invoice/invoice-description-field'; // REVALLE: v.50
import { flushTextBoxSaves } from '~/components/revalle/text-box/use-text-boxes'; // REVALLE: v.50
import { getDistributeErrorMessage } from '~/utils/toast-error-messages';

export type EnvelopeDistributeDialogProps = {
  onDistribute?: () => Promise<void>;
  documentRootPath: string;
  trigger?: React.ReactNode;
};

export const ZEnvelopeDistributeFormSchema = z.object({
  meta: z.object({
    emailId: z.string().nullable(),
    emailReplyTo: z.preprocess((val) => (val === '' ? undefined : val), zEmail().optional()),
    subject: z.string(),
    message: z.string(),
    distributionMethod: z.nativeEnum(DocumentDistributionMethod).optional().default(DocumentDistributionMethod.EMAIL),
  }),
});

export type TEnvelopeDistributeFormSchema = z.infer<typeof ZEnvelopeDistributeFormSchema>;

export const EnvelopeDistributeDialog = ({
  trigger,
  documentRootPath,
  onDistribute,
}: EnvelopeDistributeDialogProps) => {
  const organisation = useCurrentOrganisation();

  const { envelope, syncEnvelope, isAutosaving, autosaveError } = useCurrentEnvelopeEditor();

  const { toast } = useToast();
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const analytics = useAnalytics();

  const [isOpen, setIsOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isInvoiceReady, setIsInvoiceReady] = useState(false); // REVALLE: NF só sai com a conta escolhida

  const { mutateAsync: distributeEnvelope } = trpcReact.envelope.distribute.useMutation();

  const form = useForm<TEnvelopeDistributeFormSchema>({
    defaultValues: {
      meta: {
        emailId: envelope.documentMeta?.emailId ?? null,
        emailReplyTo: envelope.documentMeta?.emailReplyTo || undefined,
        subject: envelope.documentMeta?.subject ?? '',
        message: envelope.documentMeta?.message ?? '',
        distributionMethod: envelope.documentMeta?.distributionMethod || DocumentDistributionMethod.EMAIL,
      },
    },
    resolver: zodResolver(ZEnvelopeDistributeFormSchema),
  });

  const {
    handleSubmit,
    setValue,
    watch,
    formState: { isSubmitting },
  } = form;

  const { data: emailData, isLoading: isLoadingEmails } = trpc.enterprise.organisation.email.find.useQuery(
    {
      organisationId: organisation.id,
      perPage: 100,
    },
    {
      ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
    },
  );

  const emails = emailData?.data || [];

  const distributionMethod = watch('meta.distributionMethod');

  const recipientsWithIndex = useMemo(
    () =>
      envelope.recipients.map((recipient, index) => ({
        ...recipient,
        index,
      })),
    [envelope.recipients],
  );

  const recipientsMissingSignatureFields = useMemo(
    () => getRecipientsWithMissingFields(recipientsWithIndex, envelope.fields),
    [recipientsWithIndex, envelope.fields],
  );

  // REVALLE: cada SIGNER precisa de assinatura em CADA documento do envelope (o servidor confere de novo no envio).
  const revalleMissingSignaturesPerItem = useMemo(
    () =>
      findMissingSignaturesPerItem(
        recipientsWithIndex,
        [...envelope.envelopeItems].sort((a, b) => a.order - b.order),
        envelope.fields,
      ),
    [recipientsWithIndex, envelope.envelopeItems, envelope.fields],
  );

  /**
   * List of recipients who must have an email due to having auth enabled.
   */
  const recipientsMissingRequiredEmail = useMemo(() => {
    return recipientsWithIndex.filter((recipient) => {
      const auth = extractDocumentAuthMethods({
        documentAuth: envelope.authOptions,
        recipientAuth: recipient.authOptions,
      });

      return (auth.recipientAccessAuthRequired || auth.recipientActionAuthRequired) && !recipient.email;
    });
  }, [recipientsWithIndex, envelope.authOptions]);

  /**
   * Whether any fields significantly overlap each other. This is surfaced as a
   * non-blocking warning since overlapping fields still allow sending, but can
   * complicate the signing process or cause fields to behave unexpectedly.
   */
  const hasOverlappingEnvelopeFields = useMemo(
    () =>
      hasOverlappingFields(
        envelope.fields.map((field) => ({
          id: field.id,
          envelopeItemId: field.envelopeItemId,
          page: field.page,
          positionX: Number(field.positionX),
          positionY: Number(field.positionY),
          width: Number(field.width),
          height: Number(field.height),
        })),
      ),
    [envelope.fields],
  );

  const invalidEnvelopeCode = useMemo(() => {
    // REVALLE: a lista por documento já cobre quem não tem assinatura nenhuma, nomeando o documento.
    if (revalleMissingSignaturesPerItem.length > 0) {
      return 'REVALLE_MISSING_SIGNATURES_PER_ITEM';
    }

    if (recipientsMissingSignatureFields.length > 0) {
      return 'MISSING_SIGNATURES';
    }

    if (envelope.recipients.length === 0) {
      return 'MISSING_RECIPIENTS';
    }

    if (recipientsMissingRequiredEmail.length > 0) {
      return 'MISSING_REQUIRED_EMAIL';
    }

    return null;
  }, [
    envelope.recipients,
    recipientsMissingRequiredEmail,
    recipientsMissingSignatureFields,
    revalleMissingSignaturesPerItem,
  ]);

  const onFormSubmit = async ({ meta }: TEnvelopeDistributeFormSchema) => {
    try {
      // REVALLE (v.50): a caixa de texto que acabou de ser escrita ou movida termina de gravar antes do envio.
      await flushTextBoxSaves();
      // REVALLE: v.50, a última digitação da "Descrição da nota" é gravada antes do envio.
      await flushInvoiceDescriptionSaves();

      await distributeEnvelope({ envelopeId: envelope.id, meta });

      await onDistribute?.();

      let redirectPath = `${documentRootPath}/${envelope.id}`;

      // REVALLE (v.54): só "Só gerar os links" abre a tela dos links para copiar. Com "Enviar por e-mail", só envia; os
      // links continuam na página do documento (ícone de copiar de cada destinatário).
      if (meta.distributionMethod === DocumentDistributionMethod.NONE) {
        redirectPath += '?action=view-signing-links';
      }

      await navigate(redirectPath);

      toast({
        title: t`Envelope distributed`,
        description: t`Your envelope has been distributed successfully.`,
        duration: 5000,
      });

      setIsOpen(false);
    } catch (err) {
      const error = AppError.parseError(err);

      analytics.captureException(err, {
        source: 'editor',
        location: 'distribute_document',
        envelopeId: envelope.id,
      });

      const errorMessage = getDistributeErrorMessage(error.code);

      toast({
        title: i18n._(errorMessage.title),
        // REVALLE: a recusa da nota fiscal com e-mail de fora nomeia o e-mail (texto do servidor).
        // REVALLE (v.61): a recusa por falta da forma de pagamento diz o que falta em cada nota.
        description:
          (error.code === 'INVOICE_EXTERNAL_RECIPIENT' || error.code === 'INVOICE_PAYMENT_REQUIRED') && error.message
            ? error.message
            : i18n._(errorMessage.description),
        variant: 'destructive',
        duration: 7500,
      });
    }
  };

  const handleSync = async () => {
    if (isSyncing) {
      return;
    }

    setIsSyncing(true);

    try {
      await syncEnvelope();
    } catch (err) {
      console.error(err);
    }

    setIsSyncing(false);
  };

  useEffect(() => {
    // Default the distribution method tab to the envelope's configured setting.
    if (isOpen && envelope.documentMeta) {
      setValue('meta.distributionMethod', envelope.documentMeta.distributionMethod);
    }

    // Resync the whole envelope if the envelope is mid saving.
    if (isOpen && (isAutosaving || autosaveError)) {
      void handleSync();
    }
  }, [isOpen]);

  if (envelope.status !== DocumentStatus.DRAFT || envelope.type !== EnvelopeType.DOCUMENT) {
    return null;
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>

      {/* REVALLE: com o bloco da nota fiscal, o conteúdo pode passar da altura da tela do celular: rola. */}
      <DialogContent className="max-h-[100dvh] max-w-md overflow-y-auto" hideClose>
        <DialogHeader>
          <DialogTitle>
            <Trans>Send Document</Trans>
          </DialogTitle>

          <DialogDescription>
            <Trans>Recipients will be able to sign the document once sent</Trans>
          </DialogDescription>
        </DialogHeader>

        {!invalidEnvelopeCode || isSyncing ? (
          <Form {...form}>
            <form onSubmit={handleSubmit(onFormSubmit)}>
              <fieldset disabled={isSubmitting}>
                {/* REVALLE: nota fiscal · conta contábil */}
                <InvoiceAccountPanel
                  envelopeId={envelope.id}
                  onReadyChange={setIsInvoiceReady}
                  recipientEmails={envelope.recipients.map((recipient) => recipient.email)}
                />

                {hasOverlappingEnvelopeFields && (
                  <Alert variant="warning" className="mb-4 flex flex-row items-start gap-3">
                    <AlertTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0" />

                    <div className="flex flex-col gap-1">
                      <AlertTitle>
                        <Trans>Overlapping fields detected</Trans>
                      </AlertTitle>
                      <AlertDescription>
                        <Trans>
                          Some fields are placed on top of each other. This may complicate the signing process or cause
                          fields to not work as expected.
                        </Trans>
                      </AlertDescription>
                    </div>
                  </Alert>
                )}

                {/* REVALLE: envio simplificado (17/11/2026): no lugar das abas "E-mail"/"Nenhum" e dos campos "E-mail para
                    resposta", "Assunto" e "Mensagem", só a escolha de como o convite chega. O assunto e o e-mail para
                    resposta têm padrão no servidor; o que já estava gravado no rascunho segue no formulário. */}
                <RadioGroup
                  value={distributionMethod}
                  onValueChange={(value) =>
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    setValue('meta.distributionMethod', value as DocumentDistributionMethod)
                  }
                  aria-label={t`Como enviar`}
                  className="mb-4 gap-3"
                  data-testid="distribution-method"
                >
                  {[
                    {
                      value: DocumentDistributionMethod.EMAIL,
                      title: <Trans>Enviar por e-mail (recomendado)</Trans>,
                      description: <Trans>Cada signatário recebe o próprio e-mail com o próprio link.</Trans>,
                    },
                    {
                      value: DocumentDistributionMethod.NONE,
                      title: <Trans>Só gerar os links</Trans>,
                      description: (
                        <Trans>Nenhum e-mail sai. Você recebe os links para mandar a cada pessoa como quiser.</Trans>
                      ),
                    },
                  ].map((option) => (
                    <div
                      key={option.value}
                      className={cn(
                        'relative flex items-start gap-3 rounded-lg border p-4 transition-colors',
                        distributionMethod === option.value && 'border-primary bg-primary/5',
                      )}
                    >
                      <RadioGroupItem
                        id={`distribution-method-${option.value}`}
                        value={option.value}
                        aria-describedby={`distribution-method-${option.value}-description`}
                        className="mt-0.5"
                        disabled={isSyncing}
                      />

                      <div className="flex min-w-0 flex-col gap-1">
                        {/* O rótulo cobre o cartão inteiro: clicar em qualquer ponto escolhe a opção. */}
                        <label
                          htmlFor={`distribution-method-${option.value}`}
                          className="cursor-pointer font-medium text-foreground text-sm after:absolute after:inset-0"
                        >
                          {option.title}
                        </label>

                        <p
                          id={`distribution-method-${option.value}-description`}
                          className="text-muted-foreground text-xs"
                        >
                          {option.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </RadioGroup>

                {isSyncing && <SpinnerBox spinnerProps={{ size: 'sm' }} className="mb-4 h-24" />}

                {!isSyncing &&
                  distributionMethod === DocumentDistributionMethod.EMAIL &&
                  organisation.organisationClaim.flags.emailDomains && (
                    <FormField
                      control={form.control}
                      name="meta.emailId"
                      render={({ field }) => (
                        <FormItem className="mb-4">
                          <FormLabel>
                            <Trans>Email Sender</Trans>
                          </FormLabel>
                          <FormControl>
                            <Select
                              {...field}
                              value={field.value === null ? '-1' : field.value}
                              onValueChange={(value) => field.onChange(value === '-1' ? null : value)}
                            >
                              <SelectTrigger loading={isLoadingEmails} className="bg-background">
                                <SelectValue />
                              </SelectTrigger>

                              <SelectContent>
                                {emails.map((email) => (
                                  <SelectItem key={email.id} value={email.id}>
                                    {email.email}
                                  </SelectItem>
                                ))}

                                {/* REVALLE: remetente padrão do sistema */}
                                <SelectItem value={'-1'}>RevSign</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormControl>

                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}

                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="secondary" disabled={isSubmitting}>
                      <Trans>Cancel</Trans>
                    </Button>
                  </DialogClose>

                  <Button
                    loading={isSubmitting}
                    // REVALLE: nota fiscal sem conta contábil não envia (`!isInvoiceReady`).
                    disabled={isSyncing || !isInvoiceReady}
                    type="submit"
                  >
                    {distributionMethod === DocumentDistributionMethod.EMAIL ? (
                      <Trans>Send</Trans>
                    ) : (
                      <Trans>Generate Links</Trans>
                    )}
                  </Button>
                </DialogFooter>
              </fieldset>
            </form>
          </Form>
        ) : (
          <>
            <Alert variant="warning">
              {match(invalidEnvelopeCode)
                .with('MISSING_RECIPIENTS', () => (
                  <AlertDescription>
                    <Trans>You need at least one recipient to send a document</Trans>
                  </AlertDescription>
                ))
                .with('REVALLE_MISSING_SIGNATURES_PER_ITEM', () => (
                  <AlertDescription>
                    <Trans>Each signer must have a signature position in every document.</Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {revalleMissingSignaturesPerItem.map(({ recipient, envelopeItem }) => {
                        const signer = getRevalleSignerLabel(recipient) || t`Recipient ${recipient.index + 1}`;
                        const documentTitle = envelopeItem.title;

                        return (
                          <li key={`${recipient.id}:${envelopeItem.id}`} className="break-words">
                            <Trans>
                              Missing signature position for {signer} in document {documentTitle}.
                            </Trans>
                          </li>
                        );
                      })}
                    </ul>
                  </AlertDescription>
                ))
                .with('MISSING_SIGNATURES', () => (
                  <AlertDescription>
                    <Trans>The following signers are missing signature fields:</Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {recipientsMissingSignatureFields.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.email || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .with('MISSING_REQUIRED_EMAIL', () => (
                  <AlertDescription>
                    <Trans>The following recipients require an email address:</Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {recipientsMissingRequiredEmail.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.email || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .exhaustive()}
            </Alert>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="secondary">
                  <Trans>Close</Trans>
                </Button>
              </DialogClose>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
