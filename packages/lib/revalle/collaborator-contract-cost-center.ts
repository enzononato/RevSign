/**
 * REVALLE (v.72): o "Centro de custo" de cada pessoa do contrato para colaboradores. O Sólides não tem um campo com esse
 * nome: vale o departamento da ficha, por inteiro ("[JUAZEIRO] - Entrega"). Na base antiga do RH, o setor. É sempre o de
 * agora no RH, não o do dia do envio. Regras puras, sem banco.
 */

/** O filtro: ausente = todos; null = quem está sem centro de custo; texto = aquele centro. */
export type CostCenterFilter = string | null | undefined;

export type CostCenterOption = { name: string; people: number };

type HrPerson = { cpf: string; departamento?: string | null; setor: string | null };

const clean = (value: string | null | undefined) => value?.replace(/\s+/g, ' ').trim() || null;

export const costCenterOf = (person: Pick<HrPerson, 'departamento' | 'setor'>): string | null =>
  clean(person.departamento) ?? clean(person.setor);

/** CPF → centro de custo, só de quem tem. */
export const costCentersByCpf = (people: HrPerson[]): Map<string, string> => {
  const byCpf = new Map<string, string>();

  for (const person of people) {
    const center = costCenterOf(person);

    if (center) {
      byCpf.set(person.cpf, center);
    }
  }

  return byCpf;
};

/** As opções do filtro: os centros das pessoas do contrato, em ordem alfabética, e quantas estão sem nenhum. */
export const summarizeCostCenters = (cpfs: Array<string | null>, byCpf: Map<string, string>) => {
  const people = new Map<string, number>();
  let without = 0;

  for (const cpf of cpfs) {
    const center = cpf ? byCpf.get(cpf) : undefined;

    if (center) {
      people.set(center, (people.get(center) ?? 0) + 1);
    } else {
      without += 1;
    }
  }

  const options: CostCenterOption[] = [...people]
    .map(([name, count]) => ({ name, people: count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return { options, without };
};
