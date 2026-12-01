import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { teamNameFromHrSetor } from '../../../revalle/hr-setor';

// REVALLE (v.28): a regra setor do RH → nome do time é pura e também roda na tela (diálogo de Pessoas).
export { hrSetorKey, resolveHrSetorTeamName, teamNameFromHrSetor } from '../../../revalle/hr-setor';

/**
 * REVALLE (v.26): as 7 unidades, na ordem da tela. Na v.26 o nome também era a chave na base do RH; desde a v.28 o TI
 * liga cada unidade ao código do RH (`RevalleUnit.hrUnitName`, ex.: "RV-JZ") na página da unidade.
 */
export const REVALLE_DEFAULT_UNITS = [
  'Juazeiro',
  'Bonfim',
  'Petrolina',
  'Ribeira do Pombal',
  'Paulo Afonso',
  'Alagoinhas',
  'Serrinha',
] as const;

/** Sem acento, minúsculas, espaços simples. */
export const foldName = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * A unidade do RH bate com a unidade do RevSign quando o nome é o mesmo (sem acento nem maiúsculas; o código, ex.:
 * "RV-JZ", bate assim) ou termina com ele como palavra inteira: "Senhor do Bonfim" é a unidade "Bonfim". "Juazeiro do
 * Norte" não é "Juazeiro".
 */
export const matchesHrUnit = (hrUnidade: string, hrUnitName: string): boolean => {
  const hr = foldName(hrUnidade);
  const unit = foldName(hrUnitName);

  if (!hr || !unit) {
    return false;
  }

  return hr === unit || hr.endsWith(` ${unit}`);
};

/**
 * A ordem da unidade na tela: a posição entre as 7 (pela chave do RH ou pelo nome da unidade, porque a chave do RH pode
 * ser o código, ex.: "RV-JZ"); as outras no fim.
 */
export const defaultUnitOrder = ({ name, hrUnitName }: { name: string; hrUnitName: string }): number => {
  const keys = [foldName(hrUnitName), foldName(name)];
  const index = REVALLE_DEFAULT_UNITS.findIndex((unit) => keys.includes(foldName(unit)));

  return index === -1 ? REVALLE_DEFAULT_UNITS.length : index;
};

/**
 * Setores distintos de uma unidade, já com o nome do time (`teamNameFromHrSetor`; repetidos sem acento ou maiúsculas
 * saem, fica o primeiro).
 */
export const setoresForUnit = (
  pairs: { unidade: string; setor: string; situacao?: string | null }[],
  hrUnitName: string,
): string[] => {
  const seen = new Map<string, string>();

  for (const { unidade, setor, situacao } of pairs) {
    // Setor só de desligados não vira time (a mesma lista de situações da lista de colaboradores).
    if (isInactiveSituacao(situacao) || !matchesHrUnit(unidade, hrUnitName)) {
      continue;
    }

    const name = teamNameFromHrSetor(setor, hrUnitName);
    const key = foldName(name);

    if (key && !seen.has(key)) {
      seen.set(key, name);
    }
  }

  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

/** Quais das 7 unidades ainda não existem: pela chave do RH ou pelo nome da unidade, sem acento nem maiúsculas. */
export const missingDefaultUnitNames = (units: { name: string; hrUnitName: string }[]): string[] => {
  const keys = new Set(units.flatMap((unit) => [foldName(unit.hrUnitName), foldName(unit.name)]));

  return REVALLE_DEFAULT_UNITS.filter((name) => !keys.has(foldName(name)));
};

export type HrUnitSummary = { unidade: string; activePeople: number };

/**
 * REVALLE (v.28): as unidades distintas da base do RH, com quantas pessoas ativas há em cada uma (afastado e sem
 * situação contam como ativos; a mesma regra dos setores). Repetidas sem acento ou maiúsculas viram uma (fica a grafia
 * da primeira). Em ordem pela unidade.
 */
export const summarizeHrUnits = (
  rows: { unidade: string; situacao: string | null; pessoas: number }[],
): HrUnitSummary[] => {
  const byKey = new Map<string, HrUnitSummary>();

  for (const row of rows) {
    const unidade = row.unidade.replace(/\s+/g, ' ').trim();
    const key = foldName(unidade);

    if (!key) {
      continue;
    }

    const summary = byKey.get(key) ?? { unidade, activePeople: 0 };

    if (!isInactiveSituacao(row.situacao)) {
      summary.activePeople += Number.isFinite(row.pessoas) ? row.pessoas : 0;
    }

    byKey.set(key, summary);
  }

  return [...byKey.values()].sort((a, b) => a.unidade.localeCompare(b.unidade, 'pt-BR'));
};

/** Endereço do time (`/t/<url>`): letras, números e hífen, 3 a 30 caracteres. */
export const slugifyTeamUrl = (value: string): string =>
  foldName(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
