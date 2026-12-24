-- REVALLE (v.61): forma de pagamento da nota, etapa "A lançar → Lançada" e os valores bruto/líquido/total.
-- Só acréscimo: dois tipos, colunas novas (nulas ou com padrão) e duas tabelas novas.

-- CreateEnum
CREATE TYPE "RevalleInvoicePaymentMethod" AS ENUM ('BOLETO', 'PIX');

-- CreateEnum
CREATE TYPE "RevallePixKeyType" AS ENUM ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP');

-- AlterTable
ALTER TABLE "RevalleInvoiceFile" ADD COLUMN     "grossAmountCents" INTEGER,
ADD COLUMN     "netAmountCents" INTEGER,
ADD COLUMN     "payableAmountCents" INTEGER,
ADD COLUMN     "paymentMethod" "RevalleInvoicePaymentMethod",
ADD COLUMN     "pixKey" TEXT,
ADD COLUMN     "pixKeyType" "RevallePixKeyType",
ADD COLUMN     "paymentDueDate" DATE,
ADD COLUMN     "paymentDueDateFromBoleto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "boletoInInvoicePdf" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "launchedAt" TIMESTAMP(3),
ADD COLUMN     "launchedById" INTEGER,
ADD COLUMN     "launchedByName" TEXT,
ADD COLUMN     "launchNote" TEXT,
ADD COLUMN     "launchProofId" TEXT,
ADD COLUMN     "launchedBeforeV61" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RevalleInvoiceLaunchProof" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleInvoiceLaunchProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevalleInvoiceLaunchBackfill" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cutoff" TIMESTAMP(3) NOT NULL,
    "markedCount" INTEGER NOT NULL,
    "revertedAt" TIMESTAMP(3),
    "revertedById" INTEGER,
    "revertedByName" TEXT,
    "revertedCount" INTEGER,

    CONSTRAINT "RevalleInvoiceLaunchBackfill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleInvoiceFile_launchedAt_idx" ON "RevalleInvoiceFile"("launchedAt");

-- CreateIndex
CREATE INDEX "RevalleInvoiceFile_paymentMethod_paymentDueDate_idx" ON "RevalleInvoiceFile"("paymentMethod", "paymentDueDate");

-- AddForeignKey
ALTER TABLE "RevalleInvoiceFile" ADD CONSTRAINT "RevalleInvoiceFile_launchProofId_fkey" FOREIGN KEY ("launchProofId") REFERENCES "RevalleInvoiceLaunchProof"("id") ON DELETE SET NULL ON UPDATE CASCADE;
