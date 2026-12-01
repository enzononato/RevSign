import { describe, expect, it } from 'vitest';

import {
  defaultUnitOrder,
  hrSetorKey,
  matchesHrUnit,
  missingDefaultUnitNames,
  resolveHrSetorTeamName,
  setoresForUnit,
  slugifyTeamUrl,
  summarizeHrUnits,
  teamNameFromHrSetor,
} from './names';

describe('matchesHrUnit', () => {
  it('bate pelo nome sem acento nem maiúsculas e pelo fim como palavra inteira', () => {
    expect(matchesHrUnit('JUAZEIRO', 'Juazeiro')).toBe(true);
    expect(matchesHrUnit('Senhor do Bonfim', 'Bonfim')).toBe(true);
    expect(matchesHrUnit('  Ribeira  do Pombal ', 'Ribeira do Pombal')).toBe(true);
    expect(matchesHrUnit('Juazeiro do Norte', 'Juazeiro')).toBe(false);
    expect(matchesHrUnit('Petrolinas', 'Petrolina')).toBe(false);
    expect(matchesHrUnit('', 'Serrinha')).toBe(false);
  });

  it('bate pelo código exato do RH (v.28)', () => {
    expect(matchesHrUnit('RV-JZ', 'RV-JZ')).toBe(true);
    expect(matchesHrUnit(' rv-jz ', 'RV-JZ')).toBe(true);
    expect(matchesHrUnit('RV-JZ', 'Juazeiro')).toBe(false);
    expect(matchesHrUnit('RV-JZ', 'JZ')).toBe(false);
    expect(matchesHrUnit('RV-JZ2', 'RV-JZ')).toBe(false);
  });
});

describe('teamNameFromHrSetor', () => {
  it('tira o sufixo do código da unidade (inteiro ou a última parte)', () => {
    expect(teamNameFromHrSetor('ESTAGIO - JZ', 'RV-JZ')).toBe('Estágio');
    expect(teamNameFromHrSetor('ESTAGIO-JZ', 'RV-JZ')).toBe('Estágio');
    expect(teamNameFromHrSetor('ESTAGIO \u2013 JZ', 'RV-JZ')).toBe('Estágio');
    expect(teamNameFromHrSetor('ESTAGIO - RV-JZ', 'RV-JZ')).toBe('Estágio');
    expect(teamNameFromHrSetor('  ARMAZEM   -  jz ', 'RV-JZ')).toBe('Armazém');
    // Código escrito com espaços em volta do hífen.
    expect(teamNameFromHrSetor('ADM - RV - JZ', 'RV-JZ')).toBe('ADM');
    expect(teamNameFromHrSetor('ADM - RV-JZ', 'RV - JZ')).toBe('ADM');
  });

  it('não corta outro sufixo', () => {
    expect(teamNameFromHrSetor('ESTAGIO - PE', 'RV-JZ')).toBe('Estágio - PE');
    expect(teamNameFromHrSetor('COMERCIAL - EXTERNO', 'RV-JZ')).toBe('Comercial - Externo');
    expect(teamNameFromHrSetor('ESTAGIO JZ', 'RV-JZ')).toBe('Estágio JZ');
    expect(teamNameFromHrSetor('PRE-VENDA', 'RV-JZ')).toBe('PRE-Venda');
    expect(teamNameFromHrSetor('Pre-Venda', 'RV-JZ')).toBe('Pre-Venda');
    // Sem nada antes do sufixo, o nome fica.
    expect(teamNameFromHrSetor('- JZ', 'RV-JZ')).toBe('- JZ');
  });

  it('sem a unidade, só ajusta a caixa e os acentos', () => {
    expect(teamNameFromHrSetor('ESTAGIO - JZ')).toBe('Estágio - JZ');
    expect(teamNameFromHrSetor('LOGISTICA', null)).toBe('Logística');
  });

  it('Title Case pt-BR com palavras pequenas, siglas e "/"', () => {
    expect(teamNameFromHrSetor('RECURSOS HUMANOS', 'RV-JZ')).toBe('Recursos Humanos');
    expect(teamNameFromHrSetor('ADM/JOVEM APRENDIZ - JZ', 'RV-JZ')).toBe('ADM/Jovem Aprendiz');
    expect(teamNameFromHrSetor('SEGURANCA DO TRABALHO', 'RV-JZ')).toBe('Segurança do Trabalho');
    expect(teamNameFromHrSetor('ANALISE DE CREDITO E COBRANCA', 'RV-JZ')).toBe('Análise de Crédito E Cobrança');
    expect(teamNameFromHrSetor('TI', 'RV-JZ')).toBe('TI');
    expect(teamNameFromHrSetor('DP E RH', 'RV-JZ')).toBe('DP E RH');
    expect(teamNameFromHrSetor('CD - SAC - PCP', 'RV-JZ')).toBe('CD - SAC - PCP');
    expect(teamNameFromHrSetor('SESMT/CIPA', 'RV-JZ')).toBe('SESMT/CIPA');
    expect(teamNameFromHrSetor('DE OLHO EM ENTREGA', 'RV-JZ')).toBe('De Olho em Entrega');
    expect(teamNameFromHrSetor('VENDAS A', 'RV-JZ')).toBe('Vendas A');
    expect(teamNameFromHrSetor('TURNO 2', 'RV-JZ')).toBe('Turno 2');
    // Letra solta no meio fica maiúscula (designação de equipe); palavra de ligação com 2 letras ou mais, minúscula.
    expect(teamNameFromHrSetor('EQUIPE A - TURNO 1', 'RV-JZ')).toBe('Equipe A - Turno 1');
    expect(teamNameFromHrSetor('ATENDIMENTO AO CLIENTE', 'RV-JZ')).toBe('Atendimento ao Cliente');
    expect(teamNameFromHrSetor('VENDAS NO VAREJO', 'RV-JZ')).toBe('Vendas no Varejo');
    // Palavra toda em maiúsculas com até 3 letras fica (sigla ou numeral).
    expect(teamNameFromHrSetor('PDV - JZ', 'RV-JZ')).toBe('PDV');
    expect(teamNameFromHrSetor('TRADE MKT', 'RV-JZ')).toBe('Trade MKT');
    expect(teamNameFromHrSetor('MOTORISTA II', 'RV-JZ')).toBe('Motorista II');
    expect(teamNameFromHrSetor('Motorista Ii', 'RV-JZ')).toBe('Motorista Ii');
  });

  it('põe acento nas palavras comuns de setor', () => {
    const cases: [string, string][] = [
      ['ESTAGIO', 'Estágio'],
      ['ARMAZEM', 'Armazém'],
      ['LOGISTICA', 'Logística'],
      ['ADMINISTRACAO', 'Administração'],
      ['MANUTENCAO', 'Manutenção'],
      ['OPERACAO', 'Operação'],
      ['OPERACOES', 'Operações'],
      ['DISTRIBUICAO', 'Distribuição'],
      ['EXPEDICAO', 'Expedição'],
      ['INFORMACAO', 'Informação'],
      ['CREDITO', 'Crédito'],
      ['COBRANCA', 'Cobrança'],
      ['JURIDICO', 'Jurídico'],
      ['SEGURANCA', 'Segurança'],
      ['SERVICOS', 'Serviços'],
      ['GESTAO', 'Gestão'],
      ['PRODUCAO', 'Produção'],
      ['PATRIMONIO', 'Patrimônio'],
      ['TECNICO', 'Técnico'],
      ['MECANICA', 'Mecânica'],
      ['ELETRICA', 'Elétrica'],
      ['TRANSITO', 'Trânsito'],
      ['SAUDE', 'Saúde'],
      ['COMERCIO', 'Comércio'],
      ['ANALISE', 'Análise'],
      ['CONTABIL', 'Contábil'],
      ['FISCAL', 'Fiscal'],
      ['TRAFEGO', 'Tráfego'],
      ['VEICULOS', 'Veículos'],
      ['PREVENCAO', 'Prevenção'],
      ['CONFERENCIA', 'Conferência'],
      ['RECEPCAO', 'Recepção'],
      ['VIGILANCIA', 'Vigilância'],
      ['DIRETORIA', 'Diretoria'],
    ];

    for (const [setor, name] of cases) {
      expect(teamNameFromHrSetor(setor, 'RV-JZ')).toBe(name);
    }

    expect(teamNameFromHrSetor('MANUTENCAO DE VEICULOS - JZ', 'RV-JZ')).toBe('Manutenção de Veículos');
    expect(teamNameFromHrSetor('LOGÍSTICA', 'RV-JZ')).toBe('Logística');
  });

  it('nome que já é de time fica igual (idempotente)', () => {
    for (const name of ['Estágio', 'Recursos Humanos', 'ADM/Jovem Aprendiz', 'Administrativo', 'Logística', 'TI']) {
      expect(teamNameFromHrSetor(name, 'RV-JZ')).toBe(name);
      expect(teamNameFromHrSetor(teamNameFromHrSetor(name, 'RV-JZ'), 'RV-JZ')).toBe(name);
    }
  });
});

describe('hrSetorKey', () => {
  it('compara setor e time sem o sufixo do código, sem acento nem maiúsculas', () => {
    expect(hrSetorKey('ESTAGIO - JZ', 'RV-JZ')).toBe('estagio');
    expect(hrSetorKey('Estágio', 'RV-JZ')).toBe('estagio');
    expect(hrSetorKey('ESTAGIO', 'RV-JZ')).toBe(hrSetorKey('Estagio - RV-JZ', 'RV-JZ'));
    expect(hrSetorKey('ESTAGIO - PE', 'RV-JZ')).toBe('estagio - pe');
  });
});

describe('defaultUnitOrder', () => {
  it('ordena pelas 7 pela chave do RH ou pelo nome', () => {
    expect(defaultUnitOrder({ name: 'Juazeiro', hrUnitName: 'RV-JZ' })).toBe(0);
    expect(defaultUnitOrder({ name: 'Unidade X', hrUnitName: 'Serrinha' })).toBe(6);
    expect(defaultUnitOrder({ name: 'Outra', hrUnitName: 'RV-XX' })).toBe(7);
  });
});

describe('setoresForUnit', () => {
  it('devolve os setores distintos da unidade, em ordem', () => {
    const pairs = [
      { unidade: 'Juazeiro', setor: 'Recursos Humanos' },
      { unidade: 'Juazeiro', setor: 'Administrativo' },
      { unidade: 'juazeiro', setor: 'administrativo' },
      { unidade: 'Petrolina', setor: 'Comercial' },
    ];

    expect(setoresForUnit(pairs, 'Juazeiro')).toEqual(['Administrativo', 'Recursos Humanos']);
    expect(setoresForUnit(pairs, 'Serrinha')).toEqual([]);
  });

  it('ignora setor só de desligados; afastado e sem situação contam como ativos', () => {
    const pairs = [
      { unidade: 'Senhor do Bonfim', setor: 'Logística', situacao: 'desligado' },
      { unidade: 'Senhor do Bonfim', setor: 'Entrega', situacao: 'afastado' },
      { unidade: 'Senhor do Bonfim', setor: 'Comercial', situacao: null },
      { unidade: 'Senhor do Bonfim', setor: 'Vendas', situacao: 'Demitido' },
      { unidade: 'Senhor do Bonfim', setor: 'Vendas', situacao: 'ativo' },
    ];

    expect(setoresForUnit(pairs, 'Bonfim')).toEqual(['Comercial', 'Entrega', 'Vendas']);
  });

  it('pelo código do RH, com o nome do time ajustado e sem repetir (v.28)', () => {
    const pairs = [
      { unidade: 'RV-JZ', setor: 'ESTAGIO - JZ', situacao: 'ativo' },
      { unidade: 'RV-JZ', setor: 'Estagio', situacao: 'ativo' },
      { unidade: 'RV-JZ', setor: 'ARMAZEM - JZ', situacao: 'ativo' },
      { unidade: 'RV-JZ', setor: 'ADM/JOVEM APRENDIZ - JZ', situacao: null },
      { unidade: 'RV-JZ', setor: 'COMERCIAL - JZ', situacao: 'desligado' },
      { unidade: 'RV-PE', setor: 'VENDAS - PE', situacao: 'ativo' },
    ];

    expect(setoresForUnit(pairs, 'RV-JZ')).toEqual(['ADM/Jovem Aprendiz', 'Armazém', 'Estágio']);
    expect(setoresForUnit(pairs, 'Juazeiro')).toEqual([]);
  });
});

describe('slugifyTeamUrl', () => {
  it('gera endereço de time válido', () => {
    expect(slugifyTeamUrl('Juazeiro Logística')).toBe('juazeiro-logistica');
    expect(slugifyTeamUrl('Ribeira do Pombal Recursos Humanos')).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(slugifyTeamUrl('Ribeira do Pombal Recursos Humanos').length).toBeLessThanOrEqual(24);
  });
});

describe('summarizeHrUnits', () => {
  it('soma só as pessoas ativas por unidade (afastado e sem situação contam), sem repetir a unidade', () => {
    expect(
      summarizeHrUnits([
        { unidade: 'RV-JZ', situacao: 'ativo', pessoas: 300 },
        { unidade: 'RV-JZ', situacao: 'afastado', pessoas: 4 },
        { unidade: 'RV-JZ', situacao: 'desligado', pessoas: 50 },
        { unidade: 'rv-jz ', situacao: null, pessoas: 60 },
        { unidade: 'RV-BF', situacao: 'Demitido', pessoas: 2 },
        { unidade: '  ', situacao: 'ativo', pessoas: 9 },
      ]),
    ).toEqual([
      { unidade: 'RV-BF', activePeople: 0 },
      { unidade: 'RV-JZ', activePeople: 364 },
    ]);
  });
});

describe('resolveHrSetorTeamName', () => {
  it('acha o time pelo nome igual e, senão, sem o sufixo do código dos dois lados', () => {
    const teams = ['ESTAGIO - JZ', 'Armazém', 'Comercial'];

    expect(resolveHrSetorTeamName('Estágio', teams, 'RV-JZ')).toBe('ESTAGIO - JZ');
    expect(resolveHrSetorTeamName('ARMAZEM - JZ', teams, 'RV-JZ')).toBe('Armazém');
    expect(resolveHrSetorTeamName('comercial', teams, 'RV-JZ')).toBe('Comercial');
    expect(resolveHrSetorTeamName('Logística', teams, 'RV-JZ')).toBeNull();
    expect(resolveHrSetorTeamName(null, teams, 'RV-JZ')).toBeNull();
    // O nome igual vence.
    expect(resolveHrSetorTeamName('Estagio - JZ', ['Estágio', 'Estagio - JZ'], 'RV-JZ')).toBe('Estagio - JZ');
  });
});

describe('missingDefaultUnitNames', () => {
  it('reconhece a unidade pela chave do RH ou pelo nome (depois de trocar para o código)', () => {
    expect(
      missingDefaultUnitNames([
        { name: 'Juazeiro', hrUnitName: 'RV-JZ' },
        { name: 'Unidade Bonfim', hrUnitName: 'Bonfim' },
        { name: 'Petrolina', hrUnitName: 'Petrolina' },
      ]),
    ).toEqual(['Ribeira do Pombal', 'Paulo Afonso', 'Alagoinhas', 'Serrinha']);
  });
});
