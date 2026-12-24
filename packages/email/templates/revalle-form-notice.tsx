import { Body, Container, Head, Hr, Html, Preview, Section, Text } from '../components';
import { TemplateBrandingLogo } from '../template-components/template-branding-logo';
import { TemplateFooter } from '../template-components/template-footer';

// REVALLE (v.60): os e-mails da página de um formulário: o código de 6 dígitos, o aviso ao e-mail do Sólides quando a
// pessoa informou outro e o aviso "você assinou". O texto vem pronto do servidor (só pt-BR).
export type RevalleFormNoticeTemplateProps = {
  assetBaseUrl: string;
  heading: string;
  paragraphs: string[];
  /** O código de 6 dígitos, em destaque. */
  code?: string | null;
};

export const RevalleFormNoticeTemplate = ({
  assetBaseUrl = 'http://localhost:3002',
  heading = 'Seu código do RevSign',
  paragraphs = [],
  code = null,
}: Partial<RevalleFormNoticeTemplateProps>) => (
  <Html>
    <Head />

    <Body className="mx-auto my-auto bg-background font-sans">
      <Preview>{heading}</Preview>

      <Section>
        <Container className="mx-auto mt-8 mb-2 max-w-xl rounded-lg border border-border border-solid p-4 backdrop-blur-sm">
          <Section>
            <TemplateBrandingLogo assetBaseUrl={assetBaseUrl} className="mb-4 h-6" />

            <Text className="mb-0 text-left font-semibold text-foreground text-lg">{heading}</Text>

            {code && (
              <Text className="my-4 text-left font-bold font-mono text-3xl text-foreground tracking-widest">
                {code}
              </Text>
            )}

            {paragraphs.map((paragraph) => (
              <Text key={paragraph} className="my-1 text-left text-base text-muted-foreground">
                {paragraph}
              </Text>
            ))}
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

export default RevalleFormNoticeTemplate;
