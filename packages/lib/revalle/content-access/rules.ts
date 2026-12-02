import { normalizeEmail } from '../email-domain';

/**
 * REVALLE (v.33): quem vê o conteúdo (PDF) dos documentos dos outros. As regras puras; quem lê o banco e a variável é
 * `packages/lib/server-only/revalle/content/permission.ts`.
 */

/** O que a página do documento diz ao admin sem a permissão (o mesmo texto das respostas 403). */
export const CONTENT_FORBIDDEN_MESSAGE =
  'O conteúdo só abre para quem tem a permissão Ver o conteúdo de todos os documentos.';

export const CONTENT_OWNER_ONLY_MESSAGE =
  'Só um dono da permissão Ver o conteúdo de todos os documentos pode fazer isso.';

/** Os e-mails de `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS` (vírgulas), sem caixa, espaços, repetidos nem valores sem "@". */
export const parseContentOwners = (value: string | null | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map(normalizeEmail)
      .filter((email) => /^[^\s@]+@[^\s@]+$/.test(email)),
  ),
];

/** O que foi lido do banco sobre a conta, no pedido (nunca da sessão, que pode ser anterior à mudança). */
export type ContentAccount = {
  email: string;
  disabled: boolean;
  isSystemAdmin: boolean;
  /** Um dono deu a permissão a esta conta. */
  hasGrant: boolean;
};

/**
 * `OFF`: variável vazia; ninguém tem a permissão e vale o acesso da v.32. `OWNER` e `GRANTED` veem o conteúdo.
 * `RESTRICTED`: admin sem a permissão, que segue o papel dele no time. `NONE`: não é admin (ou conta desativada).
 */
export type ContentStanding = 'OFF' | 'OWNER' | 'GRANTED' | 'RESTRICTED' | 'NONE';

export const contentStanding = (account: ContentAccount, owners: string[]): ContentStanding => {
  if (!account.isSystemAdmin || account.disabled) {
    return 'NONE';
  }

  if (owners.length === 0) {
    return 'OFF';
  }

  if (owners.includes(normalizeEmail(account.email))) {
    return 'OWNER';
  }

  return account.hasGrant ? 'GRANTED' : 'RESTRICTED';
};

export const canViewAllContent = (standing: ContentStanding): boolean => standing === 'OWNER' || standing === 'GRANTED';

/**
 * Trocar o e-mail de um dono (ou pôr numa conta o e-mail de um dono) daria a permissão a outra pessoa, e o e-mail de quem
 * recebeu a permissão daria a conta dela: só um dono faz. O mesmo para tirar o papel de admin, desativar ou excluir um
 * dono, que é quem confere os acessos.
 */
export const isProtectedAccountChange = ({
  owners,
  actorIsOwner,
  target,
  nextEmail,
  losesAccount = false,
}: {
  owners: string[];
  actorIsOwner: boolean;
  target: { email: string; hasGrant: boolean };
  nextEmail?: string;
  /** Deixa de ser admin, é desativada ou excluída. */
  losesAccount?: boolean;
}): boolean => {
  if (owners.length === 0 || actorIsOwner) {
    return false;
  }

  const current = normalizeEmail(target.email);
  const next = nextEmail === undefined ? current : normalizeEmail(nextEmail);
  const targetIsOwner = owners.includes(current);

  if (next !== current && (targetIsOwner || target.hasGrant || owners.includes(next))) {
    return true;
  }

  return targetIsOwner && losesAccount;
};

/** Tipos do registro, na ordem do filtro da página "Acessos ao conteúdo". */
export const CONTENT_ACCESS_KINDS = [
  'VIEW',
  'DOWNLOAD',
  'COPY',
  'PERMISSION_GRANTED',
  'PERMISSION_REVOKED',
  'TEAM_ROLE_GAINED',
  'RECIPIENT_EMAIL_CHANGED',
  'ACCOUNT_EMAIL_CHANGED',
] as const;

export type ContentAccessKind = (typeof CONTENT_ACCESS_KINDS)[number];

type TeamRoleRow = { userId: number; teamId: number };

/** Os times em que cada admin passou a ver tudo (Gerente ou Administrador) e em que antes não estava assim. */
export const gainedTeamRoles = <T extends TeamRoleRow>(before: TeamRoleRow[], after: T[]): T[] => {
  const known = new Set(before.map((row) => `${row.userId}:${row.teamId}`));

  return after.filter((row) => !known.has(`${row.userId}:${row.teamId}`));
};
