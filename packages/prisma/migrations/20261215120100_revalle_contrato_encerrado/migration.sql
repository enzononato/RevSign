-- REVALLE (v.46): quem encerrou o contrato, quando, por quê, se avisa de termo novo e quantos documentos encerrou. Só
-- acrescenta colunas (todas nulas ou com default).
ALTER TABLE "RevalleCollaboratorContract" ADD COLUMN "endedAt" TIMESTAMP(3),
ADD COLUMN "endedById" INTEGER,
ADD COLUMN "endReason" TEXT,
ADD COLUMN "endNewTermNotice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "endedCount" INTEGER;
