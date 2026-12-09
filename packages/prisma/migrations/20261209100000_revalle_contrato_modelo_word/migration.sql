-- REVALLE (v.37): contrato para colaboradores a partir de um modelo Word. Só acrescenta uma tabela nova, uma coluna que
-- pode ficar vazia e um contador que começa em 0: nenhum contrato existente muda (vazio = o PDF subido vale para todos,
-- como na v.36).

-- CreateTable
CREATE TABLE "RevalleWordModel" (
    "id" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "placeholders" JSONB NOT NULL,
    "pdfDocumentDataId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleWordModel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleWordModel_createdAt_idx" ON "RevalleWordModel"("createdAt");

-- AlterTable
ALTER TABLE "RevalleCollaboratorContract" ADD COLUMN "wordModelId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "RevalleCollaboratorContract_wordModelId_key" ON "RevalleCollaboratorContract"("wordModelId");

-- AddForeignKey
ALTER TABLE "RevalleCollaboratorContract" ADD CONSTRAINT "RevalleCollaboratorContract_wordModelId_fkey" FOREIGN KEY ("wordModelId") REFERENCES "RevalleWordModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "RevalleBulkSendUpload" ADD COLUMN "wordFailures" INTEGER NOT NULL DEFAULT 0;
