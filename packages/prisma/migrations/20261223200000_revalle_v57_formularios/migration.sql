-- REVALLE (v.57): aba Formulários. Só acréscimo: três tabelas novas.

-- CreateTable
CREATE TABLE "RevalleFormCreator" (
    "userId" INTEGER NOT NULL,
    "addedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleFormCreator_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RevalleForm" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "termText" TEXT,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "audience" JSONB NOT NULL,
    "closesAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevalleFormResponse" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "cpf" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "sector" TEXT,
    "unit" TEXT,
    "answers" JSONB,
    "snapshot" TEXT NOT NULL,
    "snapshotSha256" TEXT NOT NULL,
    "email" TEXT,
    "envelopeId" TEXT,
    "recipientId" INTEGER,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleFormResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RevalleForm_code_key" ON "RevalleForm"("code");

-- CreateIndex
CREATE INDEX "RevalleForm_createdById_idx" ON "RevalleForm"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFormResponse_protocol_key" ON "RevalleFormResponse"("protocol");

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFormResponse_envelopeId_key" ON "RevalleFormResponse"("envelopeId");

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFormResponse_recipientId_key" ON "RevalleFormResponse"("recipientId");

-- CreateIndex
CREATE INDEX "RevalleFormResponse_formId_createdAt_idx" ON "RevalleFormResponse"("formId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFormResponse_formId_cpf_key" ON "RevalleFormResponse"("formId", "cpf");

-- AddForeignKey
ALTER TABLE "RevalleFormCreator" ADD CONSTRAINT "RevalleFormCreator_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleFormResponse" ADD CONSTRAINT "RevalleFormResponse_formId_fkey" FOREIGN KEY ("formId") REFERENCES "RevalleForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
