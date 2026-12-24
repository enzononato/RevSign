import { beforeEach, describe, expect, it, vi } from 'vitest';

// v.63: a fila do "Avisar quem falta": 1 por minuto sem limite do SMTP, até 5 com ele (só o que sobra); quem está sem
// e-mail no Sólides, respondeu ou recebeu há pouco sai sem e-mail e sem gastar o lote; o lote termina e libera o
// formulário.

vi.stubEnv('NEXT_PRIVATE_ENCRYPTION_KEY', 'chave-de-teste-v63');

const notice = {
  updateMany: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  groupBy: vi.fn(),
};
const run = { findMany: vi.fn(), update: vi.fn(), findFirst: vi.fn() };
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
  reserveFormLinkAddressSend: reserveAddress,
  sendFormMail: sendMail,
}));

const viewAccess = vi.fn();
const missingPeople = vi.fn();

vi.mock('./access', () => ({ assertFormViewAccess: viewAccess }));
vi.mock('./missing', () => ({ findMissingPeople: missingPeople }));

const { AppError, AppErrorCode } = await import('../../../errors/app-error');
const { formMissingRef, getFormLinkBulkStatus, sendFormLinkToPerson, sweepFormLinkQueue } = await import(
  './link-notice'
);

const NOW = new Date('2026-12-24T12:00:00.000Z');
const form = { id: 'form-1', code: 'ABCDEFGHJK', title: 'Pesquisa', closesAt: null, closedAt: null };
const queued = (id: string, cpf: string) => ({ id, cpf, runId: 'run-1', sentById: 7, form });
const view = (access: 'ADMIN' | 'OWNER' | 'TRACKER') => ({
  form: { ...form, audience: { type: 'ALL' } },
  scope: access === 'TRACKER' ? { all: false, units: ['Juazeiro'] } : { all: true },
  access,
});
const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'x', statusCode: 404 });
const statusOf = (id: string) =>
  notice.update.mock.calls.filter(([args]) => args.where.id === id).map(([args]) => args.data)[0];

beforeEach(() => {
  vi.clearAllMocks();
  notice.updateMany.mockResolvedValue({ count: 1 });
  notice.update.mockResolvedValue({});
  run.findMany.mockResolvedValue([]);
  responseCount.mockResolvedValue(0);
  reserve.mockResolvedValue(async () => undefined);
  viewAccess.mockResolvedValue(view('OWNER'));
  missingPeople.mockResolvedValue({ people: [{ cpf: '111' }, { cpf: '222' }, { cpf: '333' }], total: 3 });
  notice.create.mockResolvedValue({ id: 'single' });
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

  it('v.64: sem limite por hora, divide o 1 por minuto com a confirmação de conta', async () => {
    allowance.mockResolvedValue(null);
    notice.findMany.mockResolvedValue([queued('n1', '111')]);

    expect((await sweepFormLinkQueue({ now: NOW, alreadyUsed: 1 })).sent).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('v.64: antes de mandar, confere de novo se a pessoa ainda falta no alcance de quem começou o lote', async () => {
    allowance.mockResolvedValue(5);
    notice.findMany.mockResolvedValue([queued('n1', '111'), queued('n3', '333')]);
    missingPeople.mockResolvedValue({ people: [{ cpf: '333' }], total: 1 });

    const result = await sweepFormLinkQueue({ now: NOW });

    expect(viewAccess).toHaveBeenCalledWith(7, 'form-1');
    expect(viewAccess).toHaveBeenCalledTimes(1); // uma conta por lote
    expect(statusOf('n1')).toEqual({ status: 'SKIPPED', reason: 'NOT_MISSING' });
    expect(statusOf('n3')).toEqual({ status: 'SENT', sentAt: NOW });
    expect(result).toEqual({ sent: 1, skipped: 1, failed: 0 });
  });

  it('v.64: quem começou o lote não vê mais o formulário: ninguém recebe', async () => {
    allowance.mockResolvedValue(5);
    notice.findMany.mockResolvedValue([queued('n1', '111')]);
    viewAccess.mockRejectedValue(notFound());

    await sweepFormLinkQueue({ now: NOW });

    expect(statusOf('n1')).toEqual({ status: 'SKIPPED', reason: 'NO_ACCESS' });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe('v.64: o andamento do lote para quem acompanha', () => {
  beforeEach(() => {
    run.findFirst.mockResolvedValue({
      id: 'run-1',
      activeFormId: 'form-1',
      startedById: 7,
      total: 40,
      skippedNoEmail: 5,
      skippedRecent: 2,
      createdAt: NOW,
      finishedAt: null,
    });
    notice.groupBy.mockResolvedValue([{ status: 'SENT', _count: { _all: 10 } }]);
  });

  it('o lote de outra pessoa: só "há um aviso em andamento", sem os números', async () => {
    viewAccess.mockResolvedValue(view('TRACKER'));

    const status = await getFormLinkBulkStatus({ userId: 9, formId: 'form-1' });

    expect(status).toMatchObject({
      running: true,
      othersRun: true,
      total: 0,
      sent: 0,
      skippedNoEmail: 0,
      startedAt: null,
    });
    expect(notice.groupBy).not.toHaveBeenCalled();
  });

  it('o lote que ele mesmo começou: os números', async () => {
    viewAccess.mockResolvedValue(view('TRACKER'));

    expect(await getFormLinkBulkStatus({ userId: 7, formId: 'form-1' })).toMatchObject({
      running: true,
      othersRun: false,
      total: 40,
      sent: 10,
    });
  });

  it('o dono e o admin veem os números de qualquer lote', async () => {
    for (const access of ['OWNER', 'ADMIN'] as const) {
      viewAccess.mockResolvedValue(view(access));

      expect(await getFormLinkBulkStatus({ userId: 1, formId: 'form-1' })).toMatchObject({
        total: 40,
        othersRun: false,
      });
    }
  });
});

describe('v.64: "Reenviar o link" de uma pessoa', () => {
  const ref = () => formMissingRef('form-1', '111');

  it('passou de 30 por hora de quem manda: 429 com a mensagem, nada sai', async () => {
    allowance.mockResolvedValue(null);
    reserve.mockImplementationOnce(async ({ limited }: { limited: () => Error }) => {
      throw limited();
    });

    await expect(sendFormLinkToPerson({ userId: 7, formId: 'form-1', ref: ref(), now: NOW })).rejects.toMatchObject({
      statusCode: 429,
      message: expect.stringContaining('30 links'),
    });
    expect(reserve.mock.calls[0][0]).toMatchObject({ key: 'form-link-sender:7', action: 'revalle.form-link-sender' });
    expect(notice.create).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('passou de 60 por hora no formulário: 429 e o limite de quem manda é devolvido', async () => {
    allowance.mockResolvedValue(null);

    const releaseSender = vi.fn();

    reserve.mockResolvedValueOnce(releaseSender);
    reserve.mockImplementationOnce(async ({ limited }: { limited: () => Error }) => {
      throw limited();
    });

    await expect(sendFormLinkToPerson({ userId: 7, formId: 'form-1', ref: ref(), now: NOW })).rejects.toMatchObject({
      statusCode: 429,
      message: expect.stringContaining('60 links'),
    });
    expect(reserve.mock.calls[1][0]).toMatchObject({ key: 'form-link-form:form-1', action: 'revalle.form-link-form' });
    expect(releaseSender).toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sem sobra no SMTP desta hora: recusa com a mensagem, sem gastar limite', async () => {
    allowance.mockResolvedValue(0);

    await expect(sendFormLinkToPerson({ userId: 7, formId: 'form-1', ref: ref(), now: NOW })).rejects.toMatchObject({
      statusCode: 429,
      message: expect.stringContaining('limite de e-mails desta hora'),
    });
    expect(reserve).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('dentro dos limites: manda o link e o endereço conta no limite dos links', async () => {
    allowance.mockResolvedValue(10);
    notice.update.mockResolvedValue({});

    const sent = await sendFormLinkToPerson({ userId: 7, formId: 'form-1', ref: ref(), now: NOW });

    expect(sent.sentAt).toEqual(NOW);
    expect(reserveAddress).toHaveBeenCalledWith('pessoa1@x.com', expect.any(Function), NOW);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});
