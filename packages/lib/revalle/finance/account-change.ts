import type { RevalleInvoiceClassification, RevalleInvoiceFile } from '@prisma/client';

import { costCenterLabel, isCostCenterCode } from '../invoice/cost-centers';
import type { InvoiceFileKind } from '../invoice/invoice-files';

/** Motivo de uma nova versão (correção da conta e/ou do centro): obrigatório, 10 a 500 caracteres depois de `trim`. */
export const CHANGE_REASON_MIN = 10;
export const CHANGE_REASON_MAX = 500;
export const CHANGE_REASON_MESSAGE = 'Escreva o motivo (de 10 a 500 caracteres).';

export const isValidChangeReason = (reason: string) => {
  const length = reason.trim().length;

  return length >= CHANGE_REASON_MIN && length <= CHANGE_REASON_MAX;
};

export const formatInvoiceAccount = (code: string, name: string | null | undefined) =>
  name ? `${code} – ${name}` : code;

const VERSION_SUFFIX = /\s\(v\d+\)$/;

/** Título da nova versão: título base + " (vN)". O sufixo de uma versão anterior é trocado, nunca empilhado. */
export const nextVersionTitle = (title: string, version: number) =>
  `${title.replace(VERSION_SUFFIX, '')} (v${version})`;

/**
 * O que a correção do Financeiro mudou na nota: a conta (`from` nulo = a nota não tinha conta), o centro de custo
 * (`fromCode` nulo = não tinha centro) ou os dois. Ao menos um vem preenchido.
 */
export type VersionChangeLine = {
  title: string;
  account?: { from: string | null; to: string };
  costCenter?: { fromCode: string | null; toCode: string };
};

/** Fase 9: a nota que mudou, só num envio com 2+ notas (com uma, a frase é a de antes). */
export type VersionChangeDocument = { index: number; total: number; title: string };

export type VersionChangeNotice = VersionChangeLine & { document?: VersionChangeDocument };

/** O que o aviso, o assunto e o modelo do e-mail dizem que mudou. */
export type VersionChangeWhat = 'ACCOUNT' | 'COST_CENTER' | 'ACCOUNT_AND_COST_CENTER';

export const versionChangeWhat = ({ account, costCenter }: { account: boolean; costCenter: boolean }) =>
  account && costCenter ? 'ACCOUNT_AND_COST_CENTER' : costCenter ? 'COST_CENTER' : 'ACCOUNT';

/** A frase do que mudou, igual para todos que recebem o aviso. */
export const versionChangeNoticeLine = (change: VersionChangeNotice) => {
  const doc = change.document;
  const note = doc ? ` (nota ${doc.index} de ${doc.total}: ${doc.title})` : '';
  const { account, costCenter } = change;

  if (account && costCenter) {
    const accountPart = account.from ? `conta de ${account.from} para ${account.to}` : `conta definida: ${account.to}`;
    const to = costCenterLabel(costCenter.toCode);
    const centerPart = costCenter.fromCode
      ? `centro de custo de ${costCenterLabel(costCenter.fromCode)} para ${to}`
      : `centro de custo definido: ${to}`;

    return `A conta contábil e o centro de custo da nota fiscal ${change.title}${note} foram corrigidos pelo Financeiro: ${accountPart}; ${centerPart}.`;
  }

  if (costCenter) {
    const to = costCenterLabel(costCenter.toCode);
    const center = costCenter.fromCode
      ? `corrigido pelo Financeiro de ${costCenterLabel(costCenter.fromCode)} para ${to}`
      : `definido pelo Financeiro: ${to}`;

    return `O centro de custo da nota fiscal ${change.title}${note} foi ${center}.`;
  }

  if (!account) {
    throw new Error('A correção não mudou nem a conta nem o centro de custo.');
  }

  const text = account.from
    ? `alterada pelo Financeiro de ${account.from} para ${account.to}`
    : `definida pelo Financeiro: ${account.to}`;

  return `A conta contábil da nota fiscal ${change.title}${note} foi ${text}.`;
};

/**
 * Texto exato do aviso de uma nova versão (e-mail para o remetente e os destinatários das duas versões). O ponto final
 * do modelo não é dobrado quando o motivo já termina com pontuação.
 */
export const buildVersionChangeNotice = (change: VersionChangeNotice, reason: string) => {
  const text = reason.trim();
  const ending = /[.!?…]$/.test(text) ? '' : '.';

  return `${versionChangeNoticeLine(change)} Motivo: ${text}${ending}`;
};

export const buildAccountChangeNotice = ({
  title,
  from,
  to,
  reason,
}: {
  title: string;
  from: string | null;
  to: string;
  reason: string;
}) => buildVersionChangeNotice({ title, account: { from, to } }, reason);

/**
 * A correção do Financeiro ("Corrigir conta ou centro"): a conta nova, o centro novo ou os dois, numa nova versão só. Ao
 * menos um vem; cada um que vem é diferente do atual (`versionChangeError`).
 */
export type InvoiceVersionChange = { accountCode?: string; costCenterCode?: string };

/** O tipo gravado na marca da versão substituída: `ACCOUNT` quando a conta mudou (com ou sem o centro). */
export const versionChangeKind = (change: InvoiceVersionChange): 'ACCOUNT' | 'COST_CENTER' =>
  change.accountCode !== undefined ? 'ACCOUNT' : 'COST_CENTER';

export const NOTHING_TO_CHANGE_MESSAGE = 'Escolha a nova conta ou o novo centro de custo.';
export const SAME_ACCOUNT_MESSAGE = 'Escolha uma conta diferente da atual.';
export const SAME_COST_CENTER_MESSAGE = 'Escolha um centro de custo diferente do atual.';
export const UNKNOWN_COST_CENTER_MESSAGE = 'Centro de custo inexistente.';
export const ACCOUNT_ALSO_REQUIRED_MESSAGE = 'Esta nota ainda não tem conta contábil: escolha também a conta.';
export const COST_CENTER_ALSO_REQUIRED_MESSAGE = 'Esta nota ainda não tem centro de custo: escolha também o centro.';

export type VersionChangeError =
  | { code: 'INVALID'; message: string }
  | { code: 'COST_CENTER_REQUIRED'; message: string };

/**
 * O que impede a correção, ou `null`. A nova versão sai aprovada por quem corrigiu, e uma aprovação é sempre de conta E
 * centro: a nota sem um dos dois precisa recebê-lo na mesma correção.
 */
export const versionChangeError = (
  change: InvoiceVersionChange,
  note: { choiceCode: string | null; costCenterCode: string | null },
): VersionChangeError | null => {
  const { accountCode, costCenterCode } = change;

  if (accountCode === undefined && costCenterCode === undefined) {
    return { code: 'INVALID', message: NOTHING_TO_CHANGE_MESSAGE };
  }

  if (accountCode !== undefined && accountCode === note.choiceCode) {
    return { code: 'INVALID', message: SAME_ACCOUNT_MESSAGE };
  }

  if (costCenterCode !== undefined && costCenterCode === note.costCenterCode) {
    return { code: 'INVALID', message: SAME_COST_CENTER_MESSAGE };
  }

  if (costCenterCode !== undefined && !isCostCenterCode(costCenterCode)) {
    return { code: 'INVALID', message: UNKNOWN_COST_CENTER_MESSAGE };
  }

  if (accountCode === undefined && !note.choiceCode) {
    return { code: 'INVALID', message: ACCOUNT_ALSO_REQUIRED_MESSAGE };
  }

  if (costCenterCode === undefined && !note.costCenterCode) {
    return { code: 'COST_CENTER_REQUIRED', message: COST_CENTER_ALSO_REQUIRED_MESSAGE };
  }

  return null;
};

type VersionRow = Pick<
  RevalleInvoiceClassification,
  | 'choiceCode'
  | 'choiceById'
  | 'choiceAt'
  | 'costCenterCode'
  | 'costCenterById'
  | 'costCenterAt'
  | 'costCenterValidatedAt'
  | 'costCenterValidatedById'
  | 'costCenterValidatedByName'
  | 'financeStatus'
  | 'approvedById'
  | 'approvedAt'
  | 'approvedAccountName'
  | 'approvedByName'
>;

/** v.41: a validação da Contabilidade saiu do fluxo; a nova versão nunca leva uma (as colunas ficam para o histórico). */
const NO_VALIDATION = {
  costCenterValidatedAt: null,
  costCenterValidatedById: null,
  costCenterValidatedByName: null,
};

/** A conta e o centro que a correção grava (quem corrigiu e quando); o que não muda fica de fora. */
const changedColumns = (change: InvoiceVersionChange, user: { id: number }, now: Date) => ({
  ...(change.accountCode !== undefined ? { choiceCode: change.accountCode, choiceById: user.id, choiceAt: now } : {}),
  ...(change.costCenterCode !== undefined
    ? { costCenterCode: change.costCenterCode, costCenterById: user.id, costCenterAt: now }
    : {}),
});

/**
 * A nota corrigida pelo Financeiro numa nova versão de uma nota só (v.41): a conta e/ou o centro novos, com quem
 * corrigiu, e a aprovação por quem corrigiu (o mesmo ato; `accountName` é o nome da conta que fica). Qualquer situação
 * anterior, inclusive `LEGACY`, sai aprovada.
 */
export const nextClassification = (
  row: VersionRow,
  change: InvoiceVersionChange,
  user: { id: number; name: string | null },
  now: Date,
  accountName: string | null,
) => ({
  choiceCode: row.choiceCode,
  choiceById: row.choiceById,
  choiceAt: row.choiceAt,
  costCenterCode: row.costCenterCode,
  costCenterById: row.costCenterById,
  costCenterAt: row.costCenterAt,
  ...changedColumns(change, user, now),
  ...NO_VALIDATION,
  financeStatus: 'APPROVED' as const,
  approvedById: user.id,
  approvedAt: now,
  approvedAccountName: accountName,
  approvedByName: user.name?.trim() || null,
});

/** Fase 9: as colunas de uma linha de arquivo que a nova versão leva (ou muda). */
export type InvoiceFileVersionRow = { id: string; kind: InvoiceFileKind } & Pick<
  RevalleInvoiceFile,
  | 'choiceCode'
  | 'choiceById'
  | 'choiceAt'
  | 'acceptedSuggestion'
  | 'costCenterCode'
  | 'costCenterById'
  | 'costCenterAt'
  | 'costCenterValidatedAt'
  | 'costCenterValidatedById'
  | 'costCenterValidatedByName'
  | 'approvedById'
  | 'approvedAt'
  | 'approvedAccountName'
  | 'approvedByName'
>;

type InvoiceFileVersionColumns = Omit<InvoiceFileVersionRow, 'id' | 'kind'>;

/**
 * Só as colunas de versão, nomeadas uma a uma: quem chama passa a linha inteira do banco (com `envelopeId`, `order`,
 * `title`, datas…), e nada disso pode ir para a linha da nova versão.
 */
const versionColumns = (file: InvoiceFileVersionRow): InvoiceFileVersionColumns => ({
  choiceCode: file.choiceCode,
  choiceById: file.choiceById,
  choiceAt: file.choiceAt,
  acceptedSuggestion: file.acceptedSuggestion,
  costCenterCode: file.costCenterCode,
  costCenterById: file.costCenterById,
  costCenterAt: file.costCenterAt,
  ...NO_VALIDATION,
  approvedById: file.approvedById,
  approvedAt: file.approvedAt,
  approvedAccountName: file.approvedAccountName,
  approvedByName: file.approvedByName,
});

const NO_APPROVAL = {
  approvedById: null,
  approvedAt: null,
  approvedAccountName: null,
  approvedByName: null,
} satisfies Partial<InvoiceFileVersionColumns>;

/**
 * Fase 9: as linhas de arquivo da nova versão e a situação do envio, quando UMA nota é corrigida (`targetFileId`).
 *
 * - Uma nota só (`nextClassification`): a correção sai aprovada por quem corrigiu.
 * - Duas ou mais notas ("Decidido em 16/11/2026"): a nota alvo recebe a conta e/ou o centro novos e TODAS as notas ficam
 *   sem aprovação, aguardando o Financeiro; as contas e os centros das outras ficam como estão.
 *
 * Nenhuma linha leva a validação da Contabilidade (v.41). Os arquivos que não são nota vão sem mudança.
 * `acceptedSuggestion` da nota alvo fica como está (quem chama decide com a sugestão ainda ativa na lista).
 */
export const nextInvoiceFiles = ({
  files,
  targetFileId,
  change,
  user,
  now,
  accountName,
}: {
  files: InvoiceFileVersionRow[];
  targetFileId: string;
  change: InvoiceVersionChange;
  user: { id: number; name: string | null };
  now: Date;
  accountName: string | null;
}): { financeStatus: 'APPROVED' | 'PENDING_APPROVAL'; files: Map<string, InvoiceFileVersionColumns> } => {
  const nfs = files.filter((file) => file.kind === 'NF');
  const target = nfs.find((file) => file.id === targetFileId);

  if (!target) {
    throw new Error('A nota que muda não é uma nota deste envio.');
  }

  if (nfs.length === 1) {
    const { financeStatus, ...next } = nextClassification(
      { ...target, financeStatus: null },
      change,
      user,
      now,
      accountName,
    );

    return {
      financeStatus,
      files: new Map(
        files.map((file) => [
          file.id,
          file.id === target.id ? { ...versionColumns(file), ...next } : versionColumns(file),
        ]),
      ),
    };
  }

  const changed = changedColumns(change, user, now);

  return {
    financeStatus: 'PENDING_APPROVAL',
    files: new Map(
      files.map((file) => [
        file.id,
        file.kind === 'NF'
          ? { ...versionColumns(file), ...(file.id === target.id ? changed : {}), ...NO_APPROVAL }
          : versionColumns(file),
      ]),
    ),
  };
};
