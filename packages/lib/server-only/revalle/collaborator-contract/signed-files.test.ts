import { strFromU8, strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  buildSignedZipPaths,
  createFileNameDeduper,
  createSignedZipStream,
  MAX_FILE_NAME_LENGTH,
  NO_UNIT_LABEL,
  pickHrUnidade,
  resolveSignedUnitName,
  sanitizeFileSegment,
  signedPdfFileName,
  signedZipFileName,
  summarizeSignedUnits,
} from './signed-files';

// Como na produção: as unidades do RevSign ligadas aos códigos do RH.
const PRODUCTION_UNITS = [
  { name: 'Juazeiro', hrUnitName: 'RV-JZ' },
  { name: 'Bonfim', hrUnitName: 'RV-BF' },
  { name: 'Ribeira do Pombal', hrUnitName: 'RV-RP' },
];

describe('resolveSignedUnitName', () => {
  it('usa o nome da unidade do RevSign ligada ao código do RH', () => {
    expect(resolveSignedUnitName('RV-JZ', PRODUCTION_UNITS)).toBe('Juazeiro');
    expect(resolveSignedUnitName(' rv-rp ', PRODUCTION_UNITS)).toBe('Ribeira do Pombal');
  });

  it('liga também pelo nome, como a v.28 ("Senhor do Bonfim" é Bonfim)', () => {
    const units = [{ name: 'Bonfim', hrUnitName: 'Bonfim' }];

    expect(resolveSignedUnitName('Senhor do Bonfim', units)).toBe('Bonfim');
  });

  it('sem unidade ligada, vai pela revenda do código ou da cidade', () => {
    expect(resolveSignedUnitName('RV-AL', PRODUCTION_UNITS)).toBe('Alagoinhas');
    expect(resolveSignedUnitName('RV-PA', [])).toBe('Paulo Afonso');
    expect(resolveSignedUnitName('Revalle Petrolina', [])).toBe('Petrolina');
    expect(resolveSignedUnitName('Ribeira do Pombal', [])).toBe('Ribeira do Pombal');
  });

  it('fora das revendas, fica a unidade do RH como está; sem unidade, "Sem unidade"', () => {
    expect(resolveSignedUnitName('RV-TS', PRODUCTION_UNITS)).toBe('RV-TS');
    expect(resolveSignedUnitName('Juazeiro do  Norte', [])).toBe('Juazeiro do Norte');
    expect(resolveSignedUnitName(null, PRODUCTION_UNITS)).toBe(NO_UNIT_LABEL);
    expect(resolveSignedUnitName('   ', PRODUCTION_UNITS)).toBe(NO_UNIT_LABEL);
  });
});

describe('pickHrUnidade', () => {
  it('prefere a linha ativa com unidade', () => {
    expect(
      pickHrUnidade([
        { unidade: 'RV-JZ', situacao: 'Desligado' },
        { unidade: '', situacao: 'Ativo' },
        { unidade: ' RV-PE ', situacao: 'Ativo' },
      ]),
    ).toBe('RV-PE');
  });

  it('sem ativa, a primeira com unidade; sem nenhuma, null', () => {
    expect(pickHrUnidade([{ unidade: 'RV-JZ', situacao: 'Desligado' }])).toBe('RV-JZ');
    expect(pickHrUnidade([{ unidade: null, situacao: 'Ativo' }])).toBeNull();
    expect(pickHrUnidade([])).toBeNull();
  });
});

describe('summarizeSignedUnits', () => {
  it('conta por unidade, nas 7 na ordem de sempre, outras pelo nome e "Sem unidade" no fim', () => {
    expect(
      summarizeSignedUnits(['Serrinha', NO_UNIT_LABEL, 'Juazeiro', 'RV-TS', 'juazeiro', 'Alagoinhas', 'Juazeiro']),
    ).toEqual([
      { unit: 'Juazeiro', count: 3 },
      { unit: 'Alagoinhas', count: 1 },
      { unit: 'Serrinha', count: 1 },
      { unit: 'RV-TS', count: 1 },
      { unit: NO_UNIT_LABEL, count: 1 },
    ]);
  });
});

describe('sanitizeFileSegment', () => {
  it('tira o que o Windows não aceita, espaços repetidos e ponto no fim', () => {
    expect(sanitizeFileSegment('  Maria / da: Silva*?"<>|.  ', 'x')).toBe('Maria da Silva');
    expect(sanitizeFileSegment('João\\Pedro\tSouza', 'x')).toBe('João Pedro Souza');
    expect(sanitizeFileSegment('Ana...', 'x')).toBe('Ana');
  });

  it('nome vazio ou só com símbolos vira o padrão; nome reservado ganha um sublinhado', () => {
    expect(sanitizeFileSegment('', 'Colaborador')).toBe('Colaborador');
    expect(sanitizeFileSegment(' :*? ', 'Colaborador')).toBe('Colaborador');
    expect(sanitizeFileSegment('CON', 'x')).toBe('_CON');
    expect(sanitizeFileSegment('nul', 'x')).toBe('_nul');
  });

  it('corta em 100 caracteres sem quebrar acento', () => {
    const long = 'Á'.repeat(150);

    expect([...sanitizeFileSegment(long, 'x')]).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(sanitizeFileSegment(`${'a'.repeat(99)} b`, 'x')).toBe('a'.repeat(99));
  });

  it('o PDF de uma pessoa leva só o nome', () => {
    expect(signedPdfFileName('Maria: Teste')).toBe('Maria Teste.pdf');
    expect(signedPdfFileName('')).toBe('Colaborador.pdf');
  });
});

describe('createFileNameDeduper', () => {
  it('repetidos ganham (2), (3), sem diferença de maiúsculas', () => {
    const dedupe = createFileNameDeduper();

    expect(dedupe('Maria Silva')).toBe('Maria Silva');
    expect(dedupe('MARIA SILVA')).toBe('MARIA SILVA (2)');
    expect(dedupe('Maria Silva')).toBe('Maria Silva (3)');
    expect(dedupe('Maria Silva (2)')).toBe('Maria Silva (2) (2)');
  });
});

describe('buildSignedZipPaths', () => {
  it('uma pasta por unidade, nomes únicos dentro de cada pasta', () => {
    expect(
      buildSignedZipPaths([
        { unit: 'Juazeiro', personName: 'Maria Silva' },
        { unit: 'Serrinha', personName: 'Maria Silva' },
        { unit: 'juazeiro', personName: 'maria silva' },
        { unit: 'RV/TS', personName: 'José: Souza' },
        { unit: NO_UNIT_LABEL, personName: '' },
      ]),
    ).toEqual([
      'Juazeiro/Maria Silva.pdf',
      'Serrinha/Maria Silva.pdf',
      'Juazeiro/maria silva (2).pdf',
      'RV TS/José Souza.pdf',
      'Sem unidade/Colaborador.pdf',
    ]);
  });
});

describe('signedZipFileName', () => {
  // 02:30 UTC de 15/12 ainda é 14/12 em Brasília.
  const now = new Date('2026-12-15T02:30:00Z');

  it('título, unidade e a data de Brasília', () => {
    expect(signedZipFileName({ title: 'Termo de Confidencialidade 2026', unit: 'Ribeira do Pombal', now })).toBe(
      'assinados-termo-de-confidencialidade-2026-ribeira-do-pombal-2026-12-14.zip',
    );
  });

  it('todas as unidades e título só com símbolos', () => {
    expect(signedZipFileName({ title: '***', unit: null, now })).toBe('assinados-contrato-todas-2026-12-14.zip');
    expect(signedZipFileName({ title: 'Termo', unit: '', now })).toBe('assinados-termo-sem-unidade-2026-12-14.zip');
  });
});

const readAll = async (stream: ReadableStream<Uint8Array>) => {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    chunks.push(value);
  }

  const out = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;

  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }

  return out;
};

describe('createSignedZipStream', () => {
  it('lê um PDF por vez, só quando o anterior foi consumido, e monta um .zip válido com nomes acentuados', async () => {
    const loaded: string[] = [];
    const entry = (path: string, body: string) => ({
      path,
      mtime: new Date('2026-12-01T12:00:00Z'),
      load: async () => {
        loaded.push(path);

        return strToU8(body);
      },
    });

    const stream = createSignedZipStream([
      entry('Juazeiro/João Ação.pdf', '%PDF-1 joão'),
      entry('Sem unidade/Colaborador.pdf', '%PDF-2'),
    ]);

    // Nada é lido antes de alguém pedir.
    expect(loaded).toEqual([]);

    const files = unzipSync(await readAll(stream));

    expect(loaded).toEqual(['Juazeiro/João Ação.pdf', 'Sem unidade/Colaborador.pdf']);
    expect(Object.keys(files)).toEqual(['Juazeiro/João Ação.pdf', 'Sem unidade/Colaborador.pdf']);
    expect(strFromU8(files['Juazeiro/João Ação.pdf'])).toBe('%PDF-1 joão');
    expect(strFromU8(files['Sem unidade/Colaborador.pdf'])).toBe('%PDF-2');
  });

  it('erro ao ler um arquivo interrompe o .zip', async () => {
    const stream = createSignedZipStream([
      {
        path: 'A/x.pdf',
        load: async () => {
          throw new Error('falhou');
        },
      },
    ]);

    await expect(readAll(stream)).rejects.toThrow('falhou');
  });
});
