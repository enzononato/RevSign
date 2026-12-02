import { prisma } from '@documenso/prisma';
import { FieldType, Prisma } from '@prisma/client';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import type { RevalleProofInvoiceDocument } from '../../../revalle/certificate-rows';
import { maskCpf } from '../../../revalle/cpf';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { logger } from '../../../utils/logger';
import { isRevalleExternalEmail } from '../assert-recipient-domains';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { type IpLocation, lookupIpLocation } from '../geoip';
import {
  findSigningInvoiceAccount,
  parseInvoiceShown,
  type RevalleInvoiceShown,
  type RevalleSigningInvoice,
} from '../invoice/signing-account';
import { classifySignature } from './signature-kind';
import { describeUserAgent } from './user-agent';
import { generateVerificationCode } from './verification-code';

type Db = Prisma.TransactionClient;

export type DeviceLocation =
  | { status: 'GRANTED'; lat: number; lon: number; accuracyM: number }
  | { status: 'DENIED' | 'UNAVAILABLE' | 'NOT_REQUESTED' };

export type ProofEmployee = {
  nome: string;
  cpfMasked: string;
  matricula: string | null;
  cargo: string | null;
  setor: string | null;
  unidade: string | null;
  situacao: string | null;
};

export type ProofFactor = {
  factor:
    | 'EMAIL_LINK'
    | 'EMAIL_CODE'
    | 'AUTHENTICATOR_CODE'
    | 'EMPLOYEE_CONFIRMATION'
    | 'EMPLOYEE_LINKED'
    | 'EXTERNAL_EMAIL';
  at: string;
};

/** Dados do RH lidos fora da transação; null quando a base está fora do ar ou não achou o CPF. */
export type BaseEmployee = Omit<ProofEmployee, 'cpfMasked'>;

/** Consultas lentas (base de colaboradores, GeoIP) que não devem rodar dentro da transação. */
export type ProofExternals = {
  baseEmployee: BaseEmployee | null;
  ipLocation: IpLocation | null;
};

const MAX_CODE_ATTEMPTS = 5;

const logCode = (msg: string, error: unknown) => {
  const code = error instanceof Error ? ((error as Error & { code?: string }).code ?? error.name) : undefined;

  logger.error({ msg, code });
};

const loadBaseEmployee = async (cpf: string | null): Promise<BaseEmployee | null> => {
  if (!cpf) {
    return null;
  }

  try {
    const colaborador = await getColaboradoresRepository()?.findByCpf(cpf);

    if (!colaborador) {
      return null;
    }

    return {
      nome: colaborador.nome,
      matricula: colaborador.matricula ?? null,
      cargo: colaborador.cargo ?? null,
      setor: colaborador.setor ?? null,
      unidade: colaborador.unidade ?? null,
      situacao: colaborador.situacao ?? null,
    };
  } catch (error) {
    // A base fora do ar não impede a conclusão: o CPF mascarado continua na prova, os dados do RH ficam nulos.
    logCode('[RevSign] base de colaboradores indisponível ao congelar a prova', error);

    return null;
  }
};

export const loadProofExternals = async (
  recipientId: number,
  requestMetadata?: RequestMetadata,
): Promise<ProofExternals> => {
  const gate = await prisma.revalleRecipientGate.findUnique({ where: { recipientId }, select: { cpf: true } });
  const [baseEmployee, ipLocation] = await Promise.all([
    loadBaseEmployee(gate?.cpf ?? null),
    lookupIpLocation(requestMetadata?.ipAddress),
  ]);

  return { baseEmployee, ipLocation };
};

/**
 * Fase 9: com 2+ notas no envio, por nota, só o que a página de assinatura mostrou a esta pessoa (`invoiceShown` do
 * portão) e ainda é o atual na transação que marca a assinatura; a conta e o centro, cada um por si (a mesma regra da
 * nota única). Nulo com uma nota (valem `invoiceAccount` e `invoiceCostCenter`) e sem o registro da página (quem assina
 * sem abrir a página, como pelo embed): a prova não afirma o que a página não mostrou. Nota que a página não mostrou fica
 * de fora.
 */
export const freezeInvoiceDocuments = (
  current: RevalleSigningInvoice | null,
  shown: RevalleInvoiceShown | null,
): RevalleProofInvoiceDocument[] | null => {
  if (!current || current.documents.length < 2 || !shown) {
    return null;
  }

  const documents = current.documents.flatMap((document) => {
    const seen = shown[document.envelopeItemId];

    if (!seen) {
      return [];
    }

    return [
      {
        envelopeItemId: document.envelopeItemId,
        title: document.title,
        index: document.position.index,
        total: document.position.total,
        account: document.account && seen.accountCode === document.account.code ? document.account : null,
        costCenter:
          document.costCenter && seen.costCenterCode === document.costCenter.code ? document.costCenter : null,
      },
    ];
  });

  return documents.length > 0 ? documents : null;
};

export type CreateRevalleSignatureProofOptions = {
  recipientId: number;
  requestMetadata?: RequestMetadata;
  deviceLocation?: DeviceLocation;
  tx?: Db;
  externals?: ProofExternals;
};

/**
 * Congela a prova da assinatura. Idempotente por destinatário: se já existe, devolve a existente.
 * Deve rodar na mesma transação que marca o destinatário como assinado, depois da inserção automática dos campos.
 */
export const createRevalleSignatureProof = async ({
  recipientId,
  requestMetadata,
  deviceLocation = { status: 'NOT_REQUESTED' },
  tx = prisma,
  externals,
}: CreateRevalleSignatureProofOptions) => {
  const existing = await tx.revalleSignatureProof.findUnique({ where: { recipientId } });

  if (existing) {
    // Reconclusão: a prova original é mantida (imutável).
    logger.warn({ msg: '[RevSign] prova já existente reutilizada', recipientId });

    return existing;
  }

  const { baseEmployee, ipLocation } = externals ?? (await loadProofExternals(recipientId, requestMetadata));

  const recipient = await tx.recipient.findUniqueOrThrow({
    where: { id: recipientId },
    select: { email: true, name: true, envelopeId: true, signedAt: true },
  });
  const gate = await tx.revalleRecipientGate.findUnique({ where: { recipientId } });

  const logs = await tx.documentAuditLog.findMany({
    where: {
      envelopeId: recipient.envelopeId,
      OR: [
        {
          type: {
            in: [DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED, DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_OPENED],
          },
          data: { path: ['recipientId'], equals: recipientId },
        },
        {
          type: {
            in: [DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_CONFIRMED, DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_LINKED],
          },
          email: insensitiveEquals(recipient.email),
        },
      ],
    },
    orderBy: { createdAt: 'asc' },
    select: { type: true, createdAt: true, data: true },
  });

  const first = (type: string) => logs.find((log) => log.type === type)?.createdAt;
  const last = (type: string) => [...logs].reverse().find((log) => log.type === type)?.createdAt;

  const signedAt = recipient.signedAt ?? new Date();
  const openedAt = first(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_OPENED);
  const linkAt = [openedAt, gate?.termAcceptedAt]
    .filter((date): date is Date => Boolean(date))
    .sort((a, b) => +a - +b)[0];

  const factors: ProofFactor[] = [{ factor: 'EMAIL_LINK', at: (linkAt ?? signedAt).toISOString() }];
  const codeAt = last(DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED);
  const confirmedAt = last(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_CONFIRMED);
  const linkedAt = last(DOCUMENT_AUDIT_LOG_TYPE.REVALLE_IDENTITY_LINKED);

  // v.26: a última confirmação diz o método (código por e-mail ou app autenticador da conta).
  const lastCodeLog = [...logs]
    .reverse()
    .find((log) => log.type === DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_VALIDATED);
  const codeLogData: unknown = lastCodeLog?.data;
  const codeByAuthenticator =
    typeof codeLogData === 'object' &&
    codeLogData !== null &&
    (codeLogData as { revalleMethod?: unknown }).revalleMethod === 'AUTHENTICATOR';

  if (codeAt) {
    factors.push({ factor: codeByAuthenticator ? 'AUTHENTICATOR_CODE' : 'EMAIL_CODE', at: codeAt.toISOString() });
  }

  // Sem horário real do fator, ele fica de fora (não se inventa com a hora da assinatura).
  const confirmationAt = gate?.identityConfirmedAt ?? confirmedAt;
  const linkedFactorAt = gate?.identityConfirmedAt ?? linkedAt;

  if (gate?.identityStatus === 'CONFIRMED' && confirmationAt) {
    factors.push({ factor: 'EMPLOYEE_CONFIRMATION', at: confirmationAt.toISOString() });
  } else if (gate?.identityStatus === 'LINKED' && linkedFactorAt) {
    factors.push({ factor: 'EMPLOYEE_LINKED', at: linkedFactorAt.toISOString() });
  }

  // E-mail de fora da empresa (pessoal ou de outra empresa): fica visível na prova, no certificado e no /verificar.
  // `at` é a hora da assinatura, só para o formato; o certificado mostra este fator sem horário.
  if (isRevalleExternalEmail(recipient.email)) {
    factors.push({ factor: 'EXTERNAL_EMAIL', at: signedAt.toISOString() });
  }

  const signatureFields = await tx.field.findMany({
    where: { recipientId, type: FieldType.SIGNATURE },
    select: { signature: { select: { signatureImageAsBase64: true, typedSignature: true } } },
  });
  const signatureKind = classifySignature(signatureFields.map((field) => field.signature));

  // Fase 6: a conta da NF faz parte do que é assinado; lida na transação que marca a assinatura (a escolhida agora) e
  // congelada só se é a mesma que a página de assinatura mostrou a esta pessoa. Assinatura pelo embed (sem o bloco) ou
  // conta escolhida depois que a página abriu: nula, e o certificado fica sem a linha "Conta contábil vista ao assinar".
  const currentInvoice = await findSigningInvoiceAccount(recipient.envelopeId, tx);
  // Fase 9: com 2+ notas, a mesma regra por nota (`invoiceDocuments`), e as duas colunas de uma nota ficam nulas.
  const invoiceDocuments = freezeInvoiceDocuments(currentInvoice, parseInvoiceShown(gate?.invoiceShown));
  const currentAccount = currentInvoice?.account ?? null;
  const invoiceAccount =
    currentAccount && gate?.invoiceAccountShownCode === currentAccount.code ? currentAccount : null;
  // Fase 7: o centro de custo segue a mesma regra, em separado da conta, com ou sem ela (NF sem centro, ou centro definido
  // depois que a página abriu, fica sem a linha "Centro de custo visto ao assinar").
  const currentCostCenter = currentInvoice?.costCenter ?? null;
  const invoiceCostCenter =
    currentCostCenter && gate?.invoiceCostCenterShownCode === currentCostCenter.code ? currentCostCenter : null;

  // O CPF mascarado vem sempre do portão; sem a base, os demais dados do RH ficam nulos.
  const employee: ProofEmployee | null = gate?.cpf
    ? {
        nome: baseEmployee?.nome ?? recipient.name,
        cpfMasked: maskCpf(gate.cpf),
        matricula: baseEmployee?.matricula ?? null,
        cargo: baseEmployee?.cargo ?? null,
        setor: baseEmployee?.setor ?? null,
        unidade: baseEmployee?.unidade ?? null,
        situacao: baseEmployee?.situacao ?? null,
      }
    : null;

  const data = {
    recipientId,
    signedAt,
    employee: employee ?? Prisma.JsonNull,
    identityVerified: gate?.identityStatus === 'CONFIRMED' || gate?.identityStatus === 'LINKED',
    factors,
    termVersion: gate?.termVersion ?? null,
    termAcceptedAt: gate?.termAcceptedAt ?? null,
    ipAddress: requestMetadata?.ipAddress ?? null,
    userAgent: requestMetadata?.userAgent ?? null,
    device: describeUserAgent(requestMetadata?.userAgent),
    ipLocation: ipLocation ?? Prisma.JsonNull,
    deviceLocation,
    drewSignature: signatureKind === 'IMAGE',
    signatureKind,
    invoiceAccount: invoiceAccount ?? Prisma.JsonNull,
    invoiceCostCenter: invoiceCostCenter ?? Prisma.JsonNull,
    invoiceDocuments: invoiceDocuments ?? Prisma.JsonNull,
  };

  // O código é aleatório e único. Dentro da transação um erro de unicidade abortaria tudo,
  // então a colisão (rara) é checada antes de gravar, com até 5 sorteios.
  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
    const verificationCode = generateVerificationCode();
    const taken = await tx.revalleSignatureProof.findUnique({ where: { verificationCode }, select: { id: true } });

    if (!taken) {
      return await tx.revalleSignatureProof.create({ data: { ...data, verificationCode } });
    }
  }

  throw new AppError(AppErrorCode.UNKNOWN_ERROR, { message: 'Não foi possível gerar um código de verificação único.' });
};
