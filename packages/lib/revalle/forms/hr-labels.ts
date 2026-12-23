import { teamNameFromHrSetor } from '../hr-setor';
import { SOLIDES_SECTOR_ALIASES } from '../solides-person';

// REVALLE (v.57): o setor do RH como aparece nos formulários (escolha do público, conferência, resultados e planilha).
// Um setor só por nome, sem a unidade: "[JUAZEIRO] - Entrega" e "ENTREGA - JZ" (com a unidade "RV-JZ") viram
// "Distribuição", o mesmo nome dos times padrão (v.55).

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** O setor sem a unidade, com o nome dos times padrão. Null quando vazio. */
export const formSectorLabel = (setor: string | null | undefined, hrUnit?: string | null): string | null => {
  const withoutPrefix = (setor ?? '').replace(/^\s*\[[^\]]*\]\s*[-\u2013]?\s*/u, '').trim();

  if (!withoutPrefix) {
    return null;
  }

  const name = teamNameFromHrSetor(withoutPrefix, hrUnit).trim();

  if (!name) {
    return null;
  }

  return SOLIDES_SECTOR_ALIASES[fold(name)] ?? name;
};
