-- REVALLE (v.29): conferência incompleta e nova tentativa da consulta do CNPJ. Só acrescenta.

-- AlterEnum
ALTER TYPE "RevalleInvoiceCheckStatus" ADD VALUE 'INCOMPLETE';

-- AlterTable
ALTER TABLE "RevalleInvoiceCheck" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lookupFailed" BOOLEAN NOT NULL DEFAULT false;

