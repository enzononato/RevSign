import { describe, expect, it } from 'vitest';

import {
  detectLaunchProofType,
  type InvoiceLaunchState,
  invoiceLaunchBlocker,
  invoiceLaunchStage,
  invoiceLaunchUndoBlocker,
  isLegacyLaunchCandidate,
  LAUNCH_ALREADY_MESSAGE,
  LAUNCH_CANCELLED_MESSAGE,
  LAUNCH_DELETED_MESSAGE,
  LAUNCH_NOT_APPROVED_MESSAGE,
  LAUNCH_NOT_LAUNCHED_MESSAGE,
  LAUNCH_SUPERSEDED_MESSAGE,
  launchStageLabel,
  normalizeLaunchNote,
} from './launch';

const approvedAt = new Date('2026-12-20T12:00:00Z');

const state = (overrides: Partial<InvoiceLaunchState> = {}): InvoiceLaunchState => ({
  envelopeFinanceStatus: 'APPROVED',
  approvedAt,
  envelopeStatus: 'COMPLETED',
  isDeleted: false,
  launchedAt: null,
  ...overrides,
});

describe('invoiceLaunchBlocker: só depois da aprovação', () => {
  it('a nota aprovada, enviada e viva pode ser lançada (pendente de assinatura também)', () => {
    expect(invoiceLaunchBlocker(state())).toBeNull();
    expect(invoiceLaunchBlocker(state({ envelopeStatus: 'PENDING' }))).toBeNull();
  });

  it('num envio que ainda aguarda outras notas, a nota já aprovada pode; a que aguarda, não', () => {
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: 'PENDING_APPROVAL' }))).toBeNull();
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: 'PENDING_APPROVAL', approvedAt: null }))).toBe(
      LAUNCH_NOT_APPROVED_MESSAGE,
    );
  });

  it('cancelada nunca entra em "A lançar", nem com aprovação de antes', () => {
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: 'CANCELLED' }))).toBe(LAUNCH_CANCELLED_MESSAGE);
  });

  it('substituída, antiga (LEGACY), sem Financeiro, recusada, rascunho e excluída não', () => {
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: 'SUPERSEDED' }))).toBe(LAUNCH_SUPERSEDED_MESSAGE);
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: 'LEGACY' }))).toBe(LAUNCH_NOT_APPROVED_MESSAGE);
    expect(invoiceLaunchBlocker(state({ envelopeFinanceStatus: null }))).toBe(LAUNCH_NOT_APPROVED_MESSAGE);
    expect(invoiceLaunchBlocker(state({ envelopeStatus: 'REJECTED' }))).toBe(LAUNCH_NOT_APPROVED_MESSAGE);
    expect(invoiceLaunchBlocker(state({ envelopeStatus: 'DRAFT' }))).toBe(LAUNCH_NOT_APPROVED_MESSAGE);
    expect(invoiceLaunchBlocker(state({ isDeleted: true }))).toBe(LAUNCH_DELETED_MESSAGE);
  });

  it('já lançada não é lançada de novo', () => {
    expect(invoiceLaunchBlocker(state({ launchedAt: new Date() }))).toBe(LAUNCH_ALREADY_MESSAGE);
  });
});

describe('desfazer e etapa', () => {
  it('desfazer só vale para a nota lançada (também a cancelada depois)', () => {
    expect(invoiceLaunchUndoBlocker({ launchedAt: null })).toBe(LAUNCH_NOT_LAUNCHED_MESSAGE);
    expect(invoiceLaunchUndoBlocker({ launchedAt: new Date() })).toBeNull();
  });

  it('A lançar → Lançada; fora disso, nenhuma etapa', () => {
    expect(invoiceLaunchStage(state())).toBe('TO_LAUNCH');
    expect(invoiceLaunchStage(state({ launchedAt: new Date() }))).toBe('LAUNCHED');
    expect(invoiceLaunchStage(state({ launchedAt: new Date(), envelopeFinanceStatus: 'CANCELLED' }))).toBe('LAUNCHED');
    expect(invoiceLaunchStage(state({ envelopeFinanceStatus: 'PENDING_APPROVAL', approvedAt: null }))).toBeNull();
    expect(invoiceLaunchStage(state({ envelopeFinanceStatus: 'CANCELLED' }))).toBeNull();
  });

  it('rótulos', () => {
    expect(launchStageLabel('TO_LAUNCH', false)).toBe('A lançar');
    expect(launchStageLabel('LAUNCHED', false)).toBe('Lançada');
    expect(launchStageLabel('LAUNCHED', true)).toBe('Lançada (antes da v.61)');
    expect(launchStageLabel(null, false)).toBe('');
  });
});

describe('isLegacyLaunchCandidate: a marcação das notas de antes da v.61', () => {
  const cutoff = new Date('2026-12-24T18:00:00Z');
  const legacy = (overrides: Partial<Parameters<typeof isLegacyLaunchCandidate>[0]> = {}) => ({
    ...state(),
    kind: 'NF',
    approvedOrCreatedAt: approvedAt,
    ...overrides,
  });

  it('a NF aprovada antes do corte é marcada', () => {
    expect(isLegacyLaunchCandidate(legacy(), cutoff)).toBe(true);
    expect(isLegacyLaunchCandidate(legacy({ approvedOrCreatedAt: cutoff }), cutoff)).toBe(true);
  });

  it('a aprovada depois do corte, a que aguarda, a cancelada, a já lançada e o boleto não', () => {
    expect(isLegacyLaunchCandidate(legacy({ approvedOrCreatedAt: new Date('2026-12-24T18:00:01Z') }), cutoff)).toBe(
      false,
    );
    expect(
      isLegacyLaunchCandidate(legacy({ envelopeFinanceStatus: 'PENDING_APPROVAL', approvedAt: null }), cutoff),
    ).toBe(false);
    expect(isLegacyLaunchCandidate(legacy({ envelopeFinanceStatus: 'CANCELLED' }), cutoff)).toBe(false);
    expect(isLegacyLaunchCandidate(legacy({ envelopeFinanceStatus: 'SUPERSEDED' }), cutoff)).toBe(false);
    expect(isLegacyLaunchCandidate(legacy({ envelopeFinanceStatus: 'LEGACY' }), cutoff)).toBe(false);
    expect(isLegacyLaunchCandidate(legacy({ launchedAt: new Date() }), cutoff)).toBe(false);
    expect(isLegacyLaunchCandidate(legacy({ kind: 'BOLETO' }), cutoff)).toBe(false);
  });
});

describe('prova do lançamento', () => {
  it('o tipo sai dos primeiros bytes', () => {
    expect(detectLaunchProofType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toEqual({
      mimeType: 'image/png',
      extension: 'png',
    });
    expect(detectLaunchProofType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.mimeType).toBe('image/jpeg');
    expect(detectLaunchProofType(new TextEncoder().encode('%PDF-1.7'))?.mimeType).toBe('application/pdf');
    expect(detectLaunchProofType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(detectLaunchProofType(new Uint8Array([0x89, 0x50]))).toBeNull();
  });

  it('o texto vazio vira nulo', () => {
    expect(normalizeLaunchNote('   ')).toBeNull();
    expect(normalizeLaunchNote(' Lançado no ERP, doc 123 ')).toBe('Lançado no ERP, doc 123');
  });
});
