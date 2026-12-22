import { NO_UNIT_TEAM_PATH, OWNER_CHECK_PATH, UNIT_CHOICE_PATH } from './personal-space';

// REVALLE (v.27, Task 3): tela "Suas unidades". Só as regras puras (sem banco), usadas pelo servidor, pelo portão do
// layout logado e pela tela.

export { UNIT_CHOICE_PATH };

/** Já confirmou: só o TI muda (403, texto exato). */
export const UNIT_CHOICE_LOCKED_CODE = 'UNIT_CHOICE_LOCKED';
export const UNIT_CHOICE_LOCKED_MESSAGE = 'Para mudar, fale com o TI';

/** Unidade marcada sem o time do setor (400, texto exato, com a primeira unidade que falta). */
export const UNIT_TEAM_NOT_FOUND_CODE = 'UNIT_TEAM_NOT_FOUND';

export const unitTeamNotFoundMessage = (setor: string, unidade: string) =>
  `Não existe o time ${setor} na unidade ${unidade}. Se notar algum erro, fale com o TI.`;

/** Para onde vai a conta de fora da empresa que abre a tela, e quem salvou sem time (só assinam): a Caixa de entrada. */
export const UNIT_CHOICE_EXTERNAL_PATH = NO_UNIT_TEAM_PATH;

/** Sem acento, minúsculas, espaços simples (o mesmo critério do nome de time da v.26). */
export const foldTeamName = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Setor digitado ou escolhido, com espaços simples. Vazio vira null. */
export const cleanSetor = (value: string | null | undefined): string | null => {
  const clean = value?.replace(/\s+/g, ' ').trim() ?? '';

  return clean === '' ? null : clean;
};

/**
 * Caminho do pedido sem o sufixo de dados da navegação no navegador (`/inbox.data` → `/inbox`; `/_root.data` → `/`).
 */
export const pagePathname = (pathname: string): string => {
  if (pathname === '/_root.data') {
    return '/';
  }

  const clean = pathname.replace(/\.data$/, '').replace(/\/+$/, '');

  return clean === '' ? '/' : clean;
};

const startsWithSegment = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * Páginas logadas que a tela nunca bloqueia: a Caixa de entrada, a própria tela e o painel do admin (o admin do
 * sistema também passa pela tela, mas nunca fica sem o `/admin`). Assinatura (`_recipient+`), sair e `/api/*` nem
 * passam pelo layout logado.
 */
export const isUnitChoiceExemptPath = (pathname: string, { isAdmin }: { isAdmin: boolean }): boolean => {
  const path = pagePathname(pathname);

  return (
    startsWithSegment(path, '/inbox') ||
    startsWithSegment(path, UNIT_CHOICE_PATH) ||
    // v.52: a tela "Confirme seus dados" vem antes (o portão dela leva de volta para lá).
    startsWithSegment(path, OWNER_CHECK_PATH) ||
    (isAdmin && startsWithSegment(path, '/admin'))
  );
};

export type UnitChoiceUnit = {
  organisationId: string;
  name: string;
  /** Nomes dos times da unidade (sem o "Contratos para colaboradores"). */
  teamNames: string[];
  /** A pessoa já está em algum time desta unidade: salvar não exige o setor nela (só soma). */
  inTeam: boolean;
  /** A pessoa já é da organização da unidade (com ou sem time). */
  isMember: boolean;
};

export const unitHasSetorTeam = (unit: Pick<UnitChoiceUnit, 'teamNames'>, setor: string | null): boolean => {
  const key = setor ? foldTeamName(setor) : '';

  return key !== '' && unit.teamNames.some((name) => foldTeamName(name) === key);
};

/**
 * Unidades marcadas que não têm o time do setor, na ordem dada. Com "Meu setor não aparece" (`noTeam`), nenhuma. Ficam
 * de fora da conta as unidades em que a pessoa já está num time, e as outras unidades (não a principal) de que ela já é
 * da organização sem time: salvar só soma, essas não podem ser desmarcadas, e lá a pessoa continua como está. A
 * principal sempre conta, porque dá para trocá-la.
 *
 * v.32 (`everyUnit`): com os times padrão, o time escolhido vale em todas as unidades marcadas, sem exceção.
 */
export const findUnitsMissingSetor = <U extends UnitChoiceUnit>({
  units,
  organisationIds,
  primaryOrganisationId,
  setor,
  noTeam,
  everyUnit = false,
}: {
  units: U[];
  organisationIds: string[];
  primaryOrganisationId: string | null;
  setor: string | null;
  noTeam: boolean;
  everyUnit?: boolean;
}): U[] => {
  if (noTeam) {
    return [];
  }

  const wanted = new Set(organisationIds);

  return units.filter(
    (unit) =>
      wanted.has(unit.organisationId) &&
      (everyUnit || (!unit.inTeam && !(unit.isMember && unit.organisationId !== primaryOrganisationId))) &&
      !unitHasSetorTeam(unit, setor),
  );
};

/** Setores da lista: os nomes de time que existem em pelo menos uma unidade, sem repetir (sem acento ou maiúsculas). */
export const distinctSetores = (teamNames: string[]): string[] => {
  const byKey = new Map<string, string>();

  for (const name of teamNames) {
    const clean = cleanSetor(name);
    const key = clean ? foldTeamName(clean) : '';

    if (clean && key && !byKey.has(key)) {
      byKey.set(key, clean);
    }
  }

  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

/** O nome do setor como está na lista (mesma grafia do time), ou null se não existe em unidade nenhuma. */
export const matchSetor = (setor: string | null | undefined, setores: string[]): string | null => {
  const key = setor ? foldTeamName(setor) : '';

  return key ? (setores.find((item) => foldTeamName(item) === key) ?? null) : null;
};
