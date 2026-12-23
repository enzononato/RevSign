// REVALLE (v.58): o destinatário do termo com assinatura de formulário nunca é um e-mail digitado na página pública.
// Sem e-mail da empresa no RH, o documento sai para um endereço sintético, um por resposta, num domínio reservado
// (`.invalid`, RFC 2606: nunca entrega e-mail). Nenhuma conta pode ter esse endereço: o cadastro e a criação de conta
// recusam (`isFormSignerSyntheticEmail`).

export const FORM_SIGNER_EMAIL_DOMAIN = 'formularios.revsign.invalid';

/** "resposta-<id>@formularios.revsign.invalid". */
export const formSignerSyntheticEmail = (responseId: string): string =>
  `resposta-${responseId.toLowerCase()}@${FORM_SIGNER_EMAIL_DOMAIN}`;

/** Endereço do domínio reservado (ou de um subdomínio dele), sem diferença de maiúsculas. */
export const isFormSignerSyntheticEmail = (email: string | null | undefined): boolean => {
  const domain = (email ?? '').trim().toLowerCase().split('@').pop() ?? '';

  return domain === FORM_SIGNER_EMAIL_DOMAIN || domain.endsWith(`.${FORM_SIGNER_EMAIL_DOMAIN}`);
};
