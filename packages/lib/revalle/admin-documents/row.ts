import { COLLABORATOR_CONTRACT_TEAM_NAME } from '../collaborator-contract-team';
import { formatRevalleDateTime } from '../date-format';
import { escapeCsvCell } from '../invoice/export-csv';
import { signerFirstName } from '../invoice/invoice-list-row';
import {
  ADMIN_DOCUMENT_SITUATION_LABELS,
  ADMIN_DOCUMENT_TYPE_LABELS,
  type AdminDocumentSituation,
  type AdminDocumentType,
} from './filters';

/** REVALLE (v.33): o que cada linha de Admin → Documentos mostra, igual na tela e na planilha. */

export type AdminDocumentSigner = {
  name: string;
  email: string;
  signingStatus: 'NOT_SIGNED' | 'SIGNED' | 'REJECTED';
};

export type AdminDocumentRow = {
  id: string;
  title: string;
  /** Data do envio; do rascunho, a da criação. */
  date: Date;
  type: AdminDocumentType;
  senderName: string | null;
  senderEmail: string;
  unitName: string | null;
  teamName: string;
  situation: Exclude<AdminDocumentSituation, 'TODOS' | 'DELETED_SIGNED'>;
  signers: AdminDocumentSigner[];
};

const joinNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;

/** "2 de 3, falta Maria"; com muita gente, "0 de 5, faltam Ana, Bia e mais 3". Quem recusou aparece no lugar de quem falta. */
export const signatureSummary = (signers: AdminDocumentSigner[]): string => {
  const total = signers.length;

  if (total === 0) {
    return 'Ninguém para assinar';
  }

  const signed = signers.filter((signer) => signer.signingStatus === 'SIGNED').length;
  const progress = `${signed} de ${total}`;
  const rejected = signers.filter((signer) => signer.signingStatus === 'REJECTED').map(signerFirstName);

  if (rejected.length > 0) {
    return `${progress}, ${joinNames(rejected)} ${rejected.length === 1 ? 'recusou' : 'recusaram'}`;
  }

  const missing = signers.filter((signer) => signer.signingStatus === 'NOT_SIGNED').map(signerFirstName);

  if (missing.length === 0) {
    return progress;
  }

  const names =
    missing.length > 3 ? `${missing.slice(0, 2).join(', ')} e mais ${missing.length - 2}` : joinNames(missing);

  return `${progress}, ${missing.length === 1 ? 'falta' : 'faltam'} ${names}`;
};

export const unitTeamLabel = ({ unitName, teamName }: Pick<AdminDocumentRow, 'unitName' | 'teamName'>): string =>
  unitName
    ? `${unitName} · ${teamName}`
    : teamName === COLLABORATOR_CONTRACT_TEAM_NAME
      ? COLLABORATOR_CONTRACT_TEAM_NAME
      : 'Espaço pessoal';

const BOM = '﻿';

const HEADER = [
  'id',
  'data_hora',
  'titulo',
  'tipo',
  'enviado_por',
  'email',
  'unidade',
  'time',
  'situacao',
  'assinaturas',
];

/** A planilha, com a mesma proteção contra fórmula das outras (`escapeCsvCell` em toda célula). */
export const buildAdminDocumentsCsv = (rows: AdminDocumentRow[]): string => {
  const lines = rows.map((row) =>
    [
      row.id,
      formatRevalleDateTime(row.date),
      row.title,
      ADMIN_DOCUMENT_TYPE_LABELS[row.type],
      row.senderName ?? '',
      row.senderEmail,
      row.unitName ?? unitTeamLabel(row),
      row.unitName ? row.teamName : '',
      ADMIN_DOCUMENT_SITUATION_LABELS[row.situation],
      signatureSummary(row.signers),
    ]
      .map(escapeCsvCell)
      .join(';'),
  );

  return `${BOM}${[HEADER.join(';'), ...lines].join('\r\n')}\r\n`;
};
