import { beforeEach, describe, expect, it, vi } from 'vitest';

// v.63: a fila do "Avisar quem falta": 1 por minuto sem limite do SMTP, até 5 com ele (só o que sobra); quem está sem
// e-mail no Sólides, respondeu ou recebeu há pouco sai sem e-mail e sem gastar o lote; o lote termina e libera o
// formulário.

vi.stubEnv('NEXT_PRIVATE_ENCRYPTION_KEY', 'chave-de-teste-v63');

const notice = {
  updateMany: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
};
const run = { findMany: vi.fn(), update: vi.fn() };
const responseCount = vi.fn();

vi.mock('@documenso/prisma', () => ({
  prisma: {
    revalleFormLinkNotice: notice,
    revalleFormLinkRun: run,
    revalleFormResponse: { count: responseCount },
  },
}));

const allowance = vi.fn();

vi.mock('../smtp-budget', () => ({
  getBulkEmailAllowance: allowance,
  getSmtpPerHour: () => null,
}));

const reserve = vi.fn();

vi.mock('./attempts', () => ({ reserveFormRollingEvent: reserve }));

const emails = vi.fn();
const reserveAddress = vi.fn();
const sendMail = vi.fn();

vi.mock('./email-code', () => ({
  getSolidesPersonalEmails: emails,
  reserveFormAddressSend: reserveAddress,
  sendFormMail: sendMail,
}));

vi.mock('./access', () => ({ assertFormViewAccess: vi.fn() }));
vi.mock('./missing', () => ({ findMissingPeople: vi.fn() }));

const { sweepFormLinkQueue } = await import('./link-notice');

const NOW = new Date('2026-12-24T12:00:00.000Z');
const form = { id: 'form-1', code: 'ABCDEFGHJK', title: 'Pesquisa', closesAt: null, closedAt: null };
const queued = (id: string, cpf: string) => ({ id, cpf, form });
const statusOf = (id: string) =>
  notice.update.mock.calls.filter(([args]) => args.where.id === id).map(([args]) => args.data)[0];

beforeEach(() => {
  vi.clearAllMocks();
  notice.updateMany.mockResolvedValue({ count: 1 });
  notice.update.mockResolvedValue({});
  run.findMany.mockResolvedValue([]);
  responseCount.mockResolvedValue(0);
  reserve.mockResolvedValue(async () => undefined);
  reserveAddress.mockResolvedValue(async () => undefined);
  sendMail.mockResolvedValue(undefined);
  emails.mockResolvedValue(
    new Map([
      ['111', 'pessoa1@x.com'],
      ['333', 'pessoa3@x.com'],
    ]),
  );
});

describe('sweepFormLinkQueue', () => {
  it('sem limite do SMTP: 1 por minuto; quem está sem e-mail sai sem gastar o lote', async () => {
    allowance.mockResolvedValue(null);
    notice.findMany.mockResolvedValue([queued('n2', '222'), queued('n1', '111'), queued('n3', '333')]);

    const result = await sweepFormLinkQueue({ now: NOW });

    expect(result).toEqual({ sent: 1, skipped: 1, failed: 0 });
    expect(statusOf('n2')).toEqual({ status: 'SKIPPED', reason: 'NO_EMAIL' });
    expect(statusOf('n1')).toEqual({ status: 'SENT', sentAt: NOW });
    expect(statusOf('n3')).toBeUndefined();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'pessoa1@x.com' });
    expect(sendMail.mock.calls[0][0].link.href).toMatch(/\/f\/ABCDEFGHJK$/);
    expect(sendMail.mock.calls[0][0]).not.toHaveProperty('code');
  });

  it('com o limite: até 5, menos o que a fila da confirmação já usou neste minuto', async () => {
    allowance.mockResolvedValue(3);
    notice.findMany.mockResolvedValue([queued('n1', '111'), queued('n3', '333')]);

    expect((await sweepFormLinkQueue({ now: NOW, alreadyUsed: 2 })).sent).toBe(1);

    allowance.mockResolvedValue(0);

    expect(await sweepFormLinkQueue({ now: NOW })).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it('recebeu nas últimas 24 h (limite por pessoa) ou o endereço passou do limite: sai sem e-mail', async () => {
    allowance.mockResolvedValue(5);
    notice.findMany.mockResolvedValue([queued('n1', '111'), queued('n3', '333')]);
    reserve.mockRejectedValueOnce(new Error('recent'));
    reserveAddress.mockRejectedValueOnce(new Error('address'));

    const result = await sweepFormLinkQueue({ now: NOW });

    expect(result).toEqual({ sent: 0, skipped: 2, failed: 0 });
    expect(statusOf('n1')).toEqual({ status: 'SKIPPED', reason: 'RECENT' });
    expect(statusOf('n3')).toEqual({ status: 'SKIPPED', reason: 'ADDRESS_LIMIT' });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('quem respondeu enquanto esperava a vez sai sem e-mail', async () => {
    allowance.mockResolvedValue(null);
    notice.findMany.mockResolvedValue([queued('n1', '111')]);
    responseCount.mockResolvedValue(1);

    await sweepFormLinkQueue({ now: NOW });

    expect(statusOf('n1')).toEqual({ status: 'SKIPPED', reason: 'ANSWERED' });
  });

  it('o SMTP recusou: FAILED e os limites são devolvidos', async () => {
    allowance.mockResolvedValue(null);
    notice.findMany.mockResolvedValue([queued('n1', '111')]);

    const releasePerson = vi.fn();
    const releaseAddress = vi.fn();

    reserve.mockResolvedValueOnce(releasePerson);
    reserveAddress.mockResolvedValueOnce(releaseAddress);
    sendMail.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ETIMEDOUT' }));

    expect((await sweepFormLinkQueue({ now: NOW })).failed).toBe(1);
    expect(releasePerson).toHaveBeenCalled();
    expect(releaseAddress).toHaveBeenCalled();
  });

  it('lote sem ninguém na fila termina e libera o formulário para outro', async () => {
    allowance.mockResolvedValue(0);
    run.findMany.mockResolvedValue([
      { id: 'run-done', _count: { notices: 0 } },
      { id: 'run-going', _count: { notices: 3 } },
    ]);

    await sweepFormLinkQueue({ now: NOW });

    expect(run.update).toHaveBeenCalledTimes(1);
    expect(run.update).toHaveBeenCalledWith({
      where: { id: 'run-done' },
      data: { activeFormId: null, finishedAt: NOW },
    });
  });
});
