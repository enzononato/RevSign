-- REVALLE (v.60): código no e-mail pessoal nos termos da aba Formulários. Só acréscimo: duas tabelas novas e colunas
-- opcionais (os formulários que já existem ficam sem o código; liga-se em Editar).

-- AlterTable
ALTER TABLE "RevalleForm" ADD COLUMN "emailCode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RevalleFormResponse" ADD COLUMN "emailCheckId" TEXT,
ADD COLUMN "codeEmail" TEXT,
ADD COLUMN "codeEmailSource" TEXT,
ADD COLUMN "signedNoticeAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RevalleHrPersonalEmail" (
    "cpf" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleHrPersonalEmail_pkey" PRIMARY KEY ("cpf")
);

-- CreateTable
CREATE TABLE "RevalleFormEmailCheck" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "formTitle" TEXT NOT NULL,
    "cpf" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "solidesEmail" TEXT,
    "codeHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleFormEmailCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFormEmailCheck_formId_cpf_email_key" ON "RevalleFormEmailCheck"("formId", "cpf", "email");

-- CreateIndex
CREATE INDEX "RevalleFormEmailCheck_formId_cpf_lastSentAt_idx" ON "RevalleFormEmailCheck"("formId", "cpf", "lastSentAt");

-- CreateIndex
CREATE INDEX "RevalleFormEmailCheck_source_createdAt_idx" ON "RevalleFormEmailCheck"("source", "createdAt");
