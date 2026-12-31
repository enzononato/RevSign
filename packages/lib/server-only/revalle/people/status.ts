import { findStandardTeamName } from '../../../revalle/standard-teams';
import { foldName } from '../units/names';

/**
 * REVALLE (v.27, Task 5): as marcas de cada pessoa na página Pessoas, sem banco. Uma regra só para a lista, os filtros e
 * as contagens dos filtros.
 */

export const PEOPLE_FILTERS = [
  'ALL',
  'NO_STANDARD_TEAM',
  'NO_UNIT',
  'NO_TEAM',
  'HR_DIFF',
  'SELF',
  'REVIEW_ROLE',
  'PROFILES',
  'OWNER_CHECK',
  // v.73: a conta parece ser de outra pessoa, ou a pessoa tem duas contas.
  'CHECK_IDENTITY',
  // v.56: etapas do cadastro.
  'UNCONFIRMED',
  'CONFIRMATION_FAILED',
  'CONFIRMED_NO_UNIT',
] as const;

export type PeopleFilter = (typeof PEOPLE_FILTERS)[number];

export type PersonTeamRole = 'ADMIN' | 'MANAGER' | 'MEMBER';

export type PersonUnitFacts = {
  organisationId: string;
  /** Papel na organização: ADMIN ou MANAGER administram a unidade inteira (todos os times). */
  organisationRole: PersonTeamRole;
  joinedAt: Date;
  teams: { teamId: number; name: string; role: PersonTeamRole }[];
};

export type PersonChoiceFacts = {
  primaryOrganisationId: string | null;
  noTeam: boolean;
  source: 'SELF' | 'ADMIN' | 'HR_SYNC';
  confirmedAt: Date | null;
  /** Quando o TI salvou a pessoa na página Pessoas (só o TI grava). */
  adminSavedAt: Date | null;
  /** v.32: quando a pessoa escolheu o time padrão na tela "Suas unidades". */
  standardTeamChosenAt?: Date | null;
  /** v.32: quando deixou de ser Gerente por trocar de time (na tela ou pela escolha na linha). */
  managerRoleLostAt?: Date | null;
};

export type PersonFacts = {
  /** E-mail da empresa: só essas contas precisam de unidade (a de fora só assina). */
  isCompany: boolean;
  disabled: boolean;
  /** Tem o perfil Financeiro ou Contabilidade. */
  hasProfile: boolean;
  /** Unidades da pessoa, na ordem do time de menor id (as sem time no fim). */
  units: PersonUnitFacts[];
  choice: PersonChoiceFacts | null;
  /** A unidade (do RevSign) do RH, quando a base respondeu e a pessoa tem CPF vinculado com unidade. */
  hr: { organisationId: string | null } | null;
  /** v.32: os nomes dos times padrão, ou null antes de o admin os criar. */
  standardTeamNames?: string[] | null;
  /** Tentativas de setor sem time depois do último "Editar" do TI (as anteriores ficam como histórico). */
  attemptCount: number;
  /** A marca "ver só o seu" da v.26 (só leitura). */
  ownOnly: boolean;
  /** Quando a v.27 entrou neste banco (fim da migração). Sem a data, toda entrada conta como anterior. */
  v27At: Date | null;
  /**
   * v.30: notas que a pessoa enviou (não excluídas) que estão em times de unidades que não a principal gravada. O admin
   * do sistema fica com 0 (as notas dele nunca são levadas).
   */
  sentInvoicesOutsidePrimary?: number;
  /** v.52: o admin marcou "E-mail mudou de dono" e a pessoa ainda não confirmou os dados. */
  ownerCheckPending?: boolean;
  /** v.73: ver `identity-alerts.ts`. */
  identityAlert?: boolean;
  /** v.56: a conta já confirmou o e-mail do cadastro (sem o dado, conta como confirmada). */
  emailConfirmed?: boolean;
  /** v.56: o último e-mail de confirmação não saiu (o servidor de e-mail não aceitou). */
  confirmationEmailFailed?: boolean;
};

export type PersonFlags = {
  /** v.32: conta ativa da empresa que ainda não está num time padrão só, o mesmo em todas as unidades dela. */
  noStandardTeam: boolean;
  noUnit: boolean;
  noTeam: boolean;
  /**
   * Tem unidade principal gravada, mas nenhum time nela: os documentos do espaço pessoal não têm para onde ir (v.30: um
   * time em outra unidade não serve). O mesmo caso que o "Organizar pelo RH" mostra como `NO_TEAM_IN_PRIMARY`.
   */
  noTeamInPrimary: boolean;
  hrDiff: boolean;
  /** v.30: tem nota enviada em outra unidade que não a principal (o "Levar também as notas" do Editar resolve). */
  invoicesOutsidePrimary: boolean;
  self: boolean;
  reviewRole: boolean;
  profiles: boolean;
  /** v.52: aguardando confirmar os dados ("E-mail mudou de dono"). */
  ownerCheck: boolean;
  /** v.73: conferir de quem é a conta (só ativa, e não enquanto espera a confirmação). */
  checkIdentity: boolean;
  /** v.56: conta ativa que ainda não confirmou o e-mail do cadastro. */
  unconfirmed: boolean;
  /** v.56: sem confirmar e o último e-mail de confirmação não saiu. */
  confirmationFailed: boolean;
  /** v.56: conta ativa da empresa, e-mail confirmado, mas ainda sem unidade ou sem time. */
  confirmedNoUnit: boolean;
};

/** Ordem das unidades: a do time de menor id primeiro; as sem time no fim, pelo id da organização. */
export const sortUnitsByFirstTeam = <T extends { organisationId: string; teams: { teamId: number }[] }>(
  units: T[],
): T[] => {
  const firstTeam = (unit: T) =>
    unit.teams.length > 0 ? Math.min(...unit.teams.map((team) => team.teamId)) : Number.POSITIVE_INFINITY;

  return [...units].sort((a, b) => firstTeam(a) - firstTeam(b) || a.organisationId.localeCompare(b.organisationId));
};

/**
 * A unidade principal que vale: a escolhida (pela pessoa, pelo TI ou pelo RH) se a pessoa ainda está nela; senão a
 * primeira (a do time de menor id). Sem unidade: null.
 */
export const effectivePrimaryUnit = (facts: Pick<PersonFacts, 'units' | 'choice'>): string | null => {
  const chosen = facts.choice?.primaryOrganisationId;

  if (chosen && facts.units.some((unit) => unit.organisationId === chosen)) {
    return chosen;
  }

  return facts.units[0]?.organisationId ?? null;
};

/**
 * A unidade principal não é a do RH. Só quando a unidade do RH existe no RevSign (sem isso não há o que comparar) e a pessoa
 * ainda não confirmou: o RH só sugere a unidade; depois que a pessoa escolheu, vale a escolha dela (v.32). O setor do RH não
 * é comparado.
 */
export const differsFromHr = (facts: Pick<PersonFacts, 'units' | 'choice' | 'hr'>): boolean =>
  !!facts.hr?.organisationId &&
  !facts.choice?.confirmedAt &&
  !facts.choice?.standardTeamChosenAt &&
  effectivePrimaryUnit(facts) !== facts.hr.organisationId;

/**
 * v.32: o time padrão da pessoa, quando ela está num só, com o mesmo nome em todas as unidades (a unidade que ela administra
 * inteira não precisa de time). Senão null.
 */
export const singleStandardTeam = (
  units: Pick<PersonUnitFacts, 'organisationRole' | 'teams'>[],
  standardNames: string[],
): string | null => {
  const relevant = units.filter((unit) => unit.teams.length > 0 || unit.organisationRole === 'MEMBER');
  const names = relevant.map((unit) => (unit.teams.length === 1 ? unit.teams[0].name : null));

  return names.length > 0 && names.every((name) => name !== null && foldName(name) === foldName(names[0] ?? ''))
    ? findStandardTeamName(names[0], standardNames)
    : null;
};

/** As tentativas de setor sem time que ainda contam: as feitas depois do último "Editar" do TI. */
export const isAttemptPending = (createdAt: Date, adminSavedAt: Date | null | undefined): boolean =>
  !adminSavedAt || createdAt > adminSavedAt;

export const personFlags = (facts: PersonFacts): PersonFlags => {
  const teamCount = facts.units.reduce((total, unit) => total + unit.teams.length, 0);
  const administersUnit = facts.units.some((unit) => unit.organisationRole !== 'MEMBER');

  // Sem unidade: só conta da empresa (a de fora não entra em unidade).
  const noUnit = facts.isCompany && facts.units.length === 0;

  // Sem time: escolheu "meu setor não aparece", ou está em unidade sem time nenhum. Quem administra a unidade vê todos
  // os times e não precisa de time.
  const noTeam = (facts.units.length > 0 || facts.choice?.noTeam === true) && teamCount === 0 && !administersUnit;

  // v.30: os documentos só vão para um time da unidade principal (`getPrimaryUnitTeamForMove`); um time em outra unidade
  // não serve. Quem administra a unidade principal vê os times dela todos.
  const primaryId = facts.choice?.primaryOrganisationId ?? null;
  const primaryUnit = primaryId ? facts.units.find((unit) => unit.organisationId === primaryId) : undefined;
  const noTeamInPrimary =
    primaryId !== null &&
    (primaryUnit?.teams.length ?? 0) === 0 &&
    primaryUnit?.organisationRole !== 'ADMIN' &&
    primaryUnit?.organisationRole !== 'MANAGER';

  const invoicesOutsidePrimary = (facts.sentInvoicesOutsidePrimary ?? 0) > 0;

  // Diferença com o RH: tentou um setor sem time, está sem time na unidade principal, a unidade principal não é a do RH (só
  // para quem ainda não confirmou), ou (v.30) tem nota enviada parada em outra unidade.
  const hrDiff = facts.attemptCount > 0 || noTeamInPrimary || differsFromHr(facts) || invoicesOutsidePrimary;

  const onlyAdministers = facts.units.length > 0 && teamCount === 0 && administersUnit;
  const noStandardTeam =
    !!facts.standardTeamNames &&
    facts.isCompany &&
    !facts.disabled &&
    !onlyAdministers &&
    singleStandardTeam(facts.units, facts.standardTeamNames) === null;

  const self = facts.choice?.source === 'SELF';

  // Revisar papel: na v.26 via o time todo (sem a marca "só o seu"), já estava na unidade antes da v.27 e hoje é Membro
  // em algum time (agora vê só o seu). Some quando o TI salva a pessoa (`adminSavedAt`), e confirmar a tela "Suas
  // unidades" não a traz de volta. Conta desativada não precisa de revisão.
  const wasTeamViewer =
    !facts.ownOnly &&
    !facts.choice?.adminSavedAt &&
    facts.units.some(
      (unit) =>
        (facts.v27At === null || unit.joinedAt < facts.v27At) && unit.teams.some((team) => team.role === 'MEMBER'),
    );
  // v.32: era Gerente do time antigo e entrou como Membro no novo. O "Editar" do TI depois disso resolve.
  const lostAt = facts.choice?.managerRoleLostAt ?? null;
  const lostManagerRole = lostAt !== null && (!facts.choice?.adminSavedAt || lostAt > facts.choice.adminSavedAt);
  const reviewRole = !facts.disabled && (wasTeamViewer || lostManagerRole);

  const unconfirmed = facts.emailConfirmed === false && !facts.disabled;

  return {
    noStandardTeam,
    noUnit,
    noTeam,
    noTeamInPrimary,
    hrDiff,
    invoicesOutsidePrimary,
    self,
    reviewRole,
    profiles: facts.hasProfile,
    ownerCheck: facts.ownerCheckPending === true,
    checkIdentity: facts.identityAlert === true && !facts.disabled && facts.ownerCheckPending !== true,
    unconfirmed,
    confirmationFailed: unconfirmed && facts.confirmationEmailFailed === true,
    confirmedNoUnit: facts.emailConfirmed !== false && facts.isCompany && !facts.disabled && (noUnit || noTeam),
  };
};

export const matchesPeopleFilter = (flags: PersonFlags, filter: PeopleFilter): boolean => {
  switch (filter) {
    case 'NO_STANDARD_TEAM':
      return flags.noStandardTeam;
    case 'NO_UNIT':
      return flags.noUnit;
    case 'NO_TEAM':
      return flags.noTeam;
    case 'HR_DIFF':
      return flags.hrDiff;
    case 'SELF':
      return flags.self;
    case 'REVIEW_ROLE':
      return flags.reviewRole;
    case 'PROFILES':
      return flags.profiles;
    case 'OWNER_CHECK':
      return flags.ownerCheck;
    case 'CHECK_IDENTITY':
      return flags.checkIdentity;
    case 'UNCONFIRMED':
      return flags.unconfirmed;
    case 'CONFIRMATION_FAILED':
      return flags.confirmationFailed;
    case 'CONFIRMED_NO_UNIT':
      return flags.confirmedNoUnit;
    default:
      return true;
  }
};

/** Busca por nome ou e-mail, sem acento nem maiúsculas. */
export const matchesPeopleQuery = (person: { name: string | null; email: string }, query: string): boolean => {
  const text = foldName(query);

  if (!text) {
    return true;
  }

  return foldName(person.name ?? '').includes(text) || foldName(person.email).includes(text);
};
