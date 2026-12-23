import { describe, expect, it } from 'vitest';

import {
  buildFormSnapshot,
  formatAnswer,
  formIsOpen,
  isInAudience,
  parseCpfList,
  sameFormJson,
  validateAnswers,
} from './rules';
import type { RevalleFormQuestion } from './types';
import { ZRevalleFormDefinition } from './types';

// CPFs fictícios com dígitos válidos.
const CPF_A = '11144477735';
const CPF_B = '52998224725';

const person = (overrides: Partial<{ cpf: string; unit: string | null; sector: string | null }> = {}) => ({
  cpf: CPF_A,
  unit: 'Juazeiro',
  sector: '[JUAZEIRO] - Distribuição',
  ...overrides,
});

describe('isInAudience', () => {
  it('todos os ativos', () => {
    expect(isInAudience({ mode: 'ALL' }, person())).toBe(true);
  });

  it('unidade e setor sem diferenciar acento, maiúsculas e espaços', () => {
    const audience = { mode: 'FILTER' as const, units: ['juazeiro '], sectors: ['[juazeiro] - distribuicao'] };

    expect(isInAudience(audience, person())).toBe(true);
    expect(isInAudience(audience, person({ unit: 'Serrinha' }))).toBe(false);
    expect(isInAudience(audience, person({ sector: 'Armazém' }))).toBe(false);
  });

  it('lista vazia de setores vale qualquer setor da unidade', () => {
    expect(isInAudience({ mode: 'FILTER', units: ['Juazeiro'], sectors: [] }, person({ sector: null }))).toBe(true);
    expect(isInAudience({ mode: 'FILTER', units: [], sectors: ['Armazém'] }, person({ sector: 'ARMAZEM' }))).toBe(true);
  });

  it('lista de CPFs', () => {
    expect(isInAudience({ mode: 'CPFS', cpfs: [CPF_A] }, person({ cpf: '111.444.777-35' }))).toBe(true);
    expect(isInAudience({ mode: 'CPFS', cpfs: [CPF_A] }, person({ cpf: CPF_B }))).toBe(false);
  });
});

describe('parseCpfList', () => {
  it('aceita máscara, vírgulas e linhas vazias; tira repetidos; separa os inválidos', () => {
    const result = parseCpfList(`111.444.777-35\n\n ${CPF_B}, 11144477735 ; 123.456.789-00\nabc`);

    expect(result.cpfs).toEqual([CPF_A, CPF_B]);
    expect(result.invalid).toEqual(['123.456.789-00', 'abc']);
  });
});

describe('validateAnswers', () => {
  const questions: RevalleFormQuestion[] = [
    { id: 'nome', label: 'Apelido', type: 'SHORT_TEXT', required: true },
    { id: 'obs', label: 'Observação', type: 'LONG_TEXT', required: false },
    { id: 'turno', label: 'Turno', type: 'SINGLE', required: true, options: ['Manhã', 'Tarde'] },
    { id: 'dias', label: 'Dias', type: 'MULTI', required: false, options: ['Seg', 'Ter', 'Qua'] },
    { id: 'nota', label: 'Nota', type: 'SCORE', required: true },
    { id: 'quando', label: 'Data', type: 'DATE', required: false },
  ];

  it('aceita respostas válidas, limpa o texto e ignora o que não é pergunta', () => {
    const result = validateAnswers(questions, {
      nome: '  Fulano  ',
      turno: 'Tarde',
      dias: ['Qua', 'Seg', 'Seg'],
      nota: '8',
      quando: '2026-12-26',
      extra: 'x',
    });

    expect(result).toEqual({
      ok: true,
      answers: { nome: 'Fulano', turno: 'Tarde', dias: ['Seg', 'Qua'], nota: 8, quando: '2026-12-26' },
    });
  });

  it('recusa obrigatória vazia, opção que não existe, nota fora de 0–10 e data inválida', () => {
    const result = validateAnswers(questions, {
      nome: '   ',
      turno: 'Noite',
      dias: ['Dom'],
      nota: 11,
      quando: '2026-02-30',
    });

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.errors.map((error) => error.questionId).sort()).toEqual([
        'dias',
        'nome',
        'nota',
        'quando',
        'turno',
      ]);
    }
  });

  it('nota 0 é resposta, não vazio', () => {
    const result = validateAnswers([{ id: 'nota', label: 'Nota', type: 'SCORE', required: true }], { nota: 0 });

    expect(result).toEqual({ ok: true, answers: { nota: 0 } });
  });
});

describe('formIsOpen', () => {
  const now = new Date('2026-12-23T12:00:00Z');

  it('aberto, fechado à mão e prazo vencido', () => {
    expect(formIsOpen({ closedAt: null, closesAt: null }, now)).toBe(true);
    expect(formIsOpen({ closedAt: new Date('2026-12-22T00:00:00Z'), closesAt: null }, now)).toBe(false);
    expect(formIsOpen({ closedAt: null, closesAt: new Date('2026-12-23T11:59:00Z') }, now)).toBe(false);
    expect(formIsOpen({ closedAt: null, closesAt: new Date('2026-12-24T00:00:00Z') }, now)).toBe(true);
  });
});

describe('ZRevalleFormDefinition', () => {
  it('termo precisa de texto; formulário precisa de pergunta; filtro precisa de unidade ou setor', () => {
    expect(
      ZRevalleFormDefinition.safeParse({ kind: 'TERM_ACCEPT', title: 'Termo', audience: { mode: 'ALL' } }).success,
    ).toBe(false);
    expect(
      ZRevalleFormDefinition.safeParse({ kind: 'FORM', title: 'Pesquisa', audience: { mode: 'ALL' } }).success,
    ).toBe(false);
    expect(
      ZRevalleFormDefinition.safeParse({
        kind: 'TERM_ACCEPT',
        title: 'Termo',
        termText: 'Li e concordo.',
        audience: { mode: 'FILTER', units: [], sectors: [] },
      }).success,
    ).toBe(false);
  });

  it('escolha precisa de duas opções diferentes', () => {
    const parsed = ZRevalleFormDefinition.safeParse({
      kind: 'FORM',
      title: 'Pesquisa',
      audience: { mode: 'ALL' },
      questions: [{ id: 'q1', label: 'Turno', type: 'SINGLE', required: true, options: ['Manhã', 'manhã'] }],
    });

    expect(parsed.success).toBe(false);
  });
});

describe('buildFormSnapshot e formatAnswer', () => {
  it('mesma definição, mesmo texto', () => {
    const form = {
      kind: 'TERM_ACCEPT' as const,
      title: 'Assembleia',
      intro: '',
      termText: 'Trabalho no dia 26.',
      questions: [],
    };

    expect(buildFormSnapshot(form)).toBe(buildFormSnapshot({ ...form }));
    expect(buildFormSnapshot(form)).toContain('Termo:\nTrabalho no dia 26.');
  });

  it('lista vira texto separado por ponto e vírgula', () => {
    expect(formatAnswer(['Seg', 'Qua'])).toBe('Seg; Qua');
    expect(formatAnswer(0)).toBe('0');
    expect(formatAnswer(undefined)).toBe('');
  });
});

describe('sameFormJson', () => {
  it('ignora a ordem das chaves (o jsonb reordena) e chaves sem valor', () => {
    const saved = [{ type: 'SINGLE', id: 'q1', options: ['A', 'B'], label: 'Turno', required: true }];
    const sent = [{ id: 'q1', label: 'Turno', type: 'SINGLE', required: true, options: ['A', 'B'] }];

    expect(sameFormJson(saved, sent)).toBe(true);
    expect(sameFormJson([{ id: 'q2', label: 'X' }], [{ id: 'q2', label: 'X', options: undefined }])).toBe(true);
  });

  it('percebe pergunta, opção ou ordem diferente', () => {
    const base = [{ id: 'q1', label: 'Turno', options: ['A', 'B'] }];

    expect(sameFormJson(base, [{ id: 'q1', label: 'Turno', options: ['B', 'A'] }])).toBe(false);
    expect(sameFormJson(base, [{ id: 'q1', label: 'Turno?', options: ['A', 'B'] }])).toBe(false);
    expect(sameFormJson(base, [])).toBe(false);
  });
});
