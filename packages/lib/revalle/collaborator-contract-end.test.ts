import { describe, expect, it } from 'vitest';

import {
  COLLABORATOR_CONTRACT_END_REASON_MESSAGE,
  collaboratorContractEndBlocker,
  collaboratorDocStatus,
  effectiveCollaboratorContractStatus,
  normalizeCollaboratorContractEndReason,
  REVALLE_COLLABORATOR_CONTRACT_STATUS_LABELS,
  REVALLE_COLLABORATOR_STATUS_LABELS,
} from './collaborator-contract';
import { buildCollaboratorCsv, buildCollaboratorHistory } from './collaborator-contract-history';

// REVALLE (v.46): "Encerrar contrato": a situação "Encerrado", o motivo e quem pode ser encerrado.

describe('collaboratorDocStatus with an ended contract', () => {
  it('an ended row is "Encerrado", whatever was read or queued', () => {
    for (const readStatus of ['NOT_OPENED', 'OPENED', null]) {
      expect(collaboratorDocStatus({ queueStatus: 'ENDED', signingStatus: 'NOT_SIGNED', readStatus })).toBe('ENDED');
    }

    expect(collaboratorDocStatus({ queueStatus: 'ENDED', signingStatus: null, readStatus: null })).toBe('ENDED');
  });

  it('who signed at the same moment stays signed', () => {
    expect(collaboratorDocStatus({ queueStatus: 'ENDED', signingStatus: 'SIGNED', readStatus: 'OPENED' })).toBe(
      'SIGNED',
    );
  });

  it('labels in plain Portuguese', () => {
    expect(REVALLE_COLLABORATOR_STATUS_LABELS.ENDED).toBe('Encerrado');
    expect(REVALLE_COLLABORATOR_CONTRACT_STATUS_LABELS.ENDED).toBe('Encerrado');
  });
});

describe('effectiveCollaboratorContractStatus', () => {
  it('an ended contract stays ended (never "Concluído", "Enviando" or "Pausado")', () => {
    for (const paused of [true, false]) {
      for (const isBuilding of [true, false]) {
        expect(
          effectiveCollaboratorContractStatus({ status: 'ENDED', paused, total: 3, finished: 3, isBuilding }),
        ).toBe('ENDED');
        expect(
          effectiveCollaboratorContractStatus({ status: 'ENDED', paused, total: 3, finished: 0, isBuilding }),
        ).toBe('ENDED');
      }
    }
  });
});

describe('normalizeCollaboratorContractEndReason', () => {
  it('trims and accepts 3 to 300 characters', () => {
    expect(normalizeCollaboratorContractEndReason('  Termo substituído  ')).toBe('Termo substituído');
    expect(normalizeCollaboratorContractEndReason('abc')).toBe('abc');
    expect(normalizeCollaboratorContractEndReason('x'.repeat(300))).toBe('x'.repeat(300));
  });

  it('refuses empty, too short (after trim) and too long reasons', () => {
    for (const reason of [undefined, null, '', '   ', 'ab', '  ab  ', 'x'.repeat(301)]) {
      expect(normalizeCollaboratorContractEndReason(reason)).toBeNull();
    }
  });

  it('the message says the limits', () => {
    expect(COLLABORATOR_CONTRACT_END_REASON_MESSAGE).toBe('Escreva o motivo, de 3 a 300 caracteres.');
  });
});

describe('collaboratorContractEndBlocker', () => {
  it('a sent contract can be ended in any state but draft and ended', () => {
    for (const status of [
      'AWAITING_REPRESENTATIVE',
      'SENDING',
      'PAUSED',
      'COMPLETED',
      'REJECTED_BY_REPRESENTATIVE',
    ] as const) {
      expect(collaboratorContractEndBlocker(status)).toBeNull();
    }
  });

  it('draft and ended are refused with a clear message', () => {
    expect(collaboratorContractEndBlocker('DRAFT')).toBe('Rascunho não foi enviado: não há o que encerrar.');
    expect(collaboratorContractEndBlocker('ENDED')).toBe('Este contrato já foi encerrado.');
  });
});

describe('"Baixar situação" and "Ver histórico" of an ended document', () => {
  it('the CSV situation column says "Encerrado"', () => {
    const csv = buildCollaboratorCsv([
      {
        name: 'Ana',
        email: 'a@x.com',
        cpf: '39053344705',
        status: 'ENDED',
        failureCode: null,
        queuedAt: new Date('2026-12-10T12:00:00Z'),
        sentAt: new Date('2026-12-10T13:00:00Z'),
        openedAt: null,
        signedAt: null,
        rejectedAt: null,
        resendCount: 0,
        failedAt: null,
        costCenter: null,
      },
    ]);

    const [, line] = csv.split('\r\n');

    expect(line.split(';')[3]).toBe('Encerrado');
    expect(line).not.toContain('39053344705');
  });

  it('the history shows "Contrato encerrado pela empresa" without the reason or who ended it', () => {
    const events = buildCollaboratorHistory(
      [
        {
          id: 'log-1',
          type: 'REVALLE_COLLABORATOR_CONTRACT_ENDED',
          createdAt: new Date('2026-12-15T12:00:00Z'),
          data: { contractId: 'c1', newTermNotice: true },
          email: 'admin@revalle.com.br',
          ipAddress: '10.0.0.1',
          userAgent: 'Mozilla/5.0',
        },
      ],
      { id: 7, email: 'maria@revalle.com.br' },
    );

    expect(events).toEqual([
      {
        id: 'log-1',
        at: new Date('2026-12-15T12:00:00Z'),
        kind: 'CONTRACT_ENDED',
        label: 'Contrato encerrado pela empresa',
        detail: null,
        ipAddress: null,
        userAgent: null,
      },
    ]);
  });
});
