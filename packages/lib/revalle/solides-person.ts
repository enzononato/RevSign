import { isValidCpf, normalizeCpf } from './cpf';

/**
 * REVALLE (v.55): regras puras para transformar a lista da API do Sólides Gestão (`GET /colaboradores?status=todos`)
 * nas pessoas da cópia local. Sem banco e sem rede, para testar sem o Sólides.
 *
 * Campos lidos: `id`, `name`, `idNumber` (CPF), `birthDate` (dd/mm/aaaa), `email`, `active`, `dateDismissal`,
 * `dateAdmission`, `registration`, `position.name`, `unity.name` e `department.name` ("[JUAZEIRO] - Entrega"; a
 * documentação escreve `departament`, também aceito). Nunca lidos: gênero, etnia, escolaridade, curso, motivo do
 * desligamento, gestor e turno.
 */

export const HR_STATUS_ACTIVE = 'Ativo';
export const HR_STATUS_DISMISSED = 'Desligado';

/**
 * O setor do Sólides que tem outro nome entre os times padrão (sem acento e em minúsculas → nome do time). Os outros
 * setores ficam como vêm ("Armazém", "Vendas", "Puxada" já são times padrão; "Administrativo", "Jovem Aprendiz",
 * "Estágio" e "Diretoria" não têm time padrão e ficam sem sugestão).
 */
export const SOLIDES_SECTOR_ALIASES: Record<string, string> = {
  entrega: 'Distribuição',
  'marketing e cultura': 'Cultura e Marketing',
};

export type SolidesPerson = {
  cpf: string;
  solidesId: number | null;
  name: string;
  /** aaaa-mm-dd, ou null quando o Sólides não traz uma data legível. */
  birthDate: string | null;
  position: string | null;
  sector: string | null;
  /** v.72: o departamento como está na ficha ("[JUAZEIRO] - Entrega"). */
  department: string | null;
  unit: string | null;
  registration: string | null;
  email: string | null;
  status: typeof HR_STATUS_ACTIVE | typeof HR_STATUS_DISMISSED;
};

export type SolidesMapResult = {
  people: SolidesPerson[];
  /** Registros sem CPF válido ou sem nome, e os registros a mais de um mesmo CPF. */
  skipped: number;
};

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Nome sem acento, em minúsculas e com espaços simples: a chave da busca por nome. */
export const hrNameKey = (name: string): string => fold(name);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value !== 'string') {
    return null;
  }

  const clean = value.replace(/\s+/g, ' ').trim();

  return clean ? clean : null;
};

/** `{ name }` ou texto: o Sólides manda objeto, mas aceita texto como o MDM. */
const nameOf = (value: unknown): string | null => (isObject(value) ? text(value.name) : text(value));

const isRealDate = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** dd/mm/aaaa ou aaaa-mm-dd (com ou sem hora) → aaaa-mm-dd; outra coisa ou data impossível → null. */
export const parseSolidesDate = (value: unknown): string | null => {
  const raw = text(value);

  if (!raw) {
    return null;
  }

  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(raw);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const [year, month, day] = br
    ? [Number(br[3]), Number(br[2]), Number(br[1])]
    : iso
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : [0, 0, 0];

  if (!year || !isRealDate(year, month, day)) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/** Hoje (aaaa-mm-dd) no fuso da Revalle. */
export const todayInBahia = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** `active` falso em qualquer forma que uma API costuma mandar (false, "false", 0, "0"). */
const isFalseFlag = (value: unknown) =>
  value === false || value === 0 || (typeof value === 'string' && ['false', '0'].includes(value.trim().toLowerCase()));

/**
 * Desligado quando `active` é falso ou a data de desligamento é hoje ou antes (fuso da Bahia). Data no futuro (o fim do
 * aviso prévio trabalhado) ainda conta como ativo; data ilegível vale o `active`. Admissão depois do desligamento
 * (recontratado na mesma ficha, com a data antiga ainda lá) conta como ativo.
 */
export const solidesStatus = (record: Record<string, unknown>, today: string) => {
  if (isFalseFlag(record.active)) {
    return HR_STATUS_DISMISSED;
  }

  const dismissal = parseSolidesDate(record.dateDismissal);

  if (!dismissal || dismissal > today) {
    return HR_STATUS_ACTIVE;
  }

  const admission = parseSolidesDate(record.dateAdmission);

  return admission && admission > dismissal ? HR_STATUS_ACTIVE : HR_STATUS_DISMISSED;
};

/** CPF da ficha: número perde o zero da frente (`12345678909` de um CPF "012..."), então volta para 11 dígitos. */
const cpfOf = (value: unknown): string =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? String(value).padStart(11, '0')
    : normalizeCpf(String(value ?? ''));

/** "[JUAZEIRO] - Entrega" → "Entrega"; o setor que tem outro nome nos times padrão vem trocado (`SOLIDES_SECTOR_ALIASES`). */
export const solidesSector = (department: unknown): string | null => {
  const name = nameOf(department);

  if (!name) {
    return null;
  }

  const sector = name.replace(/^\s*\[[^\]]*\]\s*[-–]?\s*/u, '').trim();

  if (!sector) {
    return null;
  }

  return SOLIDES_SECTOR_ALIASES[fold(sector)] ?? sector;
};

const solidesId = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : null;

const toPerson = (record: Record<string, unknown>, today: string): SolidesPerson | null => {
  const cpf = cpfOf(record.idNumber);
  const name = text(record.name);

  if (!name || !isValidCpf(cpf)) {
    return null;
  }

  const email = text(record.email)?.toLowerCase() ?? null;

  return {
    cpf,
    solidesId: solidesId(record.id),
    name,
    birthDate: parseSolidesDate(record.birthDate),
    position: nameOf(record.position),
    sector: solidesSector(record.department ?? record.departament),
    department: nameOf(record.department ?? record.departament),
    unit: nameOf(record.unity),
    registration: text(record.registration),
    email: email?.includes('@') ? email : null,
    status: solidesStatus(record, today),
  };
};

/**
 * Lista da API → pessoas, uma por CPF. Registros do mesmo CPF (recontratado: o antigo desligado e o novo ativo) viram
 * uma pessoa: vale o ativo; entre iguais, o de admissão mais recente; empatados, o último da lista.
 */
export const mapSolidesRecords = (records: unknown[], today: string): SolidesMapResult => {
  const chosen = new Map<string, { person: SolidesPerson; admission: string }>();
  let skipped = 0;

  for (const record of records) {
    const person = isObject(record) ? toPerson(record, today) : null;

    if (!person) {
      skipped += 1;
      continue;
    }

    const admission = (isObject(record) ? parseSolidesDate(record.dateAdmission) : null) ?? '';
    const current = chosen.get(person.cpf);

    if (current) {
      skipped += 1;

      const currentActive = current.person.status === HR_STATUS_ACTIVE;
      const nextActive = person.status === HR_STATUS_ACTIVE;
      const replaces = nextActive !== currentActive ? nextActive : admission >= current.admission;

      if (!replaces) {
        continue;
      }
    }

    chosen.set(person.cpf, { person, admission });
  }

  return { people: [...chosen.values()].map((entry) => entry.person), skipped };
};

/**
 * A trava contra desligamento em massa: a leitura nova não pode derrubar o número de ativos em mais de 10 pessoas e 20%
 * ao mesmo tempo (o maior dos dois limites). Sem cópia anterior, qualquer número serve; lista vazia nunca serve.
 */
export const isSuspiciousDrop = (previousActive: number, nextActive: number, nextTotal: number): boolean => {
  if (nextTotal === 0) {
    return true;
  }

  if (previousActive <= 0) {
    return false;
  }

  const allowed = Math.max(10, Math.ceil(previousActive * 0.2));

  return previousActive - nextActive > allowed;
};
