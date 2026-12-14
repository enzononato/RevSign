import { Zip, ZipPassThrough } from 'fflate';

import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import { REVALLE_TIME_ZONE } from '../../../revalle/date-format';
import { findUnitCompany } from '../../../revalle/unit-companies';
import { foldName, REVALLE_DEFAULT_UNITS } from '../units/names';
import { matchUnitForHr } from '../units/organize-by-hr-plan';

// REVALLE (v.45): as partes sem banco de "Ver assinado" e "Baixar assinados (.zip)" na página do contrato para
// colaboradores: a unidade de cada pessoa (pela base do RH), os nomes dos arquivos dentro do .zip, o nome do .zip e o
// .zip montado aos poucos.
// Nunca entram CPF, e-mail, token ou código nos nomes.

/** A pasta de quem não tem unidade no RH (CPF fora da base, unidade vazia ou contrato da v.21, sem CPF). */
export const NO_UNIT_LABEL = 'Sem unidade';

/** O nome legível de cada revenda (`UnitCompany.code`), o mesmo das 7 unidades do RevSign. */
const UNIT_NAME_BY_COMPANY_CODE: Record<string, string> = {
  JZ: 'Juazeiro',
  BF: 'Bonfim',
  PE: 'Petrolina',
  RP: 'Ribeira do Pombal',
  PA: 'Paulo Afonso',
  AL: 'Alagoinhas',
  SE: 'Serrinha',
};

export type HrUnitRecord = { unidade: string | null; situacao: string | null };

/** A unidade do RH que vale para a pessoa: a da primeira linha ativa com unidade; sem ativa, a da primeira com unidade. */
export const pickHrUnidade = (records: HrUnitRecord[]): string | null => {
  const withUnit = records.filter((record) => (record.unidade ?? '').trim() !== '');
  const record = withUnit.find((item) => !isInactiveSituacao(item.situacao)) ?? withUnit[0];

  return record?.unidade?.replace(/\s+/g, ' ').trim() ?? null;
};

/**
 * A unidade de uma pessoa, a partir da `unidade` dela no RH (na base real, um código como "RV-JZ"), nesta ordem:
 * 1. o nome da unidade do RevSign ligada a essa unidade do RH ("Unidade no RH", v.28; `matchUnitForHr`);
 * 2. a revenda pelo código ou pela cidade (`findUnitCompany`, v.42), com o nome da unidade ("Juazeiro");
 * 3. a unidade do RH como está;
 * 4. "Sem unidade".
 */
export const resolveSignedUnitName = (
  hrUnidade: string | null | undefined,
  units: { name: string; hrUnitName: string }[],
): string => {
  const unidade = hrUnidade?.replace(/\s+/g, ' ').trim() ?? '';

  if (!unidade) {
    return NO_UNIT_LABEL;
  }

  const linked = matchUnitForHr(unidade, units)?.name.replace(/\s+/g, ' ').trim();

  if (linked) {
    return linked;
  }

  const company = findUnitCompany(unidade);

  if (company && UNIT_NAME_BY_COMPANY_CODE[company.code]) {
    return UNIT_NAME_BY_COMPANY_CODE[company.code];
  }

  return unidade;
};

/** A chave de comparação da unidade (filtro do .zip e contagem): sem acento, maiúsculas nem espaços repetidos. */
export const signedUnitKey = (unit: string): string => foldName(unit);

/** A ordem das unidades na tela: as 7 na ordem de sempre, depois as outras pelo nome, e "Sem unidade" no fim. */
const unitOrder = (unit: string): number => {
  const key = foldName(unit);

  if (key === foldName(NO_UNIT_LABEL)) {
    return REVALLE_DEFAULT_UNITS.length + 1;
  }

  const index = REVALLE_DEFAULT_UNITS.findIndex((name) => foldName(name) === key);

  return index === -1 ? REVALLE_DEFAULT_UNITS.length : index;
};

/** Quantos assinados há em cada unidade (a grafia da primeira ocorrência fica), na ordem da tela. */
export const summarizeSignedUnits = (units: string[]): { unit: string; count: number }[] => {
  const byKey = new Map<string, { unit: string; count: number }>();

  for (const unit of units) {
    const key = signedUnitKey(unit);
    const summary = byKey.get(key) ?? { unit, count: 0 };

    summary.count += 1;
    byKey.set(key, summary);
  }

  return [...byKey.values()].sort(
    (a, b) => unitOrder(a.unit) - unitOrder(b.unit) || a.unit.localeCompare(b.unit, 'pt-BR'),
  );
};

export const MAX_FILE_NAME_LENGTH = 100;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Um nome de pasta ou de arquivo (sem a extensão) que abre no Windows: sem `\ / : * ? " < > |` nem caracteres de
 * controle (viram espaço), espaços simples, sem ponto ou espaço no fim, no máximo 100 caracteres e nunca um nome
 * reservado (CON, NUL...). Vazio: `fallback`.
 */
export const sanitizeFileSegment = (value: string, fallback: string): string => {
  const cleaned = [
    ...value
      .normalize('NFC')
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' '),
  ]
    .slice(0, MAX_FILE_NAME_LENGTH)
    .join('')
    .replace(/[\s.]+$/u, '')
    .trim();

  if (!cleaned) {
    return fallback;
  }

  return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
};

/**
 * Nomes únicos dentro de uma pasta, sem diferença de maiúsculas (como no Windows): o segundo "Maria Silva" vira
 * "Maria Silva (2)", o terceiro "Maria Silva (3)".
 */
export const createFileNameDeduper = () => {
  const used = new Set<string>();

  return (name: string): string => {
    let candidate = name;
    let counter = 2;

    while (used.has(candidate.toLocaleLowerCase('pt-BR'))) {
      candidate = `${name} (${counter})`;
      counter += 1;
    }

    used.add(candidate.toLocaleLowerCase('pt-BR'));

    return candidate;
  };
};

/**
 * Os caminhos dentro do .zip, na ordem dada: `<Unidade>/<Nome do colaborador>.pdf`, sempre com a pasta da unidade
 * (também no .zip de uma unidade só). Nomes repetidos na mesma pasta ganham " (2)", " (3)".
 */
export const buildSignedZipPaths = (entries: { unit: string; personName: string }[]): string[] => {
  const folders = new Map<string, { folder: string; dedupe: (name: string) => string }>();
  const folderDedupe = createFileNameDeduper();

  return entries.map(({ unit, personName }) => {
    const key = signedUnitKey(unit);
    let folder = folders.get(key);

    if (!folder) {
      // Duas unidades diferentes que dão a mesma pasta depois de limpar o nome não se misturam.
      folder = { folder: folderDedupe(sanitizeFileSegment(unit, NO_UNIT_LABEL)), dedupe: createFileNameDeduper() };
      folders.set(key, folder);
    }

    return `${folder.folder}/${folder.dedupe(sanitizeFileSegment(personName, 'Colaborador'))}.pdf`;
  });
};

/** O nome do PDF de uma pessoa ("Ver assinado"). */
export const signedPdfFileName = (personName: string): string =>
  `${sanitizeFileSegment(personName, 'Colaborador')}.pdf`;

/** Minúsculas, sem acento, só letras, números e hífen (o mesmo do "Baixar situação"). */
export const slugifyForFileName = (value: string, fallback: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '') || fallback;

/** A data de hoje no horário de Brasília (AAAA-MM-DD). */
export const revalleDateStamp = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: REVALLE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now)
    .slice(0, 10);

/** `assinados-<título>-<unidade ou todas>-<AAAA-MM-DD>.zip`. */
export const signedZipFileName = ({ title, unit, now }: { title: string; unit: string | null; now: Date }): string =>
  `assinados-${slugifyForFileName(title, 'contrato')}-${
    unit === null ? 'todas' : slugifyForFileName(unit, 'sem-unidade')
  }-${revalleDateStamp(now)}.zip`;

/**
 * O .zip: cada PDF entra como está (sem recompressão: o PDF já é comprimido) e sai em pedaços, um arquivo por vez,
 * conforme quem baixa lê. Nunca monta o .zip inteiro na memória.
 */
export const createSignedZipStream = (
  entries: { path: string; mtime?: Date | null; load: () => Promise<Uint8Array> }[],
): ReadableStream<Uint8Array> => {
  let next = 0;
  let pending: Uint8Array[] = [];
  let done = false;
  let failure: Error | null = null;

  const zip = new Zip((error, chunk, isFinal) => {
    if (error) {
      failure = error;

      return;
    }

    pending.push(chunk);

    if (isFinal) {
      done = true;
    }
  });

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        // Lê o próximo PDF só quando o que já saiu foi consumido.
        while (pending.length === 0 && !done && !failure) {
          const entry = entries[next];

          if (!entry) {
            zip.end();
            break;
          }

          next += 1;

          const bytes = await entry.load();
          const file = new ZipPassThrough(entry.path);

          if (entry.mtime) {
            file.mtime = entry.mtime;
          }

          zip.add(file);
          file.push(bytes, true);
        }
      } catch (error) {
        failure = error instanceof Error ? error : new Error('zip');
      }

      if (failure) {
        zip.terminate();
        controller.error(failure);

        return;
      }

      const chunks = pending;

      pending = [];

      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      if (done) {
        controller.close();
      }
    },
    cancel() {
      zip.terminate();
    },
  });
};
