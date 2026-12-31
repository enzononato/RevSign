import { OWNER_CHECK_PATH } from './personal-space';
import { pagePathname } from './unit-choice';

// REVALLE (v.52): "E-mail mudou de dono". Regras puras (sem banco), usadas pelo servidor, pelo portão do layout logado e
// pela tela "Confirme seus dados".

/** A tela em que a conta marcada confirma CPF e data de nascimento. */
export { OWNER_CHECK_PATH };

/** Enquanto a conta está marcada, só a própria tela abre (sair e `/api/*` nem passam pelo layout logado). */
export const isOwnerCheckExemptPath = (pathname: string): boolean => {
  const path = pagePathname(pathname);

  return path === OWNER_CHECK_PATH || path.startsWith(`${OWNER_CHECK_PATH}/`);
};

/** Mensagens (texto exato) e códigos. "Dado errado" é uma só: quem erra não descobre se o CPF existe. */
export const OWNER_CHECK_ERRORS = {
  INVALID: {
    code: 'OWNER_CHECK_INVALID',
    message: 'CPF ou data de nascimento não conferem com o cadastro de colaboradores.',
    statusCode: 400,
  },
  PREVIOUS_OWNER: {
    code: 'OWNER_CHECK_PREVIOUS_OWNER',
    message: 'Este e-mail não está mais ligado a você. Fale com o administrador.',
    statusCode: 400,
  },
  CONFLICT: {
    code: 'OWNER_CHECK_CONFLICT',
    message: 'Este CPF já está vinculado a outro e-mail. Fale com o administrador.',
    statusCode: 400,
  },
  // v.73: o admin indicou de quem a conta passa a ser, e não é esta pessoa.
  NOT_EXPECTED: {
    code: 'OWNER_CHECK_NOT_EXPECTED',
    message: 'O administrador indicou esta conta para outra pessoa. Fale com o administrador.',
    statusCode: 400,
  },
  UNAVAILABLE: {
    code: 'OWNER_CHECK_UNAVAILABLE',
    message: 'Não foi possível conferir seus dados agora. Tente de novo em alguns minutos.',
    statusCode: 503,
  },
  LIMITED: {
    code: 'OWNER_CHECK_LIMITED',
    message: 'Muitas tentativas. Tente de novo amanhã ou fale com o administrador.',
    statusCode: 429,
  },
} as const;

/** Por que o admin não pode marcar a conta (400, texto exato). */
export const OWNER_FLAG_ERRORS = {
  NOT_COMPANY: {
    code: 'OWNER_FLAG_NOT_COMPANY',
    message: 'Só contas de e-mail da empresa podem ser marcadas.',
  },
  ADMIN: {
    code: 'OWNER_FLAG_ADMIN',
    message: 'A conta de um administrador do sistema não pode ser marcada.',
  },
  SERVICE: {
    code: 'OWNER_FLAG_SERVICE',
    message: 'A conta do Patrimônio não é de uma pessoa e não pode ser marcada.',
  },
  PERSON_NOT_FOUND: {
    code: 'OWNER_FLAG_PERSON_NOT_FOUND',
    message: 'Não achei essa pessoa ativa no RH. Busque de novo.',
  },
  ALREADY_OWNER: {
    code: 'OWNER_FLAG_ALREADY_OWNER',
    message: 'Esta conta já está ligada ao CPF dessa pessoa.',
  },
  IDENTITY_OFF: {
    code: 'OWNER_FLAG_IDENTITY_OFF',
    message: 'A verificação de identidade está desligada nesta instalação.',
  },
} as const;
