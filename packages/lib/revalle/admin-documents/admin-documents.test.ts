import { describe, expect, it } from 'vitest';

import {
  adminDocumentFiltersError,
  adminDocumentFiltersToParams,
  isAdminDocumentUnit,
  parseAdminDocumentCode,
  parseAdminDocumentParams,
  readAdminDocumentParams,
} from './filters';
import { type AdminDocumentRow, buildAdminDocumentsCsv, signatureSummary, unitTeamLabel } from './row';

const signer = (name: string, signingStatus: 'NOT_SIGNED' | 'SIGNED' | 'REJECTED' = 'NOT_SIGNED') => ({
  name,
  email: `${name.split(' ')[0].toLowerCase()}@empresa.test`,
  signingStatus,
});

describe('filtros na URL', () => {
  it('vai e volta', () => {
    const filters = {
      query: 'contrato',
      from: '2026-11-01',
      to: '2026-11-30',
      organisationId: 'org_1',
      team: 'Financeiro',
      situation: 'DRAFT',
      type: 'NOTA_FISCAL',
    } as const;

    expect(readAdminDocumentParams(adminDocumentFiltersToParams(filters))).toEqual(filters);
  });

  it('aceita o `term` antigo e prefere a busca nova', () => {
    expect(readAdminDocumentParams(new URLSearchParams('term=user:12')).query).toBe('user:12');
    expect(readAdminDocumentParams(new URLSearchParams('term=user:12&busca=nota')).query).toBe('nota');
  });

  it('valor inválido: a tela ignora, a planilha recusa', () => {
    const params = new URLSearchParams('situacao=QUALQUER&de=2026-13-45&tipo=NOTA_FISCAL');

    expect(readAdminDocumentParams(params)).toEqual({ type: 'NOTA_FISCAL' });
    expect(parseAdminDocumentParams(params).success).toBe(false);
  });

  it('v.60: a revenda vai para `?revenda=` e o `?unidade=` antigo ainda é lido', () => {
    expect(adminDocumentFiltersToParams({ organisationId: 'org_1' }).toString()).toBe('revenda=org_1');
    expect(readAdminDocumentParams(new URLSearchParams('revenda=juazeiro')).organisationId).toBe('juazeiro');
    expect(readAdminDocumentParams(new URLSearchParams('unidade=org_1')).organisationId).toBe('org_1');
    expect(readAdminDocumentParams(new URLSearchParams('unidade=org_1&revenda=org_2')).organisationId).toBe('org_2');
  });

  it('v.60: a unidade da revenda pelo id ou pelo url', () => {
    const unit = { organisationId: 'org_1', url: 'juazeiro' };

    expect(isAdminDocumentUnit(unit, 'org_1')).toBe(true);
    expect(isAdminDocumentUnit(unit, 'juazeiro')).toBe(true);
    expect(isAdminDocumentUnit(unit, 'petrolina')).toBe(false);
    expect(isAdminDocumentUnit(unit, undefined)).toBe(false);
  });

  it('datas trocadas', () => {
    expect(adminDocumentFiltersError({ from: '2026-12-02', to: '2026-12-01' })).not.toBeNull();
    expect(adminDocumentFiltersError({ from: '2026-12-01', to: '2026-12-01' })).toBeNull();
  });
});

describe('busca por código', () => {
  it('reconhece os códigos de sempre', () => {
    expect(parseAdminDocumentCode('user:12')).toEqual({ kind: 'USER', id: 12 });
    expect(parseAdminDocumentCode('team:3')).toEqual({ kind: 'TEAM', id: 3 });
    expect(parseAdminDocumentCode('recipient:9')).toEqual({ kind: 'RECIPIENT_ID', id: 9 });
    expect(parseAdminDocumentCode('recipient:maria')).toEqual({ kind: 'RECIPIENT_TEXT', value: 'maria' });
    expect(parseAdminDocumentCode('envelope_abc')).toEqual({ kind: 'ENVELOPE', value: 'envelope_abc' });
    expect(parseAdminDocumentCode('document_5')).toEqual({ kind: 'DOCUMENT', value: 'document_5' });
  });

  it('código impossível não vira texto livre; texto livre não é código', () => {
    expect(parseAdminDocumentCode('user:abc')).toEqual({ kind: 'NOTHING' });
    expect(parseAdminDocumentCode('team:99999999999')).toEqual({ kind: 'NOTHING' });
    expect(parseAdminDocumentCode('recipient:')).toEqual({ kind: 'NOTHING' });
    expect(parseAdminDocumentCode('contrato de maria')).toBeNull();
  });
});

describe('signatureSummary', () => {
  it('conta e diz quem falta', () => {
    expect(signatureSummary([signer('Ana', 'SIGNED'), signer('Bia', 'SIGNED'), signer('Maria Souza')])).toBe(
      '2 de 3, falta Maria',
    );
    expect(signatureSummary([signer('Ana'), signer('Bia')])).toBe('0 de 2, faltam Ana e Bia');
    expect(signatureSummary([signer('Ana'), signer('Bia'), signer('Caio'), signer('Davi'), signer('Eva')])).toBe(
      '0 de 5, faltam Ana, Bia e mais 3',
    );
  });

  it('todos assinaram, alguém recusou, ninguém para assinar', () => {
    expect(signatureSummary([signer('Ana', 'SIGNED')])).toBe('1 de 1');
    expect(signatureSummary([signer('Ana', 'SIGNED'), signer('Bia', 'REJECTED'), signer('Caio')])).toBe(
      '1 de 3, Bia recusou',
    );
    expect(signatureSummary([])).toBe('Ninguém para assinar');
  });
});

describe('planilha', () => {
  const row: AdminDocumentRow = {
    id: 'envelope_1',
    title: '=HYPERLINK("http://x")',
    date: new Date('2026-12-02T15:00:00Z'),
    type: 'APENAS_ASSINAR',
    senderName: '+Fulano',
    senderEmail: '@empresa.test',
    unitName: '-Unidade',
    teamName: 'Time; A',
    situation: 'PENDING',
    signers: [signer('Maria')],
  };

  it('nenhuma célula começa como fórmula, e o ponto e vírgula vai entre aspas', () => {
    const [header, line] = buildAdminDocumentsCsv([row]).replace('﻿', '').split('\r\n');

    expect(header.split(';')).toHaveLength(10);
    expect(line).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(line).toContain(";'+Fulano;'@empresa.test;'-Unidade;\"Time; A\";Pendente;0 de 1, falta Maria");
  });

  it('fora das unidades, espaço pessoal', () => {
    expect(unitTeamLabel({ unitName: null, teamName: 'Personal' })).toBe('Espaço pessoal');
    expect(unitTeamLabel({ unitName: 'Juazeiro', teamName: 'ADM' })).toBe('Juazeiro · ADM');
  });
});
