-- REVALLE (v.65): alerta do titular da chave PIX, chave PIX guardada por fornecedor e Novidades em destaque. Só acrescenta.
ALTER TABLE "RevalleInvoiceFile" ADD COLUMN "pixKeyFromSupplier" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "pixHolderCheckedAt" TIMESTAMP(3),
ADD COLUMN "pixHolderCheckedById" INTEGER,
ADD COLUMN "pixHolderCheckedByName" TEXT,
ADD COLUMN "pixHolderCheckedKey" TEXT;

CREATE TABLE "RevalleSupplierPixKey" (
    "id" TEXT NOT NULL,
    "supplierCnpj" TEXT NOT NULL,
    "supplierName" TEXT,
    "pixKey" TEXT NOT NULL,
    "pixKeyType" "RevallePixKeyType" NOT NULL,
    "sourceEnvelopeId" TEXT,
    "sourceEnvelopeItemId" TEXT,
    "sourceTitle" TEXT,
    "approvedById" INTEGER,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleSupplierPixKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RevalleSupplierPixKey_supplierCnpj_key" ON "RevalleSupplierPixKey"("supplierCnpj");

CREATE TABLE "RevalleReleaseSeen" (
    "userId" INTEGER NOT NULL,
    "seenVersion" TEXT,
    "seenAt" TIMESTAMP(3),
    "bannerDismissedVersion" TEXT,
    "bannerDismissedAt" TIMESTAMP(3),

    CONSTRAINT "RevalleReleaseSeen_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "RevalleReleaseSeen" ADD CONSTRAINT "RevalleReleaseSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
