import { describe, expect, it } from 'vitest';

import {
  bulkFailureReasonOf,
  canManageDocumentDeletion,
  describeBulkFailures,
  isDocumentWaitingFor,
  isSignedDocument,
} from './document-deletion';

const person = (signingStatus: string, role = 'SIGNER', email = 'ana@revalle.com.br') => ({
  role,
  signingStatus,
  email,
});

describe('isSignedDocument', () => {
  it('concluído é assinado, em qualquer caso', () => {
    expect(isSignedDocument({ status: 'COMPLETED', recipients: [] })).toBe(true);
  });

  it.each(['PENDING', 'REJECTED', 'CANCELLED', 'DRAFT'])('%s com uma assinatura é assinado', (status) => {
    expect(isSignedDocument({ status, recipients: [person('NOT_SIGNED'), person('SIGNED')] })).toBe(true);
  });

  it.each(['PENDING', 'REJECTED', 'CANCELLED', 'DRAFT'])('%s sem assinatura não é', (status) => {
    expect(isSignedDocument({ status, recipients: [person('NOT_SIGNED'), person('REJECTED')] })).toBe(false);
  });

  it.each(['APPROVER', 'VIEWER', 'ASSISTANT'])('%s que concluiu a parte dele conta', (role) => {
    expect(isSignedDocument({ status: 'PENDING', recipients: [person('SIGNED', role)] })).toBe(true);
  });

  it('quem só recebe cópia nasce assinado e não conta', () => {
    expect(isSignedDocument({ status: 'PENDING', recipients: [person('SIGNED', 'CC')] })).toBe(false);
  });
});

describe('canManageDocumentDeletion', () => {
  it.each([
    [true, null, true],
    [true, 'MEMBER', true],
    [false, 'MANAGER', true],
    [false, 'ADMIN', true],
    [false, 'MEMBER', false],
    [false, null, false],
    [false, undefined, false],
  ])('dono %s, papel %s: %s', (isOwner, teamRole, expected) => {
    expect(canManageDocumentDeletion({ isOwner, teamRole })).toBe(expected);
  });
});

describe('isDocumentWaitingFor', () => {
  const doc = (status: string, recipient = person('NOT_SIGNED')) => ({ status, recipients: [recipient] });

  it('espera quem não assinou, sem olhar maiúsculas', () => {
    expect(isDocumentWaitingFor(doc('PENDING'), 'ANA@revalle.com.br')).toBe(true);
  });

  it('não espera quem já assinou, quem só recebe cópia, outra pessoa nem documento encerrado', () => {
    expect(isDocumentWaitingFor(doc('PENDING', person('SIGNED')), 'ana@revalle.com.br')).toBe(false);
    expect(isDocumentWaitingFor(doc('PENDING', person('NOT_SIGNED', 'CC')), 'ana@revalle.com.br')).toBe(false);
    expect(isDocumentWaitingFor(doc('PENDING'), 'bia@revalle.com.br')).toBe(false);
    expect(isDocumentWaitingFor(doc('CANCELLED'), 'ana@revalle.com.br')).toBe(false);
  });
});

describe('lote', () => {
  it('traduz o código da recusa', () => {
    expect(bulkFailureReasonOf('REVALLE_DOCUMENT_SIGNED')).toBe('SIGNED');
    expect(bulkFailureReasonOf('REVALLE_DOCUMENT_DELETE_FORBIDDEN')).toBe('FORBIDDEN');
    expect(bulkFailureReasonOf('NOT_FOUND')).toBe('FORBIDDEN');
    expect(bulkFailureReasonOf('PATRIMONIO_TERMO_LOCKED')).toBe('PATRIMONIO');
    expect(bulkFailureReasonOf(undefined)).toBe('OTHER');
  });

  it('diz quantos ficaram e por quê, uma vez cada motivo', () => {
    expect(describeBulkFailures([])).toBe('');
    expect(describeBulkFailures([{ reason: 'WAITING_FOR_YOU' }, { reason: 'SIGNED' }, { reason: 'SIGNED' }])).toBe(
      '2 já têm assinatura (dá para arquivar); 1 espera a sua assinatura.',
    );
  });
});
