-- REVALLE (v.41): quem cancelou a nota, quando e por quê. Só acrescenta colunas (todas nulas ou com default).
ALTER TABLE "RevalleInvoiceClassification" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" INTEGER,
ADD COLUMN "cancelledByName" TEXT,
ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "cancelledAfterApproval" BOOLEAN NOT NULL DEFAULT false;
