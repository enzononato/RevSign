import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  EnvelopeType,
  type RecipientRole,
  RevalleFinanceStatus,
  RevalleInvoiceFileKind,
  RevalleInvoiceStatus,
  type RevalleSupersedeKind,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { normalizeEmail } from '../../../revalle/email-domain';
import { isNewVersionDraftRow } from '../../../revalle/finance/finance-status';
import {
  type InvoiceCancelled,
  isInvoiceCancellable,
  toInvoiceCancelled,
} from '../../../revalle/finance/invoice-cancel';
import type { BoletoData } from '../../../revalle/invoice/boleto';
import type { BoletoAmountMatch, BoletoWarning } from '../../../revalle/invoice/boleto-match';
import { costCenterLabel } from '../../../revalle/invoice/cost-centers';
import {
  hasCheckedAccessKey,
  type InvoiceCheckMark,
  invoiceCheckMark,
  invoiceCheckMessage,
  type ReceitaPortal,
  receitaPortalFor,
  receitaProblemLabel,
  visibleInvoiceCheckItems,
} from '../../../revalle/invoice/invoice-check';
import {
  type InvoiceAmounts,
  type InvoiceDataSummary,
  invoiceAmountsOf,
  toInvoiceDataSummary,
} from '../../../revalle/invoice/invoice-data';
import { fileFinanceStatus, type InvoicePosition, invoicePositions } from '../../../revalle/invoice/invoice-files';
import { type InvoiceLaunchStage, invoiceLaunchStage } from '../../../revalle/invoice/launch';
import { type InvoiceNoteStatus, invoiceNoteStatus } from '../../../revalle/invoice/note-status';
import {
  dateToIsoDay,
  type InvoicePaymentMethod,
  type InvoicePaymentState,
  invoicePaymentEditBlocker,
  invoicePaymentStates,
} from '../../../revalle/invoice/payment';
import { supplierCnpjOf } from '../../../revalle/invoice/pix-holder';
import { canSeeFullPixKey, type PixKeyType, pixKeyForViewer } from '../../../revalle/invoice/pix-key';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { isAdmin as isAdminUser } from '../../../utils/is-admin';
import { isAccountingMember } from '../accounting/members';
import {
  ensureInvoiceChecks,
  loadInvoiceChecks,
  loadReceitaHistory,
  type ReceitaHistoryEntry,
  type StoredInvoiceCheck,
} from '../invoice/check';
import { boletoStates } from '../invoice/classify';
import {
  findEnvelopeNoteDuplicatesOrEmpty,
  findInvoiceDuplicatesOrEmpty,
  type InvoiceDuplicate,
  sentAtOf,
} from '../invoice/duplicates';
import { type LoadedInvoiceFile, loadInvoiceFiles, refreshLegacyInvoiceFiles } from '../invoice/invoice-files';
import {
  type InvoicePixHolder,
  loadSupplierPixKeys,
  pixHolderOf,
  supplierKeyComparison,
} from '../invoice/supplier-pix';
import { invoiceEnvelopeScopeWhere, invoiceFileScopeWhere, isInvoiceInUserScope } from '../invoice/unit-scope';
import { isFinanceMember } from './members';
import { findVisibleSuccessor } from './successor';

/**
 * Página da NF só de leitura (Fase 6): `/notas-fiscais/:envelopeId`, para quem é do Financeiro (e, desde a Fase 7, da
 * Contabilidade) e para quem está na NF.
 *
 * Quem abre:
 * - o admin: qualquer NF (inclusive a versão substituída escondida e o rascunho);
 * - o Financeiro e a Contabilidade (v.26: só as das unidades do seu escopo; fora delas, como qualquer pessoa): qualquer NF
 *   enviada, a versão substituída escondida e o rascunho de uma nova versão
 *   (envio parado, `isNewVersionDraftRow`); o rascunho comum de outra pessoa, não;
 * - o dono: as dele;
 * - quem é destinatário (pelo e-mail): a NF já enviada; o rascunho de uma nova versão também (o aviso da troca leva a
 *   ele e o envio pode ter falhado).
 * NF excluída pelo remetente: só o admin (a versão substituída escondida pelo Financeiro não conta como excluída).
 * Destinatário que escondeu o documento da própria lista: 404, como na lista.
 * Qualquer outro caso, ou um documento que não é NF: 404, sem revelar que existe.
 */
export type InvoiceViewer = { isAdmin: boolean; isFinance: boolean; isAccounting: boolean; isOwner: boolean };

const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });

const loadEnvelope = async (envelopeId: string) =>
  await prisma.envelope.findFirst({
    where: { id: envelopeId, type: EnvelopeType.DOCUMENT },
    select: {
      id: true,
      title: true,
      status: true,
      userId: true,
      deletedAt: true,
      createdAt: true,
      completedAt: true,
      // v.50: a unidade do envio (a da nota sem unidade própria).
      team: {
        select: {
          url: true,
          organisationId: true,
          organisation: { select: { name: true, revalleUnit: { select: { organisationId: true } } } },
        },
      },
      user: { select: { name: true, email: true } },
      // REVALLE (v.31): a data do envio no cabeçalho, a mesma da lista.
      auditLogs: {
        where: { type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_SENT },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { createdAt: true },
      },
      recipients: {
        orderBy: [{ signingOrder: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          signingStatus: true,
          signedAt: true,
          documentDeletedAt: true,
        },
      },
      envelopeItems: { orderBy: { order: 'asc' }, select: { id: true, title: true, documentDataId: true } },
      revalleInvoice: {
        select: {
          isInvoice: true,
          financeStatus: true,
          choiceCode: true,
          costCenterCode: true,
          version: true,
          previousEnvelopeId: true,
          supersededByEnvelopeId: true,
          supersededAt: true,
          supersedeReason: true,
          supersedeKind: true,
          supplierName: true,
          invoiceNumber: true,
          totalAmountCents: true,
          accessKeys: true,
          fileSha256: true,
          cancelledAt: true,
          cancelledByName: true,
          cancelReason: true,
          cancelledAfterApproval: true,
        },
      },
    },
  });

type LoadedEnvelope = NonNullable<Awaited<ReturnType<typeof loadEnvelope>>>;

/** Quem pode abrir (ou `null` = 404). Admin, Financeiro e Contabilidade lidos do banco a cada pedido. */
const resolveViewer = async (envelope: LoadedEnvelope, userId: number): Promise<InvoiceViewer | null> => {
  const invoice = envelope.revalleInvoice;

  if (!invoice || invoice.isInvoice !== RevalleInvoiceStatus.YES) {
    return null;
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, roles: true } });

  if (!user) {
    return null;
  }

  const isAdmin = isAdminUser(user);
  const [isFinance, isAccounting] = await Promise.all([isFinanceMember(userId), isAccountingMember(userId)]);
  const isOwner = envelope.userId === userId;
  // O rascunho comum é trabalho do dono: o perfil não vale nele. Quem o abre por ser admin ou dono vê a leitura, sem os
  // cartões, cujas rotas dão 404 nele.
  const isOpenToProfiles = envelope.status !== DocumentStatus.DRAFT || isNewVersionDraftRow(invoice);
  // v.26: fora das unidades da pessoa, o perfil não vale (ela só abre como dona ou destinatária, sem os cartões). v.50:
  // basta uma nota do envio nas unidades dela; as notas de outras unidades aparecem sem as ações (`canAct`).
  const isProfileInScope =
    (isFinance || isAccounting) && isOpenToProfiles
      ? isAdmin || (await isInvoiceInUserScope({ envelopeId: envelope.id, userId }))
      : false;
  const viewer = {
    isAdmin,
    isFinance: isFinance && isProfileInScope,
    isAccounting: isAccounting && isProfileInScope,
    isOwner,
  };

  if (isAdmin) {
    return viewer;
  }

  const hiddenSuperseded =
    invoice.financeStatus === RevalleFinanceStatus.SUPERSEDED && envelope.status !== DocumentStatus.COMPLETED;

  if (envelope.deletedAt && !hiddenSuperseded) {
    return null;
  }

  // A Contabilidade lê o mesmo que o Financeiro.
  if (viewer.isFinance || viewer.isAccounting || isOwner) {
    return viewer;
  }

  const email = normalizeEmail(user.email);
  // Quem escondeu o documento da própria lista também não o abre aqui (a versão substituída foi escondida pela troca,
  // não pela pessoa).
  const isRecipient = envelope.recipients.some(
    (recipient) =>
      normalizeEmail(recipient.email) === email && (recipient.documentDeletedAt === null || hiddenSuperseded),
  );
  const isNewVersionDraft = envelope.status === DocumentStatus.DRAFT && invoice.previousEnvelopeId !== null;

  return isRecipient && (envelope.status !== DocumentStatus.DRAFT || isNewVersionDraft) ? viewer : null;
};

/**
 * v.29: as ações da "Conferência da nota" ("Conferir de novo" e a marcação de "Conferir na Receita") seguem o acesso da
 * página: só quem abre a nota como Financeiro, Contabilidade (das unidades dela) ou admin. Qualquer outro caso = 404.
 */
export const assertInvoiceCheckActor = async ({ envelopeId, userId }: { envelopeId: string; userId: number }) => {
  const envelope = await loadEnvelope(envelopeId);
  const viewer = envelope ? await resolveViewer(envelope, userId) : null;

  if (!viewer || !(viewer.isAdmin || viewer.isFinance || viewer.isAccounting)) {
    throw notFound();
  }
};

export type InvoiceView = {
  id: string;
  title: string;
  status: DocumentStatus;
  createdAt: Date;
  /** v.31: o primeiro envio (sem o evento, a criação); nulo no rascunho. */
  sentAt: Date | null;
  completedAt: Date | null;
  sender: { name: string; email: string };
  recipients: {
    id: number;
    name: string;
    email: string;
    role: RecipientRole;
    signingStatus: SigningStatus;
    signedAt: Date | null;
  }[];
  items: { id: string; title: string; documentDataId: string }[];
  finance: {
    status: RevalleFinanceStatus | null;
    account: { code: string; name: string | null } | null;
    /** Centro de custo ("101 – Puxada"), para quem só está vendo. */
    costCenterLabel: string | null;
    version: number;
    previous: { id: string; title: string } | null;
    next: { id: string; title: string } | null;
    supersededAt: Date | null;
    supersedeReason: string | null;
    supersedeKind: RevalleSupersedeKind | null;
  };
  /** Fase 8: fornecedor, número e valor que a IA leu da NF (podem estar errados); nulo quando os três estão vazios. */
  invoiceData: InvoiceDataSummary | null;
  /**
   * Fase 8: as outras notas vivas com uma chave em comum ou o mesmo arquivo, de qualquer unidade. O admin vê o título e o
   * id (para o link); o Financeiro e a Contabilidade também, mas só das notas das suas unidades ou enviadas por eles
   * (v.26); nos outros casos, e para o dono, só data, remetente e situação (`id` e `title` nulos), porque a pessoa pode
   * não ter acesso à outra; quem só assina não vê nada.
   */
  duplicates: InvoiceViewDuplicate[];
  /**
   * Fase 9: as notas do envio, na ordem dos arquivos (com uma nota, uma entrada com o mesmo que `finance` e
   * `invoiceData`). Cada uma com a conta, o centro, a situação no Financeiro e o que a IA leu daquela nota, e as duplicadas
   * dela (com uma nota, as de `duplicates`).
   */
  documents: InvoiceViewDocument[];
  /**
   * Fase 9: os boletos do envio, com os dados lidos e a conferência com as notas. Os avisos só para o Financeiro, a
   * Contabilidade, o admin e o dono (quem só assina recebe a lista sem os avisos).
   */
  boletos: InvoiceViewBoleto[];
  /**
   * v.41: cancelada pelo Financeiro (o envio inteiro): quando, quem (nome congelado), o motivo e se alguma nota já
   * estava aprovada. Nulo se não foi cancelada.
   */
  cancelled: InvoiceCancelled | null;
  /** v.41: `canCancel` = o botão "Cancelar nota" (Financeiro das unidades da nota, nota enviada e ainda viva). */
  viewer: InvoiceViewer & { canCancel: boolean };
  /** Página completa do documento para quem tem: o dono (no time) e o admin (no painel). */
  documentPath: string | null;
};

export type InvoiceViewDocument = {
  envelopeItemId: string;
  title: string;
  position: InvoicePosition;
  account: { code: string; name: string | null } | null;
  costCenterLabel: string | null;
  financeStatus: RevalleFinanceStatus | null;
  invoiceData: InvoiceDataSummary | null;
  duplicates: InvoiceViewDuplicate[];
  /** v.29: a conferência da nota. */
  check: InvoiceViewCheck;
  /** v.31: o estado da nota no seletor de notas (envio com várias notas). */
  status: InvoiceNoteStatus;
  /** v.50: a revenda da nota (a achada pelo CNPJ nela, ou a do envio); nula fora das unidades. */
  unitName: string | null;
  /**
   * v.50: quem abre age nesta nota (cartão do Financeiro, conferência): o admin, ou o Financeiro e a Contabilidade das
   * unidades que cobrem a revenda dela. Falso para os demais, e para a nota de outra unidade (aparece só para ver).
   */
  canAct: boolean;
  /** v.50: "Descrição de quem enviou" (nula sem descrição). */
  description: string | null;
  /** v.61: os valores lidos (bruto, líquido e total); o "valor da nota" de `invoiceData` sai deles. */
  amounts: InvoiceAmounts;
  /** v.61: a forma de pagamento; a chave inteira só para o Financeiro e o admin (os demais veem mascarada). */
  payment: InvoiceViewPayment;
  /** v.61: o lançamento, só para o Financeiro, a Contabilidade e o admin (nulo para os demais e fora das etapas). */
  launch: InvoiceViewLaunch | null;
};

export type InvoiceViewPayment = {
  /** Nula = nota enviada antes da v.61 ("não informada"). */
  method: InvoicePaymentMethod | null;
  pixKeyType: PixKeyType | null;
  pixKey: string | null;
  isPixKeyMasked: boolean;
  /** AAAA-MM-DD. */
  dueDate: string | null;
  dueDateFromBoleto: boolean;
  /** O boleto está no mesmo PDF da nota ("Boleto no PDF da nota"). */
  boletoInInvoicePdf: boolean;
  /** O envio tem algum arquivo de boleto (sem ele, o editor oferece "o boleto está no mesmo PDF da nota"). */
  hasBoletoFile: boolean;
  /** v.62: os boletos (`envelopeItemId`) ligados a esta nota (pelo valor ou pela escolha). */
  boletoItemIds: string[];
  /** v.62: os boletos que alguém escolheu para esta nota ("Boleto desta nota"). */
  pickedBoletoItemIds: string[];
  /** O vencimento lido do boleto ligado à nota (ou da linha digitável do PDF da nota), para o editor preencher. */
  suggestedDueDate: string | null;
  /**
   * "Forma de pagamento" editável na página: o Financeiro das revendas da nota (ou o admin), na nota já enviada que não
   * foi cancelada, substituída nem excluída (a nota que veio pela API sem a forma, ou com a forma errada).
   */
  canEdit: boolean;
  /** v.65: a chave veio da chave aprovada do fornecedor ("Usar a chave PIX já aprovada"). */
  pixKeyFromSupplier: boolean;
  /** v.65: o fornecedor lido da nota (o CNPJ do emitente na chave de acesso), para a frase do alerta. */
  supplierCnpj: string | null;
  supplierName: string | null;
  /** v.65: o titular da chave comparado com o fornecedor (nulo sem PIX ou sem chave). */
  pixHolder: InvoicePixHolder | null;
  /**
   * v.65, só para o Financeiro, a Contabilidade e o admin: a última chave aprovada para o fornecedor (o resumo) e se a
   * chave desta nota é outra.
   */
  supplierKey: { hint: string; approvedAt: Date; differs: boolean; isFromThisNote: boolean } | null;
  /**
   * v.66: a nota já foi aprovada pelo Financeiro: trocar a chave por uma de outro titular pede "Conferi o titular da
   * chave PIX" no editor (o servidor confere de novo).
   */
  isApproved: boolean;
};

export type InvoiceViewLaunch = {
  stage: InvoiceLaunchStage;
  launchedAt: Date | null;
  launchedByName: string | null;
  note: string | null;
  /** O caminho da imagem (ou PDF) da prova, nulo sem prova. */
  proofPath: string | null;
  proofMimeType: string | null;
  isLegacy: boolean;
  /** "Marcar como lançada" / "Desfazer lançamento": o Financeiro das unidades da nota. */
  canLaunch: boolean;
  canUndo: boolean;
};

/**
 * v.29: "Conferência da nota". O Financeiro, a Contabilidade, o admin e o dono veem as conferências, a marcação de quem
 * conferiu na Receita, o histórico e onde conferir (`isFull`); quem só assina recebe só a marca resumida.
 */
export type InvoiceViewCheck = {
  mark: InvoiceCheckMark | null;
  /** Nulo = a conferência ainda não foi pedida; PENDING = em andamento. */
  status: 'PENDING' | 'OK' | 'ATTENTION' | 'INCOMPLETE' | null;
  isFull: boolean;
  /**
   * v.31: a nota tem chave de acesso; sem ela, a página diz isso uma vez no lugar das linhas que não se aplicam. Sem
   * conferência pronta, `true` (a página mostra "Conferindo…" ou a falha).
   */
  hasAccessKey: boolean;
  /** Só as conferências que dizem algo (`visibleInvoiceCheckItems`). */
  items: Array<{ code: string; result: 'OK' | 'WARN' | 'NONE'; message: string }>;
  receita: {
    result: 'VALID' | 'PROBLEM';
    reason: string | null;
    checkedBy: string | null;
    checkedAt: Date | null;
  } | null;
  history: Array<{ result: 'VALID' | 'PROBLEM'; reason: string | null; checkedBy: string; checkedAt: Date }>;
  portal: ReceitaPortal | null;
};

export type InvoiceViewBoleto = {
  envelopeItemId: string;
  title: string;
  data: BoletoData | null;
  warnings: Array<BoletoWarning & { message: string }>;
  /** v.50: "Descrição de quem enviou" (nula sem descrição). */
  description: string | null;
  /** v.61: com qual valor da nota o boleto bateu (nulo se não bateu ou falta valor; o aviso diz). */
  amountMatch: (BoletoAmountMatch & { message: string }) | null;
  /** v.61: as notas (`envelopeItemId`) que este boleto paga. */
  invoiceItemIds: string[];
};

export type InvoiceViewDuplicate = {
  id: string | null;
  title: string | null;
  sentAt: Date | null;
  senderName: string;
  status: 'PENDING' | 'COMPLETED';
};

const linkedVersion = async (envelopeId: string | null) => {
  if (!envelopeId) {
    return null;
  }

  const envelope = await prisma.envelope.findUnique({ where: { id: envelopeId }, select: { id: true, title: true } });

  return envelope ?? null;
};

/** Dados da página da NF. Sem acesso (ou não é NF): 404. */
export const getInvoiceView = async ({
  envelopeId,
  userId,
}: {
  envelopeId: string;
  userId: number;
}): Promise<InvoiceView> => {
  const envelope = await loadEnvelope(envelopeId);

  if (!envelope) {
    throw notFound();
  }

  const viewer = await resolveViewer(envelope, userId);
  const invoice = envelope.revalleInvoice;

  if (!viewer || !invoice) {
    throw notFound();
  }

  const code = invoice.choiceCode;
  const account = code
    ? await prisma.revalleAccountingAccount.findUnique({ where: { code }, select: { name: true } })
    : null;

  const [previous, next] = await Promise.all([
    linkedVersion(invoice.previousEnvelopeId),
    invoice.financeStatus === RevalleFinanceStatus.SUPERSEDED
      ? findVisibleSuccessor(invoice.supersededByEnvelopeId)
      : null,
  ]);

  // Quem decide sobre a nota abre as outras; o dono (que pode não ter acesso a elas) só fica sabendo que existem.
  const canOpenOthers = viewer.isAdmin || viewer.isFinance || viewer.isAccounting;
  const showDuplicates = canOpenOthers || viewer.isOwner;
  const toViewDuplicate = ({ envelopeId, title, sentAt, senderName, status }: InvoiceDuplicate) => ({
    id: openable(envelopeId) ? envelopeId : null,
    title: openable(envelopeId) ? title : null,
    sentAt,
    senderName,
    status,
  });

  // Fase 9: as notas e os boletos (linhas de arquivo; um envio de antes da Fase 9 é refeito na primeira leitura).
  await refreshLegacyInvoiceFiles(envelope.id);

  const files = await loadInvoiceFiles(envelope.id);
  const nfs = files.filter((file) => file.kind === RevalleInvoiceFileKind.NF);

  // As duplicadas de cada nota (pela chave e pelo arquivo dela) e, em cima, a união (com uma nota, as dela). Sem linhas de
  // arquivo (o envio antigo que não se refez), a busca de sempre, pela linha do envio.
  const noteDuplicates: { byFile: Map<string, InvoiceDuplicate[]>; union: InvoiceDuplicate[] } = !showDuplicates
    ? { byFile: new Map(), union: [] }
    : nfs.length > 0
      ? await findEnvelopeNoteDuplicatesOrEmpty({
          envelopeId: envelope.id,
          files: nfs,
          financeStatus: invoice.financeStatus,
        })
      : {
          byFile: new Map(),
          union: await findInvoiceDuplicatesOrEmpty({
            envelopeId: envelope.id,
            accessKeys: invoice.accessKeys,
            fileSha256: invoice.fileSha256,
            financeStatus: invoice.financeStatus,
          }),
        };
  // v.26: a busca compara todas as unidades (uma nota lançada duas vezes em unidades diferentes também avisa), mas o
  // título e o link da outra só vão a quem a abriria: o admin, ou o perfil quando ela é das suas unidades ou é dele.
  const openableIds =
    canOpenOthers && !viewer.isAdmin
      ? await findOpenableDuplicateIds(
          userId,
          [...noteDuplicates.union, ...[...noteDuplicates.byFile.values()].flat()].map((other) => other.envelopeId),
        )
      : null;
  const openable = (otherId: string) => canOpenOthers && (openableIds === null || openableIds.has(otherId));
  const duplicates = noteDuplicates.union.map(toViewDuplicate);
  // v.29: a conferência de cada nota (a que falta ou ficou velha vai para o job; a tela mostra "em andamento").
  if (nfs.length > 0) {
    await ensureInvoiceChecks(envelope.id);
  }

  const showFullCheck = canOpenOthers || viewer.isOwner;
  const documents = await toViewDocuments({
    files,
    nfs,
    positions: invoicePositions(files),
    envelopeFinanceStatus: invoice.financeStatus,
    // A recusa de alguém já encerra a nota, mesmo antes de o envio virar REJECTED (os cartões e as filas fazem igual).
    envelopeStatus: envelope.recipients.some((recipient) => recipient.signingStatus === SigningStatus.REJECTED)
      ? DocumentStatus.REJECTED
      : envelope.status,
    isDeleted: envelope.deletedAt !== null,
    duplicatesOf: (file) => (noteDuplicates.byFile.get(file.id) ?? []).map(toViewDuplicate),
    showFullCheck,
    units: await loadNoteUnits({ nfs, envelope, userId, viewer }),
    viewer,
  });
  const boletos = toViewBoletos(files, { showWarnings: canOpenOthers || viewer.isOwner });

  const canCancel =
    viewer.isFinance &&
    isInvoiceCancellable({
      financeStatus: invoice.financeStatus,
      envelopeStatus: envelope.status,
      isDeleted: envelope.deletedAt !== null,
    });

  const documentPath =
    viewer.isOwner && envelope.deletedAt === null
      ? `/t/${envelope.team.url}/documents/${envelope.id}`
      : viewer.isAdmin
        ? `/admin/documents/${envelope.id}`
        : null;

  return {
    id: envelope.id,
    title: envelope.title,
    status: envelope.status,
    createdAt: envelope.createdAt,
    sentAt: envelope.status === DocumentStatus.DRAFT ? null : sentAtOf(envelope),
    completedAt: envelope.completedAt,
    sender: { name: envelope.user.name?.trim() || envelope.user.email, email: envelope.user.email },
    recipients: envelope.recipients.map(({ documentDeletedAt: _hidden, ...recipient }) => recipient),
    items: envelope.envelopeItems,
    finance: {
      status: invoice.financeStatus,
      account: code ? { code, name: account?.name ?? null } : null,
      costCenterLabel: invoice.costCenterCode ? costCenterLabel(invoice.costCenterCode) : null,
      version: invoice.version,
      previous,
      next,
      supersededAt: invoice.supersededAt,
      supersedeReason: invoice.supersedeReason,
      supersedeKind: invoice.supersedeKind,
    },
    invoiceData: toInvoiceDataSummary(invoice),
    duplicates,
    documents,
    boletos,
    cancelled: toInvoiceCancelled(invoice),
    viewer: { ...viewer, canCancel },
    documentPath,
  };
};

const findOpenableDuplicateIds = async (userId: number, envelopeIds: string[]): Promise<Set<string>> => {
  const ids = [...new Set(envelopeIds)];

  if (ids.length === 0) {
    return new Set();
  }

  const rows = await prisma.envelope.findMany({
    where: { id: { in: ids }, OR: [{ userId }, invoiceEnvelopeScopeWhere(userId)] },
    select: { id: true },
  });

  return new Set(rows.map((row) => row.id));
};

type NoteUnit = { unitName: string | null; canAct: boolean };

/**
 * v.50: a revenda de cada nota (a dela, ou a do envio) e se quem abre age nela: o admin sempre; o Financeiro e a
 * Contabilidade (já no escopo do envio) só nas notas das unidades que cobrem; os demais, nunca (não têm ações).
 */
const loadNoteUnits = async ({
  nfs,
  envelope,
  userId,
  viewer,
}: {
  nfs: LoadedInvoiceFile[];
  envelope: LoadedEnvelope;
  userId: number;
  viewer: InvoiceViewer;
}): Promise<Map<string, NoteUnit>> => {
  const envelopeUnit = envelope.team.organisation.revalleUnit ? envelope.team.organisation.name : null;
  const ownUnitIds = [...new Set(nfs.flatMap((file) => (file.unitOrganisationId ? [file.unitOrganisationId] : [])))];
  const isProfile = !viewer.isAdmin && (viewer.isFinance || viewer.isAccounting);

  const [names, covered] = await Promise.all([
    ownUnitIds.length > 0
      ? prisma.organisation
          .findMany({
            where: { id: { in: ownUnitIds }, revalleUnit: { isNot: null } },
            select: { id: true, name: true },
          })
          .then((rows) => new Map(rows.map((row) => [row.id, row.name])))
      : new Map<string, string>(),
    isProfile
      ? prisma.revalleUnitScope
          .findMany({
            where: { userId, organisation: { revalleUnit: { isNot: null } } },
            select: { organisationId: true },
          })
          .then((rows) => new Set(rows.map((row) => row.organisationId)))
      : new Set<string>(),
  ]);

  return new Map(
    nfs.map((file) => {
      const unitId = file.unitOrganisationId ?? envelope.team.organisationId;

      return [
        file.id,
        {
          unitName: file.unitOrganisationId ? (names.get(file.unitOrganisationId) ?? null) : envelopeUnit,
          canAct: viewer.isAdmin || (isProfile && covered.has(unitId)),
        },
      ];
    }),
  );
};

/** Fase 9: uma entrada por nota, na ordem dos arquivos. */
const toViewDocuments = async ({
  files,
  nfs,
  positions,
  envelopeFinanceStatus,
  envelopeStatus,
  isDeleted,
  duplicatesOf,
  showFullCheck,
  units,
  viewer,
}: {
  /** Todos os arquivos do envio (a forma de pagamento olha os boletos). */
  files: LoadedInvoiceFile[];
  nfs: LoadedInvoiceFile[];
  positions: Map<string, InvoicePosition>;
  envelopeFinanceStatus: RevalleFinanceStatus | null;
  envelopeStatus: DocumentStatus;
  isDeleted: boolean;
  duplicatesOf: (file: LoadedInvoiceFile) => InvoiceViewDuplicate[];
  showFullCheck: boolean;
  units: Map<string, NoteUnit>;
  viewer: InvoiceViewer;
}): Promise<InvoiceViewDocument[]> => {
  const ids = nfs.map((file) => file.id);
  const [checks, history] = await Promise.all([
    loadInvoiceChecks(ids),
    showFullCheck ? loadReceitaHistory(ids) : new Map<string, ReceitaHistoryEntry[]>(),
  ]);
  const codes = [...new Set(nfs.map((file) => file.choiceCode).filter((code): code is string => Boolean(code)))];
  const names = new Map(
    codes.length > 0
      ? (
          await prisma.revalleAccountingAccount.findMany({
            where: { code: { in: codes } },
            select: { code: true, name: true },
          })
        ).map((account) => [account.code, account.name])
      : [],
  );

  const proofTypes = await loadProofTypes(nfs);
  const paymentStates = invoicePaymentStates(files).notes;
  const canSeeSupplierKey = viewer.isAdmin || viewer.isFinance || viewer.isAccounting;
  const supplierKeys = canSeeSupplierKey ? await loadSupplierPixKeys(nfs) : new Map();
  const canEditPayment =
    envelopeStatus !== DocumentStatus.DRAFT &&
    (viewer.isAdmin || viewer.isFinance) &&
    invoicePaymentEditBlocker({ envelopeFinanceStatus, isDeleted }) === null;

  return nfs.map((file) => {
    const financeStatus = fileFinanceStatus(envelopeFinanceStatus, file.approvedAt);
    const canAct = units.get(file.id)?.canAct ?? false;
    const check = toViewCheck({
      file,
      stored: checks.get(file.id),
      history: history.get(file.id) ?? [],
      isFull: showFullCheck,
    });

    return {
      envelopeItemId: file.envelopeItemId,
      title: file.title,
      position: positions.get(file.id) ?? { index: 1, total: nfs.length },
      account: file.choiceCode ? { code: file.choiceCode, name: names.get(file.choiceCode) ?? null } : null,
      costCenterLabel: file.costCenterCode ? costCenterLabel(file.costCenterCode) : null,
      financeStatus,
      invoiceData: toInvoiceDataSummary(file),
      duplicates: duplicatesOf(file),
      check,
      status: invoiceNoteStatus({
        financeStatus,
        envelopeStatus,
        isDeleted,
        checkMark: check.mark,
      }),
      unitName: units.get(file.id)?.unitName ?? null,
      canAct,
      description: file.description,
      amounts: invoiceAmountsOf(file),
      payment: toViewPayment({
        file,
        // v.62: a chave inteira é por NOTA: o Financeiro de outra revenda (num envio com várias) vê mascarada.
        isFull: canSeeFullPixKey({
          isAdmin: viewer.isAdmin,
          isFinanceInNoteScope: viewer.isFinance && canAct,
          // v.65: a chave que veio da chave aprovada do fornecedor não é de quem envia.
          isSenderDraft: viewer.isOwner && envelopeStatus === DocumentStatus.DRAFT && !file.pixKeyFromSupplier,
        }),
        state: paymentStates.get(file.id),
        canEdit: canEditPayment && canAct,
        supplierKey: canSeeSupplierKey ? supplierKeyComparison(file, supplierKeys) : null,
      }),
      launch:
        viewer.isAdmin || viewer.isFinance || viewer.isAccounting
          ? toViewLaunch({
              file,
              state: { envelopeFinanceStatus, envelopeStatus, isDeleted },
              canLaunch: viewer.isFinance && canAct,
              proofMimeType: file.launchProofId ? (proofTypes.get(file.launchProofId) ?? null) : null,
            })
          : null,
    };
  });
};

/** v.61: o tipo de cada prova das notas (sem os bytes: a imagem sai pela rota da prova). */
const loadProofTypes = async (nfs: LoadedInvoiceFile[]): Promise<Map<string, string>> => {
  const ids = [...new Set(nfs.flatMap((file) => (file.launchProofId ? [file.launchProofId] : [])))];

  if (ids.length === 0) {
    return new Map();
  }

  const rows = await prisma.revalleInvoiceLaunchProof.findMany({
    where: { id: { in: ids } },
    select: { id: true, mimeType: true },
  });

  return new Map(rows.map((row) => [row.id, row.mimeType]));
};

/** v.61: a chave inteira só para o Financeiro (das unidades da nota) e o admin; para os demais, mascarada. */
const toViewPayment = ({
  file,
  isFull,
  state,
  canEdit,
  supplierKey,
}: {
  file: LoadedInvoiceFile;
  isFull: boolean;
  state: InvoicePaymentState | undefined;
  canEdit: boolean;
  supplierKey: InvoiceViewPayment['supplierKey'];
}): InvoiceViewPayment => {
  const key = file.pixKey && file.pixKeyType ? file.pixKey : null;

  return {
    method: file.paymentMethod,
    pixKeyType: file.pixKeyType,
    pixKey: key && file.pixKeyType ? pixKeyForViewer(file.pixKeyType, key, isFull) : null,
    isPixKeyMasked: key !== null && !isFull,
    dueDate: file.paymentDueDate ? dateToIsoDay(file.paymentDueDate) : null,
    dueDateFromBoleto: file.paymentDueDateFromBoleto,
    boletoInInvoicePdf: file.boletoInInvoicePdf,
    hasBoletoFile: state?.hasBoletoFile ?? false,
    boletoItemIds: state?.boletoItemIds ?? [],
    pickedBoletoItemIds: state?.pickedBoletoItemIds ?? [],
    suggestedDueDate: state?.suggestedDueDate ?? null,
    canEdit,
    pixKeyFromSupplier: file.pixKeyFromSupplier,
    supplierCnpj: supplierCnpjOf(file.accessKeys),
    supplierName: file.supplierName,
    pixHolder: pixHolderOf(file),
    supplierKey,
    isApproved: file.approvedAt !== null,
  };
};

const toViewLaunch = ({
  file,
  state,
  canLaunch,
  proofMimeType,
}: {
  file: LoadedInvoiceFile;
  state: { envelopeFinanceStatus: RevalleFinanceStatus | null; envelopeStatus: DocumentStatus; isDeleted: boolean };
  canLaunch: boolean;
  proofMimeType: string | null;
}): InvoiceViewLaunch | null => {
  const stage = invoiceLaunchStage({ ...state, approvedAt: file.approvedAt, launchedAt: file.launchedAt });

  if (!stage) {
    return null;
  }

  return {
    stage,
    launchedAt: file.launchedAt,
    launchedByName: file.launchedByName,
    note: file.launchNote,
    proofPath: file.launchProofId ? `/notas-fiscais/${file.envelopeId}/prova/${file.launchProofId}` : null,
    proofMimeType,
    isLegacy: file.launchedBeforeV61,
    canLaunch: canLaunch && stage === 'TO_LAUNCH',
    canUndo: canLaunch && stage === 'LAUNCHED',
  };
};

/**
 * v.61: a prova de um lançamento, para a rota da imagem: só quem abre a nota como Financeiro, Contabilidade (das unidades
 * dela) ou admin, e só a prova de uma nota deste envio. Qualquer outro caso: 404.
 */
export const getInvoiceLaunchProof = async ({
  envelopeId,
  proofId,
  userId,
}: {
  envelopeId: string;
  proofId: string;
  userId: number;
}) => {
  const envelope = await loadEnvelope(envelopeId);
  const viewer = envelope ? await resolveViewer(envelope, userId) : null;

  if (!viewer || !(viewer.isAdmin || viewer.isFinance || viewer.isAccounting)) {
    throw notFound();
  }

  const note = await prisma.revalleInvoiceFile.findFirst({
    where: {
      envelopeId,
      launchProofId: proofId,
      kind: RevalleInvoiceFileKind.NF,
      ...(viewer.isAdmin ? {} : invoiceFileScopeWhere(userId)),
    },
    select: { id: true },
  });

  if (!note) {
    throw notFound();
  }

  const proof = await prisma.revalleInvoiceLaunchProof.findUnique({
    where: { id: proofId },
    select: { fileName: true, mimeType: true, data: true },
  });

  if (!proof) {
    throw notFound();
  }

  return proof;
};

const toViewCheck = ({
  file,
  stored,
  history,
  isFull,
}: {
  file: LoadedInvoiceFile;
  stored: StoredInvoiceCheck | undefined;
  history: ReceitaHistoryEntry[];
  isFull: boolean;
}): InvoiceViewCheck => {
  const status = stored?.status ?? null;
  const receita = stored?.receita ?? null;
  const mark = invoiceCheckMark({ status, receitaResult: receita?.result ?? null });

  if (!isFull) {
    return { mark, status, isFull, hasAccessKey: false, items: [], receita: null, history: [], portal: null };
  }

  const storedItems = status === 'PENDING' ? [] : (stored?.items ?? []);

  return {
    mark,
    status,
    isFull,
    hasAccessKey: storedItems.length === 0 || hasCheckedAccessKey(storedItems),
    items: visibleInvoiceCheckItems(storedItems).map((item) => ({
      code: item.code,
      result: item.result,
      message: invoiceCheckMessage(item),
    })),
    receita: receita
      ? {
          result: receita.result,
          reason: receita.result === 'PROBLEM' ? receitaProblemLabel(receita.reason, receita.note) : null,
          checkedBy: receita.checkedByName,
          checkedAt: receita.checkedAt,
        }
      : null,
    history: history.map((entry) => ({
      result: entry.result,
      reason: entry.result === 'PROBLEM' ? receitaProblemLabel(entry.reason, entry.note) : null,
      checkedBy: entry.checkedByName,
      checkedAt: entry.createdAt,
    })),
    portal: receitaPortalFor(file.accessKeys),
  };
};

/**
 * Fase 9: os boletos do envio conferidos com as notas, a mesma conta do diálogo de envio (`boletoStates`). Quem só assina
 * recebe a lista sem os avisos.
 */
const toViewBoletos = (
  files: LoadedInvoiceFile[],
  { showWarnings }: { showWarnings: boolean },
): InvoiceViewBoleto[] => {
  const states = boletoStates(files);

  return files.flatMap((file) => {
    const state = states.get(file.id);

    return state
      ? [
          {
            envelopeItemId: file.envelopeItemId,
            title: file.title,
            data: state.data,
            warnings: showWarnings ? state.warnings : [],
            description: file.description,
            amountMatch: showWarnings ? state.amountMatch : null,
            invoiceItemIds: state.invoiceItemIds,
          },
        ]
      : [];
  });
};

/**
 * Arquivo de uma NF para a prévia e o "Baixar PDF" da página (mesmo acesso da página). Devolve o `documentData` do item (a
 * versão atual: a assinada, depois de selada), o nome do arquivo e se o documento já concluiu, ou 404.
 */
export const getInvoiceViewFile = async ({
  envelopeId,
  itemId,
  userId,
}: {
  envelopeId: string;
  itemId: string;
  userId: number;
}) => {
  const envelope = await loadEnvelope(envelopeId);

  if (!envelope || !(await resolveViewer(envelope, userId))) {
    throw notFound();
  }

  const item = await prisma.envelopeItem.findFirst({
    where: { id: itemId, envelopeId },
    select: { title: true, documentData: { select: { type: true, data: true } } },
  });

  if (!item) {
    throw notFound();
  }

  return {
    documentData: item.documentData,
    title: item.title,
    isCompleted: envelope.status === DocumentStatus.COMPLETED,
  };
};
