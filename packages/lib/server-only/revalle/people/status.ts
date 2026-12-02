import { foldName, hrSetorKey } from '../units/names';

/**
 * REVALLE (v.27, Task 5): as marcas de cada pessoa na página Pessoas, sem banco. Uma regra só para a lista, os filtros e
 * as contagens dos filtros.
 */

export const PEOPLE_FILTERS = ['ALL', 'NO_UNIT', 'NO_TEAM', 'HR_DIFF', 'SELF', 'REVIEW_ROLE', 'PROFILES'] as const;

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
  /** A unidade (do RevSign) e o setor do RH, quando a base respondeu e a pessoa tem CPF vinculado com unidade. */
  hr: {
    organisationId: string | null;
    setor: string | null;
    /** v.28: a "Unidade no RH" da unidade casada (o setor e o time se comparam sem o sufixo do código). */
    hrUnitName?: string | null;
  } | null;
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
};

export type PersonFlags = {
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
 * A unidade principal ou o setor não são os do RH. Só quando a unidade do RH existe no RevSign (sem isso não há o que
 * comparar); o setor conta quando o RH tem setor: a pessoa precisa estar num time com esse nome na unidade principal.
 */
export const differsFromHr = (facts: Pick<PersonFacts, 'units' | 'choice' | 'hr'>): boolean => {
  if (!facts.hr?.organisationId) {
    return false;
  }

  const primary = effectivePrimaryUnit(facts);

  if (primary !== facts.hr.organisationId) {
    return true;
  }

  const hrUnitName = facts.hr.hrUnitName ?? null;
  const setor = facts.hr.setor ? hrSetorKey(facts.hr.setor, hrUnitName) : '';
  const primaryTeams = facts.units.find((unit) => unit.organisationId === primary)?.teams ?? [];

  return setor !== '' && !primaryTeams.some((team) => hrSetorKey(team.name, hrUnitName) === setor);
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

  // Diferença com o RH: tentou um setor sem time, está sem time na unidade principal, a unidade principal/o setor não
  // são os do RH, ou (v.30) tem nota enviada parada em outra unidade.
  const hrDiff = facts.attemptCount > 0 || noTeamInPrimary || differsFromHr(facts) || invoicesOutsidePrimary;

  const self = facts.choice?.source === 'SELF';

  // Revisar papel: na v.26 via o time todo (sem a marca "só o seu"), já estava na unidade antes da v.27 e hoje é Membro
  // em algum time (agora vê só o seu). Some quando o TI salva a pessoa (`adminSavedAt`), e confirmar a tela "Suas
  // unidades" não a traz de volta. Conta desativada não precisa de revisão.
  const reviewRole =
    !facts.disabled &&
    !facts.ownOnly &&
    !facts.choice?.adminSavedAt &&
    facts.units.some(
      (unit) =>
        (facts.v27At === null || unit.joinedAt < facts.v27At) && unit.teams.some((team) => team.role === 'MEMBER'),
    );

  return {
    noUnit,
    noTeam,
    noTeamInPrimary,
    hrDiff,
    invoicesOutsidePrimary,
    self,
    reviewRole,
    profiles: facts.hasProfile,
  };
};

export const matchesPeopleFilter = (flags: PersonFlags, filter: PeopleFilter): boolean => {
  switch (filter) {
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
