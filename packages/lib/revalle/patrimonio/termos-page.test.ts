import { describe, expect, it } from 'vitest';

import {
  PATRIMONIO_TERMO_CSV_HEADER,
  PATRIMONIO_TERMO_KIND_LABELS,
  PATRIMONIO_TERMO_STATUS_LABELS,
  type PatrimonioTermoRow,
  patrimonioStatusWhere,
  patrimonioTermosCsv,
} from './termos-page';

const NOW = new Date('2026-12-21T15:00:00.000Z');

const row = (overrides: Partial<PatrimonioTermoRow> = {}): PatrimonioTermoRow => ({
  termoId: 'envelope_abc',
  kind: 'ENTREGA',
  title: 'Termo de entrega - Notebook 000123',
  signerName: 'Fulano de Tal',
  signerEmail: 'fulano@example.com',
  createdAt: '2026-12-20T13:00:00.000Z',
  sentAt: '2026-12-20T13:01:00.000Z',
  status: 'SIGNED',
  signedAt: '2026-12-20T14:00:00.000Z',
  reason: null,
  ...overrides,
});

describe('rótulos', () => {
  it('tipo e situação em português', () => {
    expect(PATRIMONIO_TERMO_KIND_LABELS).toEqual({ ENTREGA: 'Empréstimo', DEVOLUCAO: 'Devolução' });
    expect(PATRIMONIO_TERMO_STATUS_LABELS).toEqual({
      PENDING: 'Aguardando',
      SIGNED: 'Assinado',
      REJECTED: 'Recusado',
      CANCELLED: 'Cancelado',
      EXPIRED: 'Vencido',
    });
  });
});

describe('patrimonioStatusWhere (mesma regra de computeTermoStatus)', () => {
  it('Assinado é só o envelope concluído, mesmo excluído depois', () => {
    expect(patrimonioStatusWhere('SIGNED', NOW)).toEqual({ envelope: { status: 'COMPLETED' } });
  });

  it('Recusado: envelope recusado, ou quem assina recusou sem o envelope ter concluído', () => {
    expect(patrimonioStatusWhere('REJECTED', NOW)).toEqual({
      OR: [
        { envelope: { status: 'REJECTED' } },
        {
          envelope: {
            status: { notIn: ['COMPLETED', 'REJECTED', 'CANCELLED'] },
            deletedAt: null,
            recipients: { some: { role: 'SIGNER', signingStatus: 'REJECTED' } },
          },
        },
      ],
    });
  });

  it('Cancelado: excluído ou cancelado, nunca concluído nem recusado', () => {
    expect(patrimonioStatusWhere('CANCELLED', NOW)).toEqual({
      envelope: {
        status: { notIn: ['COMPLETED', 'REJECTED'] },
        OR: [{ deletedAt: { not: null } }, { status: 'CANCELLED' }],
      },
    });
  });

  it('Vencido e Aguardando dividem os pendentes pelo prazo do link', () => {
    const open = {
      status: { notIn: ['COMPLETED', 'REJECTED', 'CANCELLED', 'DRAFT'] },
      deletedAt: null,
      recipients: { none: { role: 'SIGNER', signingStatus: 'REJECTED' } },
    };

    expect(patrimonioStatusWhere('EXPIRED', NOW)).toEqual({
      envelope: {
        ...open,
        recipients: {
          ...open.recipients,
          some: { role: 'SIGNER', signingStatus: 'NOT_SIGNED', expiresAt: { lte: NOW } },
        },
      },
    });

    expect(patrimonioStatusWhere('PENDING', NOW)).toEqual({
      envelope: {
        ...open,
        NOT: { recipients: { some: { role: 'SIGNER', signingStatus: 'NOT_SIGNED', expiresAt: { lte: NOW } } } },
      },
    });
  });
});

describe('patrimonioTermosCsv', () => {
  it('cabeçalho, BOM, rótulos e datas no horário de Brasília', () => {
    const csv = patrimonioTermosCsv([row()]);
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(PATRIMONIO_TERMO_CSV_HEADER).toBe('tipo;titulo;colaborador;email;enviado_em;situacao;assinado_em;motivo');
    expect(lines[0]).toBe(PATRIMONIO_TERMO_CSV_HEADER);
    expect(lines[1]).toBe(
      'Empréstimo;Termo de entrega - Notebook 000123;Fulano de Tal;fulano@example.com;20/12/2026 10:01;Assinado;20/12/2026 11:00;',
    );
    expect(lines[2]).toBe('');
  });

  it('campo com ponto e vírgula vai entre aspas; motivo da recusa sai', () => {
    const csv = patrimonioTermosCsv([
      row({ kind: 'DEVOLUCAO', title: 'Celular; capa', status: 'REJECTED', signedAt: null, reason: 'Não é meu' }),
    ]);

    expect(csv).toContain('Devolução;"Celular; capa";');
    expect(csv).toContain(';Recusado;;Não é meu');
  });

  it('sem enviado_em usa a criação', () => {
    const csv = patrimonioTermosCsv([row({ sentAt: null, status: 'PENDING', signedAt: null })]);

    expect(csv).toContain(';20/12/2026 10:00;Aguardando;;');
  });
});
