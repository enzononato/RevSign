import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { buildWordDataIndex, longestWordValues, pickWordFields, wordRowIssues } from './word-fields';
import {
  extractWordPlaceholders,
  fillWordTemplate,
  foldPlaceholderKey,
  WordTemplateError,
  wordValuesOf,
} from './word-template';

const run = (text: string, bold = false) =>
  `<w:r><w:rPr>${bold ? '<w:b/>' : ''}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;

const docxOf = (body: string, extra: Record<string, string> = {}) =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ),
    ...Object.fromEntries(Object.entries(extra).map(([name, xml]) => [name, strToU8(xml)])),
  });

const documentXml = (docx: Uint8Array) => strFromU8(unzipSync(docx)['word/document.xml']);

const plainText = (xml: string) => [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join('');

describe('extractWordPlaceholders', () => {
  it('finds fields split across runs, once each, with optional and accents', () => {
    const docx = docxOf(
      `<w:p>${run('Empregado: {{NO')}<w:proofErr w:type="spellStart"/>${run('ME}}', true)}, RG {{ RG }}</w:p>` +
        `<w:p>${run('{{ENDEREÇO}}, {{COMPLEMENTO?}}, {{nome}}')}${run('{{ texto, com vírgula }}')}</w:p>`,
      { 'word/footer1.xml': `<w:ftr>${run('{{UF END}}')}</w:ftr>` },
    );

    expect(extractWordPlaceholders(docx)).toEqual([
      { key: 'NOME', label: 'NOME', optional: false },
      { key: 'ENDERECO', label: 'ENDEREÇO', optional: false },
      { key: 'COMPLEMENTO', label: 'COMPLEMENTO', optional: true },
      { key: 'UFEND', label: 'UF END', optional: false },
    ]);
  });

  it('rejects a file that is not a Word document', () => {
    expect(() => extractWordPlaceholders(strToU8('não é zip'))).toThrow(WordTemplateError);
    expect(() => extractWordPlaceholders(zipSync({ 'a.txt': strToU8('x') }))).toThrow(WordTemplateError);
  });

  it('does not pair braces across paragraphs and refuses broken files without crashing', () => {
    const docx = docxOf(`<w:p>${run('Total {{')}</w:p><w:p>${run('NOME}} e {{CPF}}')}</w:p>`);

    expect(extractWordPlaceholders(docx)).toEqual([{ key: 'CPF', label: 'CPF', optional: false }]);
    expect(plainText(documentXml(fillWordTemplate(docx, { CPF: '1' })))).toBe('Total {{NOME}} e 1');

    expect(() => extractWordPlaceholders(docxOf(`<w:p>${run('&#x110000; {{NOME}}')}</w:p>`))).not.toThrow();
    // Um arquivo que se diz enorme por dentro (bomba de zip) é recusado antes de ser aberto.
    const bomb = zipSync({ 'word/document.xml': strToU8('<w:document/>'), 'x.bin': new Uint8Array(101 * 1024 * 1024) });

    expect(() => extractWordPlaceholders(bomb)).toThrow(WordTemplateError);
  });

  it('refuses more than 30 fields', () => {
    const many = Array.from({ length: 31 }, (_, index) => `{{CAMPO${index}}}`).join(' ');

    expect(() => extractWordPlaceholders(docxOf(`<w:p>${run(many)}</w:p>`))).toThrow('WORD_TOO_MANY_FIELDS');
  });
});

describe('fillWordTemplate', () => {
  it('puts the value in the first run of a split field and keeps the rest of the text', () => {
    const docx = docxOf(`<w:p>${run('Eu, {{NO')}${run('ME}}', true)}${run(', CPF {{CPF}}.')}</w:p>`);
    const filled = documentXml(fillWordTemplate(docx, { NOME: 'Érica & Cia <Ltda>', CPF: '123.456.789-09' }));

    expect(plainText(filled)).toBe('Eu, Érica &amp; Cia &lt;Ltda&gt;, CPF 123.456.789-09.');
    // O valor ficou no pedaço sem negrito (o do começo do campo); o pedaço em negrito ficou vazio.
    expect(filled).toContain('<w:t xml:space="preserve">Eu, Érica &amp; Cia &lt;Ltda&gt;</w:t>');
    expect(filled).toContain('<w:b/></w:rPr><w:t xml:space="preserve"></w:t>');
  });

  it('fills headers and footers, leaves empty a field without value and keeps what is not a field', () => {
    const docx = docxOf(`<w:p>${run('{{RG}} {{ algo, livre }} {{BAIRRO?}}')}</w:p>`, {
      'word/header1.xml': `<w:hdr>${run('Cidade: {{CIDADE}}')}</w:hdr>`,
    });
    const filled = fillWordTemplate(docx, { RG: '12\n34', CIDADE: 'Juazeiro' });

    expect(plainText(documentXml(filled))).toBe('12 34 {{ algo, livre }} ');
    expect(plainText(strFromU8(unzipSync(filled)['word/header1.xml']))).toBe('Cidade: Juazeiro');
  });

  it('adds xml:space="preserve" so the spaces around a value stay', () => {
    const docx = docxOf(`<w:p><w:r><w:t>{{A}}</w:t></w:r></w:p>`);

    expect(documentXml(fillWordTemplate(docx, { A: 'x' }))).toContain('<w:t xml:space="preserve">x</w:t>');
  });
});

describe('fields of a person', () => {
  it('folds names like the spreadsheet headers', () => {
    expect(foldPlaceholderKey('Número')).toBe('NUMERO');
    expect(foldPlaceholderKey('uf_end')).toBe('UFEND');
    expect(foldPlaceholderKey('E-mail')).toBe('EMAIL');
  });

  it('uses the HR name, the formatted CPF and the list e-mail over the spreadsheet', () => {
    expect(
      wordValuesOf({ name: 'Maria', cpf: '39053344705', email: 'm@x.com', fields: { NOME: 'Outra', RG: '1' } }),
    ).toEqual({ NOME: 'Maria', CPF: '390.533.447-05', EMAIL: 'm@x.com', RG: '1' });
  });
});

describe('spreadsheets of data', () => {
  const placeholders = [
    { key: 'NOME', label: 'NOME', optional: false },
    { key: 'RG', label: 'RG', optional: false },
    { key: 'NUMERO', label: 'NÚMERO', optional: false },
    { key: 'COMPLEMENTO', label: 'COMPLEMENTO', optional: true },
    { key: 'UF', label: 'UF', optional: false },
  ];

  it('joins by CPF from the header row (even after a title row), padding CPFs saved as numbers', () => {
    const index = buildWordDataIndex(
      [
        [
          ['Empregados em Excel - Apenas Ativos'],
          ['Nome', 'CPF', 'RG', 'Numero', 'Complemento'],
          ['Maria', '390.533.447-05', '123', '45', ''],
          ['Zé', '1234567890', '9', '', ''],
        ],
        [['sem cpf aqui'], ['x']],
        [
          ['CPF', 'Numero'],
          ['39053344705', '99'],
        ],
      ],
      ['RG', 'NUMERO', 'COMPLEMENTO', 'UF'],
    );

    expect(index.unreadableTables).toBe(1);
    expect(index.foundKeys).toEqual(['RG', 'NUMERO', 'COMPLEMENTO']);
    expect(index.entries).toEqual([
      { cpf: '39053344705', fields: { RG: '123', NUMERO: '45' } },
      { cpf: '01234567890', fields: { RG: '9' } },
    ]);
  });

  it('says what is missing: no row, or an empty required field (optional ones may be empty)', () => {
    expect(wordRowIssues(placeholders, undefined)).toEqual(['Sem dados na planilha de dados']);
    expect(wordRowIssues(placeholders, { RG: '1', NUMERO: ' ' })).toEqual(['Falta NÚMERO', 'Falta UF']);
    expect(wordRowIssues(placeholders, { RG: '1', NUMERO: '2', UF: 'BA' })).toEqual([]);
    expect(wordRowIssues([{ key: 'NOME', label: 'NOME', optional: false }], undefined)).toEqual([]);
  });

  it('keeps only the fields of the Word document and picks the longest value of each', () => {
    expect(pickWordFields(placeholders, { RG: ' 1 ', NOME: 'x', SALARIO: '9' })).toEqual({ RG: '1' });
    expect(
      longestWordValues([
        { A: 'aa', B: 'b' },
        { A: 'a', B: 'bbb' },
      ]),
    ).toEqual({ A: 'aa', B: 'bbb' });
  });
});
