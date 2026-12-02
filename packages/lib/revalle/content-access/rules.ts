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

/**
 * `controlled`: a variável tem qualquer coisa escrita, então a proteção vale, mesmo que nenhum e-mail dela preste (falha
 * fechada: ninguém é dono). Só a variável vazia (ou só com espaços) deixa o acesso como na v.32. `hasInvalid`: algum pedaço
 * não é um e-mail; ele não é dono de nada e o painel avisa.
 */
export type ContentOwners = { controlled: boolean; emails: string[]; hasInvalid: boolean };

const EMAIL = /^[^\s@<>()[\]"'`,;:\\%*]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/**
 * Os e-mails de `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS`, separados por vírgula, ponto e vírgula ou espaço (e quebra de
 * linha). Aceita também `Nome <e-mail>`, com vírgula ou ponto e vírgula entre um e outro.
 */
export const parseContentOwners = (value: string | null | undefined): ContentOwners => {
  const raw = (value ?? '').trim();
  const pieces = raw.split(/[,;]/).flatMap((entry) => {
    const named = /^[^<>@]*<([^<>\s]+)>$/.exec(entry.trim());

    return named ? [named[1]] : entry.split(/\s+/).filter((piece) => piece !== '');
  });
  const emails = [...new Set(pieces.map(normalizeEmail).filter((email) => EMAIL.test(email)))];

  return {
    controlled: raw !== '',
    emails,
    hasInvalid: raw !== '' && (pieces.length === 0 || pieces.some((piece) => !EMAIL.test(normalizeEmail(piece)))),
  };
};

/** O que o painel diz aos administradores sobre a variável, sem mostrar o que está escrito nela. */
export type ContentOwnersProblem = 'NO_OWNER' | 'SOME_INVALID' | null;

/** `activeOwners`: quantos donos têm conta ativa e de administrador do sistema. */
export const contentOwnersProblem = (owners: ContentOwners, activeOwners: number): ContentOwnersProblem => {
  if (!owners.controlled) {
    return null;
  }

  if (activeOwners === 0) {
    return 'NO_OWNER';
  }

  return owners.hasInvalid ? 'SOME_INVALID' : null;
};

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

export const contentStanding = (account: ContentAccount, owners: ContentOwners): ContentStanding => {
  if (!account.isSystemAdmin || account.disabled) {
    return 'NONE';
  }

  if (!owners.controlled) {
    return 'OFF';
  }

  if (owners.emails.includes(normalizeEmail(account.email))) {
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
  owners: ContentOwners;
  actorIsOwner: boolean;
  target: { email: string; hasGrant: boolean };
  nextEmail?: string;
  /** Deixa de ser admin, é desativada ou excluída. */
  losesAccount?: boolean;
}): boolean => {
  if (!owners.controlled || actorIsOwner) {
    return false;
  }

  const current = normalizeEmail(target.email);
  const next = nextEmail === undefined ? current : normalizeEmail(nextEmail);
  const targetIsOwner = owners.emails.includes(current);

  if (next !== current && (targetIsOwner || target.hasGrant || owners.emails.includes(next))) {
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

const GAINED_TEAMS_SHOWN = 10;

/** Os times numa linha só do registro; com muitos, os primeiros e "e mais N". */
export const gainedTeamsText = (teams: string[]): string => {
  const sorted = [...teams].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const rest = sorted.length - GAINED_TEAMS_SHOWN;

  return `${sorted.slice(0, GAINED_TEAMS_SHOWN).join('; ')}${rest > 0 ? ` e mais ${rest}` : ''}`;
};

/**
 * Sem o espaço pessoal da própria conta, que não é acesso a documento dos outros. `ownersBefore`: de quem era cada
 * organização pessoal ANTES da gravação (a mesma gravação pode passar o espaço de um colega para o admin).
 */
export const withoutOwnPersonalTeams = <T extends { userId: number; organisationId: string }>(
  rows: T[],
  ownersBefore: ReadonlyMap<string, number>,
): T[] => rows.filter((row) => ownersBefore.get(row.organisationId) !== row.userId);
