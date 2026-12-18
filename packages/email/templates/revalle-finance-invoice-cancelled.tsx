import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';

import { Body, Button, Container, Head, Hr, Html, Preview, Section, Text } from '../components';
import { TemplateBrandingLogo } from '../template-components/template-branding-logo';
import { TemplateDocumentImage } from '../template-components/template-document-image';
import { TemplateFooter } from '../template-components/template-footer';

// REVALLE (v.50): o Financeiro cancelou a nota fiscal (o envio inteiro): aviso a quem enviou.
export type RevalleFinanceInvoiceCancelledTemplateProps = {
  documentName: string;
  /** As notas canceladas: o nome do arquivo (uma nota) ou "Nota 2 de 3 · nf-b.pdf" (várias). */
  notes: string[];
  reason: string;
  cancelledByName: string;
  /** Data e hora em Brasília, já com "(horário de Brasília)". */
  cancelledAt: string;
  /** A página do documento de quem enviou. */
  documentUrl: string;
  assetBaseUrl: string;
};

export const RevalleFinanceInvoiceCancelledTemplate = ({
  documentName = 'Compra de peças',
  notes = ['Nota 1 de 2 · nf-a.pdf', 'Nota 2 de 2 · nf-b.pdf'],
  reason = 'Nota de teste enviada por engano pelo remetente.',
  cancelledByName = 'Ana Financeiro',
  cancelledAt = '12/12/2026 10:05 (horário de Brasília)',
  documentUrl = 'http://localhost:3000/t/juazeiro/documents/envelope_exemplo',
  assetBaseUrl = 'http://localhost:3002',
}: Partial<RevalleFinanceInvoiceCancelledTemplateProps>) => {
  const { _ } = useLingui();

  return (
    <Html>
      <Head />

      <Body className="mx-auto my-auto bg-background font-sans">
        <Preview>{_(msg`Nota cancelada pelo Financeiro: ${documentName}`)}</Preview>

        <Section>
          <Container className="mx-auto mt-8 mb-2 max-w-xl rounded-lg border border-border border-solid p-4 backdrop-blur-sm">
            <Section>
              <TemplateBrandingLogo assetBaseUrl={assetBaseUrl} className="mb-4 h-6" />

              <TemplateDocumentImage className="mt-6" assetBaseUrl={assetBaseUrl} />

              <Text className="mb-0 text-left font-semibold text-foreground text-lg">
                <Trans>O Financeiro cancelou uma nota fiscal que você enviou</Trans>
              </Text>

              <Text className="my-2 text-left text-base text-foreground">
                <Trans>Documento: {documentName}</Trans>
              </Text>

              {notes.length > 0 && (
                <Text className="my-2 text-left text-base text-foreground">
                  {notes.length > 1 ? <Trans>Notas canceladas:</Trans> : <Trans>Nota cancelada:</Trans>}
                  {notes.map((note, index) => (
                    <span key={index}>
                      <br />
                      {note}
                    </span>
                  ))}
                </Text>
              )}

              <Text className="my-2 whitespace-pre-wrap text-left text-base text-foreground">
                <Trans>Motivo: {reason}</Trans>
              </Text>

              <Text className="my-1 text-left text-base text-muted-foreground">
                <Trans>
                  Cancelada por {cancelledByName} em {cancelledAt}. Se foi engano, envie a nota de novo como um
                  documento novo.
                </Trans>
              </Text>

              <Section className="mt-6 mb-4 text-left">
                <Button
                  className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-left font-medium text-base text-primary-foreground no-underline"
                  href={documentUrl}
                >
                  <Trans>Abrir o documento</Trans>
                </Button>
              </Section>
            </Section>
          </Container>

          <Hr className="mx-auto mt-12 max-w-xl" />

          <Container className="mx-auto max-w-xl">
            <TemplateFooter />
          </Container>
        </Section>
      </Body>
    </Html>
  );
};

export default RevalleFinanceInvoiceCancelledTemplate;
