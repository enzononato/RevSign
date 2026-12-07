import { describe, expect, it } from 'vitest';

import {
  buildCollaboratorContractLine,
  buildCollaboratorStatusCsv,
  bulkSendFailureLabel,
  collaboratorDocStatus,
  dedupeCollaboratorRows,
  effectiveCollaboratorContractStatus,
  revalleBulkSendBatchSize,
  revalleBulkSendPerHour,
} from './collaborator-contract';

describe('revalleBulkSendPerHour', () => {
  it('default is 60 per hour; invalid, zero or negative values use it', () => {
    for (const value of [undefined, '', 'abc', '0', '-20', 'NaN', 'Infinity']) {
      expect(revalleBulkSendPerHour(value)).toBe(60);
    }
  });

  it('reads the configured rate, rounding down', () => {
    expect(revalleBulkSendPerHour(' 100 ')).toBe(100);
    expect(revalleBulkSendPerHour('99.9')).toBe(99);
  });
});

describe('revalleBulkSendBatchSize', () => {
  const hour = (raw: string | undefined) =>
    Array.from({ length: 60 }, (_, minute) => revalleBulkSendBatchSize(raw, minute));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

  it('default sends one per minute, 60 in the hour', () => {
    expect(hour(undefined).every((size) => size === 1)).toBe(true);
    expect(hour('60').every((size) => size === 1)).toBe(true);
  });

  it('spreads the hourly rate over the minutes, exactly', () => {
    for (const raw of ['1', '7', '30', '59', '61', '100', '400']) {
      expect(sum(hour(raw))).toBe(Number(raw));
      expect(Math.max(...hour(raw)) - Math.min(...hour(raw))).toBeLessThanOrEqual(1);
    }
  });

  it('30 per hour sends one every other minute', () => {
    expect(hour('30').slice(0, 4)).toEqual([0, 1, 0, 1]);
  });

  it('wraps minutes outside 0-59', () => {
    expect(revalleBulkSendBatchSize('100', 61)).toBe(revalleBulkSendBatchSize('100', 1));
    expect(revalleBulkSendBatchSize('100', -1)).toBe(revalleBulkSendBatchSize('100', 59));
  });
});

describe('dedupeCollaboratorRows', () => {
  it('keeps the first row of each e-mail and counts the repeated ones', () => {
    const result = dedupeCollaboratorRows([
      { name: ' Ana ', email: 'Ana@Revalle.com.br' },
      { name: 'Bruno', email: 'bruno@revalle.com.br' },
      { name: 'Ana de novo', email: ' ana@revalle.com.br ' },
      { name: '', email: 'BRUNO@revalle.com.br' },
    ]);

    expect(result.duplicates).toBe(2);
    expect(result.rows).toEqual([
      { name: 'Ana', email: 'ana@revalle.com.br' },
      { name: 'Bruno', email: 'bruno@revalle.com.br' },
    ]);
  });

  it('missing names become empty strings', () => {
    expect(dedupeCollaboratorRows([{ email: 'a@b.com' }]).rows).toEqual([{ name: '', email: 'a@b.com' }]);
  });
});

describe('buildCollaboratorContractLine', () => {
  it('names the representative, the date in Brasília time and the verification code', () => {
    expect(
      buildCollaboratorContractLine({
        representativeName: 'Maria Souza',
        signedAt: new Date('2026-11-23T17:05:00Z'),
        verificationCode: 'ABCD-EFGH',
      }),
    ).toBe('Assinado pela empresa: Maria Souza em 23/11/2026 14:05 (horário de Brasília), código ABCD-EFGH');
  });

  it('falls back to "Representante" without a name', () => {
    expect(
      buildCollaboratorContractLine({
        representativeName: ' ',
        signedAt: '2026-11-23T17:05:00Z',
        verificationCode: 'X',
      }),
    ).toMatch(/^Assinado pela empresa: Representante em /);
  });
});

describe('collaboratorDocStatus', () => {
  it('queue status wins until the document is sent', () => {
    expect(
      collaboratorDocStatus({
        queueStatus: 'QUEUED',
        signingStatus: 'NOT_SIGNED',
        readStatus: null,
      }),
    ).toBe('QUEUED');
    expect(
      collaboratorDocStatus({
        queueStatus: 'FAILED',
        signingStatus: 'NOT_SIGNED',
        readStatus: null,
      }),
    ).toBe('FAILED');
  });

  it('after sending, signed / rejected / opened / sent', () => {
    expect(
      collaboratorDocStatus({
        queueStatus: 'SENT',
        signingStatus: 'SIGNED',
        readStatus: 'OPENED',
      }),
    ).toBe('SIGNED');
    expect(
      collaboratorDocStatus({
        queueStatus: 'SENT',
        signingStatus: 'REJECTED',
        readStatus: 'OPENED',
      }),
    ).toBe('REJECTED');
    expect(
      collaboratorDocStatus({
        queueStatus: 'SENT',
        signingStatus: 'NOT_SIGNED',
        readStatus: 'OPENED',
      }),
    ).toBe('OPENED');
    expect(
      collaboratorDocStatus({
        queueStatus: 'SENT',
        signingStatus: 'NOT_SIGNED',
        readStatus: 'NOT_OPENED',
      }),
    ).toBe('SENT');
  });
});

describe('buildCollaboratorStatusCsv', () => {
  it('nome;email;situação;data with BOM, failure reason and neutralised formulas', () => {
    const csv = buildCollaboratorStatusCsv([
      {
        name: '=HYPERLINK("x")',
        email: 'a@revalle.com.br',
        status: 'SIGNED',
        failureCode: null,
        date: new Date('2026-11-23T17:05:00Z'),
      },
      {
        name: 'Bruno',
        email: 'b@revalle.com.br',
        status: 'FAILED',
        failureCode: 'MISSING_SIGNATURE_FIELD',
        date: null,
      },
    ]);

    expect(csv.startsWith('﻿nome;email;situação;data\r\n')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")";a@revalle.com.br;Assinado;23/11/2026 14:05\r\n`);
    expect(csv).toContain('Bruno;b@revalle.com.br;Falhou: Falta a posição da assinatura do colaborador no modelo;\r\n');
  });
});

describe('v.22 contract page', () => {
  it('the status CSV carries the CPF masked, never in full', () => {
    const csv = buildCollaboratorStatusCsv(
      [
        {
          name: 'Ana',
          email: 'a@x.com',
          cpf: '39053344705',
          status: 'SENT',
          failureCode: null,
          date: null,
        },
      ],
      { withMaskedCpf: true },
    );

    expect(csv).toBe('﻿nome;email;CPF;situação;data\r\nAna;a@x.com;***.533.447-**;Enviado;\r\n');
  });

  it('is completed only once every document was created and answered', () => {
    const base = { status: 'SENDING' as const, paused: false, total: 3 };

    expect(
      effectiveCollaboratorContractStatus({
        ...base,
        finished: 3,
        isBuilding: false,
      }),
    ).toBe('COMPLETED');
    expect(
      effectiveCollaboratorContractStatus({
        ...base,
        finished: 3,
        isBuilding: true,
      }),
    ).toBe('SENDING');
    expect(
      effectiveCollaboratorContractStatus({
        ...base,
        paused: true,
        finished: 1,
        isBuilding: false,
      }),
    ).toBe('PAUSED');
    expect(
      effectiveCollaboratorContractStatus({
        ...base,
        status: 'AWAITING_REPRESENTATIVE',
        finished: 0,
        isBuilding: false,
      }),
    ).toBe('AWAITING_REPRESENTATIVE');
  });
});

describe('bulkSendFailureLabel', () => {
  it('unknown codes keep the code, never a message', () => {
    expect(bulkSendFailureLabel('SOMETHING')).toBe('Erro no envio (SOMETHING)');
    expect(bulkSendFailureLabel(null)).toBe('Erro no envio');
  });
});
