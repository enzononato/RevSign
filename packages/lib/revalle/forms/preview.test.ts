import { describe, expect, it } from 'vitest';

import { FORM_PREVIEW_SAMPLE_IDENTITY, formPreviewIdentityError, toFormPreviewData } from './preview';

describe('pré-visualização do formulário', () => {
  it('limpa o rascunho pela metade sem perder o que está pronto', () => {
    const data = toFormPreviewData({
      kind: 'FORM',
      title: '  ',
      intro: 'Oi',
      termText: 'ignorado',
      questions: [
        { id: 'a', label: 'Seu turno', type: 'SINGLE', required: true, options: ['Manhã', ' ', 'Manhã', 'Tarde'] },
        { id: 'b', label: '', type: 'SHORT_TEXT', required: false },
        { id: 'c', label: 'Escolha', type: 'MULTI', required: true, options: [] },
        { id: 'd', label: 'Hack', type: 'SCRIPT', required: true },
        'lixo',
      ],
    });

    expect(data?.title).toBe('Formulário sem título');
    expect(data?.termText).toBeNull();
    expect(data?.questions.map((question) => question.id)).toEqual(['a', 'b', 'c']);
    expect(data?.questions[0].options).toEqual(['Manhã', 'Tarde']);
    expect(data?.questions[1].label).toBe('Pergunta sem texto');
    expect(data?.questions[2].options).toEqual(['Opção 1', 'Opção 2']);
  });

  it('termo com assinatura não tem perguntas; tipo desconhecido não abre', () => {
    const data = toFormPreviewData({
      kind: 'TERM_SIGN',
      title: 'Uniforme',
      termText: 'Recebi.',
      questions: [{ id: 'a', label: 'X', type: 'SHORT_TEXT', required: true }],
    });

    expect(data?.questions).toEqual([]);
    expect(data?.termText).toBe('Recebi.');
    expect(toFormPreviewData({ kind: 'OUTRO' })).toBeNull();
    expect(toFormPreviewData(null)).toBeNull();
  });

  it('a conferência só olha o formato', () => {
    expect(
      formPreviewIdentityError(FORM_PREVIEW_SAMPLE_IDENTITY.cpf, FORM_PREVIEW_SAMPLE_IDENTITY.birthDate),
    ).toBeNull();
    expect(formPreviewIdentityError('111.111.111-11', '01/01/1990')).not.toBeNull();
    expect(formPreviewIdentityError('529.982.247-25', '31/02/1990')).not.toBeNull();
  });
});
