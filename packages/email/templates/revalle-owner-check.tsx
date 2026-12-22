import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';

import { Body, Button, Container, Head, Hr, Html, Preview, Section, Text } from '../components';
import { TemplateBrandingLogo } from '../template-components/template-branding-logo';
import { TemplateFooter } from '../template-components/template-footer';

// REVALLE (v.52): o admin marcou que o e-mail mudou de dono. Quem usa o e-mail agora entra e confirma os dados.
export type RevalleOwnerCheckTemplateProps = {
  signInUrl: string;
  forgotPasswordUrl: string;
  assetBaseUrl: string;
};

export const RevalleOwnerCheckTemplate = ({
  signInUrl = 'http://localhost:3000/signin',
  forgotPasswordUrl = 'http://localhost:3000/forgot-password',
  assetBaseUrl = 'http://localhost:3002',
}: Partial<RevalleOwnerCheckTemplateProps>) => {
  const { _ } = useLingui();

  const previewText = msg`Confirme seus dados no RevSign`;

  return (
    <Html>
      <Head />

      <Body className="mx-auto my-auto bg-background font-sans">
        <Preview>{_(previewText)}</Preview>

        <Section>
          <Container className="mx-auto mt-8 mb-2 max-w-xl rounded-lg border border-border border-solid p-4 backdrop-blur-sm">
            <Section>
              <TemplateBrandingLogo assetBaseUrl={assetBaseUrl} className="mb-4 h-6" />

              <Text className="mb-0 text-left font-semibold text-foreground text-lg">
                <Trans>Confirme seus dados no RevSign</Trans>
              </Text>

              <Text className="my-1 text-left text-base text-muted-foreground">
                <Trans>
                  O administrador do RevSign avisou que este e-mail passou para outra pessoa. Na próxima vez que entrar,
                  informe o seu CPF e a sua data de nascimento. A conta passa a ficar no seu nome, como está no RH.
                </Trans>
              </Text>

              <Text className="my-1 text-left text-base text-muted-foreground">
                <Trans>A senha anterior desta conta não vale mais. Use "Esqueci minha senha" e crie a sua.</Trans>
              </Text>

              <Section className="mt-6 mb-4 text-left">
                <Button
                  className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-left font-medium text-base text-primary-foreground no-underline"
                  href={signInUrl}
                >
                  <Trans>Entrar no RevSign</Trans>
                </Button>
              </Section>

              <Text className="my-1 text-left text-muted-foreground text-sm">
                <Trans>Esqueci minha senha: {forgotPasswordUrl}</Trans>
              </Text>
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

export default RevalleOwnerCheckTemplate;
