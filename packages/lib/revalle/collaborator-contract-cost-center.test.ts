import { describe, expect, it } from 'vitest';

import { costCenterOf, costCentersByCpf, summarizeCostCenters } from './collaborator-contract-cost-center';

describe('centro de custo do contrato para colaboradores', () => {
  it('vale o departamento por inteiro; sem ele, o setor; vazio é sem centro', () => {
    expect(costCenterOf({ departamento: '[JUAZEIRO] - Entrega', setor: 'Distribuição' })).toBe('[JUAZEIRO] - Entrega');
    expect(costCenterOf({ departamento: ' ', setor: 'Armazém' })).toBe('Armazém');
    expect(costCenterOf({ setor: 'Armazém' })).toBe('Armazém');
    expect(costCenterOf({ departamento: null, setor: ' ' })).toBeNull();
  });

  it('junta espaços repetidos, para o mesmo centro não aparecer duas vezes', () => {
    expect(costCenterOf({ departamento: '[SERRINHA] - Jovem  Aprendiz', setor: null })).toBe(
      '[SERRINHA] - Jovem Aprendiz',
    );
  });

  it('conta as pessoas do contrato por centro, em ordem, e quem está sem (também sem CPF)', () => {
    const byCpf = costCentersByCpf([
      { cpf: '1', departamento: '[SERRINHA] - Vendas', setor: null },
      { cpf: '2', departamento: '[ALAGOINHAS] - Vendas', setor: null },
      { cpf: '3', departamento: '[SERRINHA] - Vendas', setor: null },
      { cpf: '4', departamento: null, setor: null },
      { cpf: '9', departamento: 'Fora do contrato', setor: null },
    ]);

    expect(summarizeCostCenters(['1', '2', '3', '4', '5', null], byCpf)).toEqual({
      options: [
        { name: '[ALAGOINHAS] - Vendas', people: 1 },
        { name: '[SERRINHA] - Vendas', people: 2 },
      ],
      without: 3,
    });
  });
});
