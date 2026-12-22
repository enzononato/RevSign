import { mailer } from '@documenso/email/mailer';
import { RevalleOwnerCheckTemplate } from '@documenso/email/templates/revalle-owner-check';
import { prisma } from '@documenso/prisma';
import { createElement } from 'react';

import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { env } from '../../../utils/env';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';

/** REVALLE (v.52): o e-mail para o endereço marcado, pedindo para entrar e confirmar os dados. */
export const notifyOwnerCheck = async ({ userId }: { userId: number }): Promise<void> => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });

  const assetBaseUrl = NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000';
  const template = createElement(RevalleOwnerCheckTemplate, {
    assetBaseUrl,
    signInUrl: `${assetBaseUrl}/signin`,
    forgotPasswordUrl: `${assetBaseUrl}/forgot-password`,
  });

  const [html, text] = await Promise.all([
    renderEmailWithI18N(template, { lang: 'pt-BR' }),
    renderEmailWithI18N(template, { lang: 'pt-BR', plainText: true }),
  ]);

  // Sem nome: o nome gravado na conta ainda é o da pessoa anterior.
  await mailer.sendMail({
    to: { address: user.email, name: '' },
    from: {
      name: env('NEXT_PRIVATE_SMTP_FROM_NAME') || 'RevSign',
      address: env('NEXT_PRIVATE_SMTP_FROM_ADDRESS') || 'noreply@documenso.com',
    },
    subject: 'Confirme seus dados no RevSign',
    html,
    text,
  });
};
