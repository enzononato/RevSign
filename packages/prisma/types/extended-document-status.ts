import { DocumentStatus } from '@prisma/client';

export const ExtendedDocumentStatus = {
  ...DocumentStatus,
  INBOX: 'INBOX',
  ALL: 'ALL',
  EXPIRED: 'EXPIRED',
  ARCHIVED: 'ARCHIVED', // REVALLE: (v.69) o que a própria pessoa arquivou
} as const;

export type ExtendedDocumentStatus = (typeof ExtendedDocumentStatus)[keyof typeof ExtendedDocumentStatus];
