-- REVALLE (v.29): conferência da nota fiscal (automática e "Conferir na Receita") e cache da consulta de CNPJ. Só acrescenta.

-- CreateEnum
CREATE TYPE "RevalleInvoiceCheckStatus" AS ENUM ('PENDING', 'OK', 'ATTENTION');

-- CreateEnum
CREATE TYPE "RevalleReceitaCheckResult" AS ENUM ('VALID', 'PROBLEM');

-- CreateEnum
CREATE TYPE "RevalleReceitaProblemReason" AS ENUM ('CANCELLED', 'NOT_FOUND', 'DATA_MISMATCH', 'OTHER');

-- CreateTable
CREATE TABLE "RevalleInvoiceCheck" (
    "invoiceFileId" TEXT NOT NULL,
    "envelopeId" TEXT NOT NULL,
    "inputKey" TEXT NOT NULL,
    "status" "RevalleInvoiceCheckStatus" NOT NULL DEFAULT 'PENDING',
    "items" JSONB,
    "checkedAt" TIMESTAMP(3),
    "receitaResult" "RevalleReceitaCheckResult",
    "receitaReason" "RevalleReceitaProblemReason",
    "receitaNote" TEXT,
    "receitaCheckedById" INTEGER,
    "receitaCheckedByName" TEXT,
    "receitaCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleInvoiceCheck_pkey" PRIMARY KEY ("invoiceFileId")
);

-- CreateTable
CREATE TABLE "RevalleInvoiceReceitaCheck" (
    "id" TEXT NOT NULL,
    "invoiceFileId" TEXT NOT NULL,
    "envelopeId" TEXT NOT NULL,
    "result" "RevalleReceitaCheckResult" NOT NULL,
    "reason" "RevalleReceitaProblemReason",
    "note" TEXT,
    "checkedById" INTEGER,
    "checkedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleInvoiceReceitaCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevalleCnpjCache" (
    "cnpj" TEXT NOT NULL,
    "found" BOOLEAN NOT NULL,
    "legalName" TEXT,
    "tradeName" TEXT,
    "situation" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleCnpjCache_pkey" PRIMARY KEY ("cnpj")
);

-- CreateIndex
CREATE INDEX "RevalleInvoiceCheck_envelopeId_idx" ON "RevalleInvoiceCheck"("envelopeId");

-- CreateIndex
CREATE INDEX "RevalleInvoiceReceitaCheck_invoiceFileId_createdAt_idx" ON "RevalleInvoiceReceitaCheck"("invoiceFileId", "createdAt");

-- CreateIndex
CREATE INDEX "RevalleInvoiceReceitaCheck_envelopeId_idx" ON "RevalleInvoiceReceitaCheck"("envelopeId");

-- AddForeignKey
ALTER TABLE "RevalleInvoiceCheck" ADD CONSTRAINT "RevalleInvoiceCheck_invoiceFileId_fkey" FOREIGN KEY ("invoiceFileId") REFERENCES "RevalleInvoiceFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleInvoiceReceitaCheck" ADD CONSTRAINT "RevalleInvoiceReceitaCheck_invoiceFileId_fkey" FOREIGN KEY ("invoiceFileId") REFERENCES "RevalleInvoiceFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

